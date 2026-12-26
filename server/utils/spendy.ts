import type { DocumentData, DocumentReference, Firestore } from 'firebase-admin/firestore'
import { CATEGORY_PALETTE, DEFAULT_CATEGORY_COLOR } from '../../constants'

// Server-side reads and writes of a user's Spendy data, for the MCP endpoint.
//
// The Admin SDK bypasses Firestore security rules, so every function here takes
// the caller's uid and checks that each document it touches belongs to them.
// A document owned by someone else is reported exactly like a missing one.
//
// There is deliberately no way to delete anything.

export const MAX_BATCH = 500
export const MAX_NAME_LENGTH = 50
export const MAX_DESCRIPTION_LENGTH = 200

export type PaletteColor = keyof typeof CATEGORY_PALETTE
export const PALETTE_NAMES = Object.keys(CATEGORY_PALETTE) as [PaletteColor, ...PaletteColor[]]

// A mistake in the request, safe to show to the caller.
export class SpendyError extends Error {}

type Row = DocumentData & { id: string }

export interface CategoryView {
  id: string
  name: string
  color: string
}

export interface ExpenseView {
  id: string
  date: string
  amount: number
  description: string
  categoryId: string
  categoryName: string
}

// Firestore Timestamps, Dates and anything Date can parse.
export const toDate = (value: unknown): Date => {
  if (value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate()
  }
  return value instanceof Date ? value : new Date(value as string | number)
}

const round2 = (n: number) => Math.round(n * 100) / 100

const colorName = (hex: string) =>
  (Object.entries(CATEGORY_PALETTE).find(([, value]) => value.toUpperCase() === hex?.toUpperCase())?.[0]) ?? hex

const categoryView = (row: Row): CategoryView => ({
  id: row.id,
  name: row.name,
  color: colorName(row.color)
})

const expenseView = (row: Row): ExpenseView => ({
  id: row.id,
  date: toDate(row.createdAt).toISOString(),
  amount: row.amount,
  description: row.description,
  categoryId: row.categoryId,
  categoryName: row.categoryName
})

const ownedRows = async (db: Firestore, collection: string, uid: string): Promise<Row[]> => {
  const snapshot = await db.collection(collection).where('userId', '==', uid).get()
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))
}

const ownedRow = async (db: Firestore, collection: string, uid: string, id: string, label: string): Promise<Row> => {
  const snapshot = await db.collection(collection).doc(id).get()
  const data = snapshot.data()
  if (!snapshot.exists || !data || data.userId !== uid) {
    throw new SpendyError(`No ${label} with id "${id}".`)
  }
  return { id: snapshot.id, ...data }
}

const ownedCategory = (db: Firestore, uid: string, id: string) =>
  ownedRow(db, 'categories', uid, id, 'category')

const checkName = (name: string) => {
  const trimmed = name.trim()
  if (!trimmed) {
    throw new SpendyError('Category name cannot be empty.')
  }
  if (trimmed.length > MAX_NAME_LENGTH) {
    throw new SpendyError(`Category names can be at most ${MAX_NAME_LENGTH} characters.`)
  }
  return trimmed
}

const checkUniqueName = (categories: Row[], name: string, exceptId?: string) => {
  const clash = categories.find(c => c.id !== exceptId && c.name?.trim().toLowerCase() === name.toLowerCase())
  if (clash) {
    throw new SpendyError(`A category named "${clash.name}" already exists (id "${clash.id}").`)
  }
}

const checkAmount = (amount: number) => {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new SpendyError('Amount must be a positive number.')
  }
  return round2(amount)
}

const checkDescription = (description: string) => {
  const trimmed = description.trim()
  if (!trimmed) {
    throw new SpendyError('Description cannot be empty.')
  }
  if (trimmed.length > MAX_DESCRIPTION_LENGTH) {
    throw new SpendyError(`Descriptions can be at most ${MAX_DESCRIPTION_LENGTH} characters.`)
  }
  return trimmed
}

// A YYYY-MM-DD day is stored at 12:00 UTC, which is the same calendar day in
// every time zone from UTC-12 to UTC+11.
export const dayToDate = (day: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  const date = match ? new Date(Date.UTC(+match[1]!, +match[2]! - 1, +match[3]!, 12)) : null
  if (!date || date.toISOString().slice(0, 10) !== day) {
    throw new SpendyError(`"${day}" is not a valid YYYY-MM-DD date.`)
  }
  return date
}

// Range bounds: a YYYY-MM-DD day (whole UTC day) or a full ISO date-time.
const parseBound = (value: string, end: boolean) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    dayToDate(value)
    return new Date(`${value}T${end ? '23:59:59.999' : '00:00:00.000'}Z`)
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    throw new SpendyError(`"${value}" is not a valid date.`)
  }
  return date
}

// An expense's date: a YYYY-MM-DD day, or the full ISO date-time this server
// reports, so that writing back an expense's previous date restores it exactly.
const parseExpenseDate = (value: string) => {
  const dateTime = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.exec(value)
  if (!dateTime) {
    return dayToDate(value)
  }
  dayToDate(dateTime[1]!)
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    throw new SpendyError(`"${value}" is not a valid date.`)
  }
  return date
}

const inRange = (date: Date, from?: string, to?: string) =>
  (!from || date >= parseBound(from, false)) && (!to || date <= parseBound(to, true))

// The given category ids that no longer exist. The app can delete a category that
// still has expenses, and an expense moved out of one cannot be moved back.
const deletedCategories = async (db: Firestore, uid: string, ids: unknown[]) => {
  const wanted = [...new Set(ids)].filter((id): id is string => typeof id === 'string' && !!id)
  if (!wanted.length) {
    return new Set<unknown>()
  }
  const snapshots = await db.getAll(...wanted.map(id => db.collection('categories').doc(id)))
  return new Set<unknown>(snapshots.filter(s => s.data()?.userId !== uid).map(s => s.id))
}

const commitInBatches = async (db: Firestore, writes: [DocumentReference, DocumentData][]) => {
  for (let i = 0; i < writes.length; i += MAX_BATCH) {
    const batch = db.batch()
    writes.slice(i, i + MAX_BATCH).forEach(([ref, data]) => batch.update(ref, data))
    await batch.commit()
  }
}

// --- Reads -----------------------------------------------------------------

export const listCategories = async (db: Firestore, uid: string) => {
  const [categories, expenses] = await Promise.all([
    ownedRows(db, 'categories', uid),
    ownedRows(db, 'expenses', uid)
  ])

  return categories
    .map((category) => {
      const own = expenses.filter(e => e.categoryId === category.id)
      return {
        ...categoryView(category),
        expenseCount: own.length,
        total: round2(own.reduce((sum, e) => sum + (e.amount || 0), 0))
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export interface ExpenseFilters {
  text?: string
  categoryId?: string
  from?: string
  to?: string
  minAmount?: number
  maxAmount?: number
  limit?: number
  offset?: number
}

export const searchExpenses = async (db: Firestore, uid: string, filters: ExpenseFilters = {}) => {
  const text = filters.text?.trim().toLowerCase()
  const limit = Math.min(Math.max(filters.limit ?? 100, 1), MAX_BATCH)
  const offset = Math.max(filters.offset ?? 0, 0)

  const matches = (await ownedRows(db, 'expenses', uid))
    .filter(e => !text || String(e.description ?? '').toLowerCase().includes(text))
    .filter(e => !filters.categoryId || e.categoryId === filters.categoryId)
    .filter(e => filters.minAmount === undefined || e.amount >= filters.minAmount)
    .filter(e => filters.maxAmount === undefined || e.amount <= filters.maxAmount)
    .filter(e => inRange(toDate(e.createdAt), filters.from, filters.to))
    .map(expenseView)
    .sort((a, b) => b.date.localeCompare(a.date))

  return {
    total: matches.length,
    totalAmount: round2(matches.reduce((sum, e) => sum + (e.amount || 0), 0)),
    offset,
    expenses: matches.slice(offset, offset + limit)
  }
}

export const spendingSummary = async (
  db: Firestore,
  uid: string,
  { from, to, groupBy }: { from?: string, to?: string, groupBy: 'category' | 'month' }
) => {
  const expenses = (await ownedRows(db, 'expenses', uid))
    .filter(e => inRange(toDate(e.createdAt), from, to))

  const groups = new Map<string, { key: string, label: string, total: number, count: number }>()
  for (const e of expenses) {
    const key = groupBy === 'month' ? toDate(e.createdAt).toISOString().slice(0, 7) : e.categoryId
    const label = groupBy === 'month' ? key : e.categoryName || '(no category)'
    const group = groups.get(key) ?? { key, label, total: 0, count: 0 }
    group.total += e.amount || 0
    group.count += 1
    groups.set(key, group)
  }

  const rows = [...groups.values()].map(g => ({ ...g, total: round2(g.total) }))
  rows.sort(groupBy === 'month' ? (a, b) => a.key.localeCompare(b.key) : (a, b) => b.total - a.total)

  return {
    from: from ?? null,
    to: to ?? null,
    total: round2(expenses.reduce((sum, e) => sum + (e.amount || 0), 0)),
    count: expenses.length,
    groups: rows
  }
}

// The time zone if the runtime knows it, otherwise UTC.
export const checkTimeZone = (timeZone: unknown) => {
  try {
    if (typeof timeZone === 'string' && timeZone) {
      return new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone
    }
  } catch {
    // Unknown zone.
  }
  return 'UTC'
}

// The YYYY-MM a moment falls in, in a time zone.
const monthFormatter = (timeZone: string) => {
  const format = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit' })
  return (date: Date) => {
    const parts = Object.fromEntries(format.formatToParts(date).map(p => [p.type, p.value]))
    return `${parts.year}-${parts.month}`
  }
}

// Same figures as the wallet card: remaining = balance - spent this month,
// where the month is the user's own rather than UTC's.
export const getWallet = async (db: Firestore, uid: string, timeZone = 'UTC', now = new Date()) => {
  const [wallets, expenses] = await Promise.all([
    ownedRows(db, 'wallets', uid),
    ownedRows(db, 'expenses', uid)
  ])

  const monthOf = monthFormatter(timeZone)
  const month = monthOf(now)
  const monthSpent = round2(expenses
    .filter(e => monthOf(toDate(e.createdAt)) === month)
    .reduce((sum, e) => sum + (e.amount || 0), 0))
  const balance = wallets[0]?.balance ?? null

  return {
    balance,
    month,
    timeZone,
    monthSpent,
    remaining: balance === null ? null : round2(balance - monthSpent)
  }
}

// --- Writes ----------------------------------------------------------------

export const createCategory = async (
  db: Firestore,
  uid: string,
  { name, color }: { name: string, color?: PaletteColor }
) => {
  const cleanName = checkName(name)
  checkUniqueName(await ownedRows(db, 'categories', uid), cleanName)

  const ref = db.collection('categories').doc()
  const now = new Date()
  const data = {
    name: cleanName,
    color: color ? CATEGORY_PALETTE[color] : DEFAULT_CATEGORY_COLOR,
    userId: uid,
    createdAt: now,
    updatedAt: now
  }
  await ref.set(data)

  return categoryView({ id: ref.id, ...data })
}

// Renames or recolours a category, and the copies of both on its expenses.
export const updateCategory = async (
  db: Firestore,
  uid: string,
  id: string,
  changes: { name?: string, color?: PaletteColor }
) => {
  const category = await ownedCategory(db, uid, id)
  const update: DocumentData = {}

  if (changes.name !== undefined) {
    update.name = checkName(changes.name)
    checkUniqueName(await ownedRows(db, 'categories', uid), update.name, id)
  }
  if (changes.color !== undefined) {
    update.color = CATEGORY_PALETTE[changes.color]
  }
  if (!Object.keys(update).length) {
    throw new SpendyError('Nothing to change: pass a name or a color.')
  }

  const now = new Date()
  const name = update.name ?? category.name
  // Older categories may have no colour, and Firestore rejects undefined.
  const color = update.color || category.color || DEFAULT_CATEGORY_COLOR
  const expenses = (await ownedRows(db, 'expenses', uid)).filter(e => e.categoryId === id)

  await commitInBatches(db, [
    [db.collection('categories').doc(id), { ...update, updatedAt: now }],
    ...expenses.map((e): [DocumentReference, DocumentData] => [
      db.collection('expenses').doc(e.id),
      { categoryName: name, categoryColor: color, updatedAt: now }
    ])
  ])

  return {
    before: categoryView(category),
    after: categoryView({ ...category, ...update }),
    expensesUpdated: expenses.length
  }
}

// Moves expenses to another category in one atomic write. Nothing is written
// unless every id belongs to the user.
export const moveExpenses = async (db: Firestore, uid: string, expenseIds: string[], categoryId: string) => {
  const ids = [...new Set(expenseIds)]
  if (!ids.length) {
    throw new SpendyError('Pass at least one expense id.')
  }
  if (ids.length > MAX_BATCH) {
    throw new SpendyError(`At most ${MAX_BATCH} expenses can be moved at once.`)
  }

  const category = await ownedCategory(db, uid, categoryId)
  const refs = ids.map(id => db.collection('expenses').doc(id))
  const snapshots = await db.getAll(...refs)

  const missing = snapshots.filter(s => !s.exists || s.data()?.userId !== uid).map(s => s.id)
  if (missing.length) {
    throw new SpendyError(`No expense with id ${missing.map(id => `"${id}"`).join(', ')}. Nothing was moved.`)
  }

  const toMove = snapshots.filter(s => s.data()!.categoryId !== categoryId)
  const deleted = await deletedCategories(db, uid, toMove.map(s => s.data()!.categoryId))
  const batch = db.batch()
  const now = new Date()
  toMove.forEach(s => batch.update(s.ref, {
    categoryId,
    categoryName: category.name,
    categoryColor: category.color || DEFAULT_CATEGORY_COLOR,
    updatedAt: now
  }))
  if (toMove.length) {
    await batch.commit()
  }

  return {
    category: categoryView(category),
    moved: toMove.map(s => ({
      id: s.id,
      description: s.data()!.description,
      fromCategoryId: s.data()!.categoryId,
      fromCategoryName: s.data()!.categoryName,
      ...(deleted.has(s.data()!.categoryId) && { fromCategoryDeleted: true })
    })),
    alreadyInCategory: ids.length - toMove.length
  }
}

export const createExpense = async (
  db: Firestore,
  uid: string,
  input: { amount: number, description: string, categoryId: string, date?: string }
) => {
  const category = await ownedCategory(db, uid, input.categoryId)
  const now = new Date()
  const ref = db.collection('expenses').doc()
  const data = {
    amount: checkAmount(input.amount),
    description: checkDescription(input.description),
    categoryId: category.id,
    categoryName: category.name,
    categoryColor: category.color || DEFAULT_CATEGORY_COLOR,
    userId: uid,
    createdAt: input.date ? dayToDate(input.date) : now,
    updatedAt: now
  }
  await ref.set(data)

  return expenseView({ id: ref.id, ...data })
}

export const updateExpense = async (
  db: Firestore,
  uid: string,
  id: string,
  changes: { amount?: number, description?: string, categoryId?: string, date?: string }
) => {
  const expense = await ownedRow(db, 'expenses', uid, id, 'expense')
  const update: DocumentData = {}
  let leavesDeletedCategory = false

  if (changes.amount !== undefined) {
    update.amount = checkAmount(changes.amount)
  }
  if (changes.description !== undefined) {
    update.description = checkDescription(changes.description)
  }
  if (changes.date !== undefined) {
    update.createdAt = parseExpenseDate(changes.date)
  }
  if (changes.categoryId !== undefined) {
    const category = await ownedCategory(db, uid, changes.categoryId)
    update.categoryId = category.id
    update.categoryName = category.name
    update.categoryColor = category.color || DEFAULT_CATEGORY_COLOR
    leavesDeletedCategory = expense.categoryId !== category.id &&
      (await deletedCategories(db, uid, [expense.categoryId])).size > 0
  }
  if (!Object.keys(update).length) {
    throw new SpendyError('Nothing to change: pass amount, description, date or categoryId.')
  }

  await db.collection('expenses').doc(id).update({ ...update, updatedAt: new Date() })

  return {
    before: { ...expenseView(expense), ...(leavesDeletedCategory && { categoryDeleted: true }) },
    after: expenseView({ ...expense, ...update })
  }
}
