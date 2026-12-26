import { describe, expect, it } from 'vitest'
import { CATEGORY_PALETTE } from '~/constants'
import {
  SpendyError,
  createCategory,
  createExpense,
  dayToDate,
  getWallet,
  listCategories,
  moveExpenses,
  searchExpenses,
  spendingSummary,
  updateCategory,
  updateExpense
} from '../../../server/utils/spendy'
import { createFakeFirestore } from '../helpers/fakeFirestore'

// Firestore hands back Timestamps, not Dates.
const ts = (iso: string) => ({ toDate: () => new Date(iso) })

const seed = () => createFakeFirestore({
  categories: {
    fun: { name: 'Entertainment', color: CATEGORY_PALETTE.violet, userId: 'u1' },
    food: { name: 'Food', color: CATEGORY_PALETTE.green, userId: 'u1' },
    theirs: { name: 'Theirs', color: CATEGORY_PALETTE.red, userId: 'u2' }
  },
  expenses: {
    e1: { amount: 450, description: 'Flight to Rome', categoryId: 'fun', categoryName: 'Entertainment', categoryColor: CATEGORY_PALETTE.violet, userId: 'u1', createdAt: ts('2026-10-03T10:00:00Z') },
    e2: { amount: 30, description: 'Cinema', categoryId: 'fun', categoryName: 'Entertainment', categoryColor: CATEGORY_PALETTE.violet, userId: 'u1', createdAt: ts('2026-11-05T20:00:00Z') },
    e3: { amount: 12.5, description: 'Groceries', categoryId: 'food', categoryName: 'Food', categoryColor: CATEGORY_PALETTE.green, userId: 'u1', createdAt: ts('2026-11-20T09:00:00Z') },
    e4: { amount: 120, description: 'Hotel in Rome', categoryId: 'fun', categoryName: 'Entertainment', categoryColor: CATEGORY_PALETTE.violet, userId: 'u1', createdAt: ts('2026-10-04T15:00:00Z') },
    x1: { amount: 999, description: 'Flight elsewhere', categoryId: 'theirs', categoryName: 'Theirs', categoryColor: CATEGORY_PALETTE.red, userId: 'u2', createdAt: ts('2026-11-01T10:00:00Z') }
  },
  wallets: {
    w1: { balance: 1000, userId: 'u1' }
  }
})

const rejects = (promise: Promise<unknown>, message: string | RegExp) =>
  expect(promise).rejects.toSatisfy((error: unknown) =>
    error instanceof SpendyError && (typeof message === 'string' ? error.message === message : message.test(error.message)))

describe('reads', () => {
  it('lists only the user\'s categories, with counts and totals', async () => {
    const { db } = seed()

    expect(await listCategories(db, 'u1')).toEqual([
      { id: 'fun', name: 'Entertainment', color: 'violet', expenseCount: 3, total: 600 },
      { id: 'food', name: 'Food', color: 'green', expenseCount: 1, total: 12.5 }
    ])
  })

  it('searches by text, case-insensitively, newest first, within the user\'s expenses', async () => {
    const { db } = seed()

    const result = await searchExpenses(db, 'u1', { text: 'rome' })

    expect(result.total).toBe(2)
    expect(result.totalAmount).toBe(570)
    expect(result.expenses.map(e => e.id)).toEqual(['e4', 'e1'])
    expect(result.expenses[0]).toEqual({
      id: 'e4',
      date: '2026-10-04T15:00:00.000Z',
      amount: 120,
      description: 'Hotel in Rome',
      categoryId: 'fun',
      categoryName: 'Entertainment'
    })
  })

  it('combines category, amount and date filters', async () => {
    const { db } = seed()

    expect((await searchExpenses(db, 'u1', { categoryId: 'fun', minAmount: 100 })).expenses.map(e => e.id))
      .toEqual(['e4', 'e1'])
    expect((await searchExpenses(db, 'u1', { from: '2026-11-01', to: '2026-11-30' })).expenses.map(e => e.id))
      .toEqual(['e3', 'e2'])
    expect((await searchExpenses(db, 'u1', { maxAmount: 30 })).expenses.map(e => e.id))
      .toEqual(['e3', 'e2'])
  })

  it('includes the whole UTC day at the end of a range', async () => {
    const { db } = seed()

    expect((await searchExpenses(db, 'u1', { from: '2026-10-04', to: '2026-10-04' })).expenses.map(e => e.id))
      .toEqual(['e4'])
  })

  it('pages through results', async () => {
    const { db } = seed()

    const page = await searchExpenses(db, 'u1', { limit: 2, offset: 1 })

    expect(page.total).toBe(4)
    expect(page.offset).toBe(1)
    expect(page.expenses.map(e => e.id)).toEqual(['e2', 'e4'])
  })

  it('rejects an invalid date bound', async () => {
    const { db } = seed()

    await rejects(searchExpenses(db, 'u1', { from: '2026-02-30' }), '"2026-02-30" is not a valid YYYY-MM-DD date.')
    await rejects(searchExpenses(db, 'u1', { to: 'soon' }), '"soon" is not a valid date.')
  })

  it('summarises spending by category, largest first', async () => {
    const { db } = seed()

    const summary = await spendingSummary(db, 'u1', { groupBy: 'category' })

    expect(summary.total).toBe(612.5)
    expect(summary.count).toBe(4)
    expect(summary.groups).toEqual([
      { key: 'fun', label: 'Entertainment', total: 600, count: 3 },
      { key: 'food', label: 'Food', total: 12.5, count: 1 }
    ])
  })

  it('summarises spending by month, in order', async () => {
    const { db } = seed()

    const summary = await spendingSummary(db, 'u1', { groupBy: 'month', from: '2026-11-01' })

    expect(summary.groups).toEqual([{ key: '2026-11', label: '2026-11', total: 42.5, count: 2 }])
  })

  it('reports the wallet like the wallet card', async () => {
    const { db } = seed()

    expect(await getWallet(db, 'u1', 'UTC', new Date('2026-11-30T12:00:00Z'))).toEqual({
      balance: 1000,
      month: '2026-11',
      timeZone: 'UTC',
      monthSpent: 42.5,
      remaining: 957.5
    })
    expect(await getWallet(db, 'nobody', 'UTC', new Date('2026-11-30T12:00:00Z'))).toMatchObject({ balance: null, remaining: null })
  })

  it('counts the wallet month in the user\'s time zone', async () => {
    const { db } = createFakeFirestore({
      expenses: {
        a: { amount: 5, userId: 'u1', createdAt: ts('2026-11-30T22:59:00Z') },
        b: { amount: 7, userId: 'u1', createdAt: ts('2026-11-30T23:30:00Z') }
      }
    })
    const now = new Date('2026-11-30T23:45:00Z')

    // Already December in Madrid, still November in New York.
    expect(await getWallet(db, 'u1', 'Europe/Madrid', now)).toMatchObject({ month: '2026-12', monthSpent: 7 })
    expect(await getWallet(db, 'u1', 'America/New_York', now)).toMatchObject({ month: '2026-11', monthSpent: 12 })
  })
})

describe('categories', () => {
  it('creates a category with a palette colour', async () => {
    const fake = seed()

    const category = await createCategory(fake.db, 'u1', { name: '  Travel ', color: 'cyan' })

    expect(category).toEqual({ id: expect.any(String), name: 'Travel', color: 'cyan' })
    expect(fake.doc('categories', category.id)).toMatchObject({ name: 'Travel', color: CATEGORY_PALETTE.cyan, userId: 'u1' })
  })

  it('defaults to blue', async () => {
    const fake = seed()

    const category = await createCategory(fake.db, 'u1', { name: 'Travel' })

    expect(fake.doc('categories', category.id)!.color).toBe(CATEGORY_PALETTE.blue)
  })

  it('refuses a duplicate or empty name', async () => {
    const { db } = seed()

    await rejects(createCategory(db, 'u1', { name: 'food' }), 'A category named "Food" already exists (id "food").')
    await rejects(createCategory(db, 'u1', { name: '   ' }), 'Category name cannot be empty.')
  })

  it('allows a name another user already has', async () => {
    const { db } = seed()

    await expect(createCategory(db, 'u1', { name: 'Theirs' })).resolves.toMatchObject({ name: 'Theirs' })
  })

  it('renames a category and its expenses\' copies of the name', async () => {
    const fake = seed()

    const result = await updateCategory(fake.db, 'u1', 'fun', { name: 'Leisure', color: 'pink' })

    expect(result).toEqual({
      before: { id: 'fun', name: 'Entertainment', color: 'violet' },
      after: { id: 'fun', name: 'Leisure', color: 'pink' },
      expensesUpdated: 3
    })
    expect(fake.doc('expenses', 'e1')).toMatchObject({ categoryName: 'Leisure', categoryColor: CATEGORY_PALETTE.pink })
    expect(fake.doc('expenses', 'e3')).toMatchObject({ categoryName: 'Food' })
  })

  it('refuses another user\'s category, an empty change and a clashing name', async () => {
    const { db } = seed()

    await rejects(updateCategory(db, 'u1', 'theirs', { name: 'Mine' }), 'No category with id "theirs".')
    await rejects(updateCategory(db, 'u1', 'fun', {}), 'Nothing to change: pass a name or a color.')
    await rejects(updateCategory(db, 'u1', 'fun', { name: 'FOOD' }), /already exists/)
  })

  it('keeps a category\'s own name when only the case changes', async () => {
    const { db } = seed()

    await expect(updateCategory(db, 'u1', 'food', { name: 'FOOD' })).resolves.toMatchObject({ after: { name: 'FOOD' } })
  })
})

describe('moving expenses', () => {
  it('moves expenses in one batch and reports where they came from', async () => {
    const fake = seed()
    const travel = await createCategory(fake.db, 'u1', { name: 'Travel', color: 'cyan' })

    const result = await moveExpenses(fake.db, 'u1', ['e1', 'e4', 'e1'], travel.id)

    expect(result).toEqual({
      category: { id: travel.id, name: 'Travel', color: 'cyan' },
      moved: [
        { id: 'e1', description: 'Flight to Rome', fromCategoryId: 'fun', fromCategoryName: 'Entertainment' },
        { id: 'e4', description: 'Hotel in Rome', fromCategoryId: 'fun', fromCategoryName: 'Entertainment' }
      ],
      alreadyInCategory: 0
    })
    expect(fake.commits).toBe(1)
    expect(fake.doc('expenses', 'e1')).toMatchObject({ categoryId: travel.id, categoryName: 'Travel', categoryColor: CATEGORY_PALETTE.cyan })
    expect(fake.doc('expenses', 'e2')).toMatchObject({ categoryId: 'fun' })
  })

  it('moves nothing if any id is not the user\'s', async () => {
    const fake = seed()

    await rejects(moveExpenses(fake.db, 'u1', ['e1', 'x1', 'nope'], 'food'), 'No expense with id "x1", "nope". Nothing was moved.')
    expect(fake.doc('expenses', 'e1')).toMatchObject({ categoryId: 'fun' })
    expect(fake.doc('expenses', 'x1')).toMatchObject({ categoryId: 'theirs' })
    expect(fake.commits).toBe(0)
  })

  it('refuses another user\'s category as the target', async () => {
    const { db } = seed()

    await rejects(moveExpenses(db, 'u1', ['e1'], 'theirs'), 'No category with id "theirs".')
  })

  it('counts expenses already in the target and skips writing them', async () => {
    const fake = seed()

    const result = await moveExpenses(fake.db, 'u1', ['e3'], 'food')

    expect(result.moved).toEqual([])
    expect(result.alreadyInCategory).toBe(1)
    expect(fake.commits).toBe(0)
  })

  it('refuses an empty or oversized list', async () => {
    const { db } = seed()

    await rejects(moveExpenses(db, 'u1', [], 'food'), 'Pass at least one expense id.')
    await rejects(moveExpenses(db, 'u1', Array.from({ length: 501 }, (_, i) => `id${i}`), 'food'), 'At most 500 expenses can be moved at once.')
  })
})

describe('expenses', () => {
  it('stores a dated expense at noon UTC with its category copied', async () => {
    const fake = seed()

    const expense = await createExpense(fake.db, 'u1', { amount: 9.999, description: ' Taxi ', categoryId: 'food', date: '2026-11-29' })

    expect(expense).toEqual({
      id: expect.any(String),
      date: '2026-11-29T12:00:00.000Z',
      amount: 10,
      description: 'Taxi',
      categoryId: 'food',
      categoryName: 'Food'
    })
    expect(fake.doc('expenses', expense.id)).toMatchObject({ userId: 'u1', categoryColor: CATEGORY_PALETTE.green })
  })

  it('refuses bad input and another user\'s category', async () => {
    const { db } = seed()

    await rejects(createExpense(db, 'u1', { amount: 5, description: 'x', categoryId: 'theirs' }), 'No category with id "theirs".')
    await rejects(createExpense(db, 'u1', { amount: 0, description: 'x', categoryId: 'food' }), 'Amount must be a positive number.')
    await rejects(createExpense(db, 'u1', { amount: 5, description: ' ', categoryId: 'food' }), 'Description cannot be empty.')
    await rejects(createExpense(db, 'u1', { amount: 5, description: 'x', categoryId: 'food', date: '30/11/2026' }), /not a valid YYYY-MM-DD/)
  })

  it('updates an expense and returns it before and after', async () => {
    const fake = seed()

    const result = await updateExpense(fake.db, 'u1', 'e2', { amount: 35, categoryId: 'food', date: '2026-11-06' })

    expect(result.before).toMatchObject({ amount: 30, categoryName: 'Entertainment', date: '2026-11-05T20:00:00.000Z' })
    expect(result.after).toMatchObject({ amount: 35, categoryName: 'Food', date: '2026-11-06T12:00:00.000Z', description: 'Cinema' })
    expect(fake.doc('expenses', 'e2')).toMatchObject({ categoryId: 'food', categoryColor: CATEGORY_PALETTE.green })
  })

  it('refuses another user\'s expense and an empty change', async () => {
    const { db } = seed()

    await rejects(updateExpense(db, 'u1', 'x1', { amount: 1 }), 'No expense with id "x1".')
    await rejects(updateExpense(db, 'u1', 'e1', {}), /Nothing to change/)
  })
})

describe('undoing changes', () => {
  it('restores an expense\'s exact date from the value it returned', async () => {
    const fake = seed()

    const { before } = await updateExpense(fake.db, 'u1', 'e2', { date: '2026-11-06' })
    const undone = await updateExpense(fake.db, 'u1', 'e2', { date: before.date })

    expect(undone.after.date).toBe('2026-11-05T20:00:00.000Z')
    expect(fake.doc('expenses', 'e2')!.createdAt).toEqual(new Date('2026-11-05T20:00:00Z'))
  })

  it('refuses a date-time that is impossible or has no time zone', async () => {
    const { db } = seed()

    for (const date of ['2026-02-30T10:00:00Z', '2026-11-05T25:00:00Z', '2026-11-05T10:00:00']) {
      await rejects(updateExpense(db, 'u1', 'e2', { date }), /is not a valid/)
    }
  })

  it('flags expenses that leave a deleted category', async () => {
    const orphan = { amount: 5, description: 'Old', categoryId: 'gone', categoryName: 'Gone', userId: 'u1', createdAt: ts('2026-11-01T10:00:00Z') }
    const fake = createFakeFirestore({
      categories: { food: { name: 'Food', color: CATEGORY_PALETTE.green, userId: 'u1' }, fun: { name: 'Fun', color: CATEGORY_PALETTE.violet, userId: 'u1' } },
      expenses: { o1: orphan, o2: orphan, e1: { ...orphan, categoryId: 'fun', categoryName: 'Fun' } }
    })

    const { moved } = await moveExpenses(fake.db, 'u1', ['o1', 'e1'], 'food')
    const updated = await updateExpense(fake.db, 'u1', 'o2', { categoryId: 'food' })

    expect(moved[0]).toMatchObject({ id: 'o1', fromCategoryDeleted: true })
    expect(moved[1]).not.toHaveProperty('fromCategoryDeleted')
    expect(updated.before).toMatchObject({ categoryId: 'gone', categoryDeleted: true })
  })
})

describe('categories without a colour', () => {
  const colourless = () => createFakeFirestore({
    categories: { old: { name: 'Old', userId: 'u1' }, food: { name: 'Food', color: CATEGORY_PALETTE.green, userId: 'u1' } },
    expenses: {
      a: { amount: 5, description: 'A', categoryId: 'old', categoryName: 'Old', userId: 'u1', createdAt: ts('2026-11-01T10:00:00Z') },
      b: { amount: 6, description: 'B', categoryId: 'food', categoryName: 'Food', userId: 'u1', createdAt: ts('2026-11-02T10:00:00Z') },
      c: { amount: 7, description: 'C', categoryId: 'food', categoryName: 'Food', userId: 'u1', createdAt: ts('2026-11-03T10:00:00Z') }
    }
  })

  it('can be renamed and can receive expenses, using the default colour', async () => {
    const fake = colourless()

    await updateCategory(fake.db, 'u1', 'old', { name: 'Older' })
    await moveExpenses(fake.db, 'u1', ['b'], 'old')
    await updateExpense(fake.db, 'u1', 'c', { categoryId: 'old' })

    for (const id of ['a', 'b', 'c']) {
      expect(fake.doc('expenses', id)).toMatchObject({ categoryName: 'Older', categoryColor: CATEGORY_PALETTE.blue })
    }
  })
})

describe('dayToDate', () => {
  it('rejects days that do not exist', () => {
    expect(() => dayToDate('2026-02-29')).toThrow(SpendyError)
    expect(dayToDate('2028-02-29').toISOString()).toBe('2028-02-29T12:00:00.000Z')
  })
})
