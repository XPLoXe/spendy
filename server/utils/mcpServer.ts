import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { Firestore } from 'firebase-admin/firestore'
import * as z from 'zod'
import {
  MAX_BATCH,
  PALETTE_NAMES,
  SpendyError,
  createCategory,
  createExpense,
  getWallet,
  listCategories,
  moveExpenses,
  searchExpenses,
  spendingSummary,
  updateCategory,
  updateExpense
} from './spendy'

const INSTRUCTIONS = `Spendy is a personal expense tracker. Each expense has an amount, a description, a date and one category.

- Expenses have no tags or labels. To find expenses of a kind (for example travel), search and read the descriptions.
- Before changing more than a few expenses, show the user what will change and wait for their go-ahead.
- Nothing can be deleted through this server. Updates and moves return the previous values, so a mistake can be undone by writing them back. To undo a date change, pass the previous date exactly as returned.
- An expense may belong to a category that has since been deleted (its categoryId is missing from list_categories). It cannot be moved back there, so warn the user before moving it. Results flag these with fromCategoryDeleted or categoryDeleted.
- Dates are UTC. A YYYY-MM-DD range covers whole UTC days. The exception is get_wallet, whose month follows the time zone it returns.`

const READ = { readOnlyHint: true, openWorldHint: false } as const
const ADD = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const
const OVERWRITE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('YYYY-MM-DD')
const bound = z.string().describe('YYYY-MM-DD (whole UTC day) or an ISO 8601 date-time')
const color = z.enum(PALETTE_NAMES)

// Runs a tool and returns its result as JSON. A SpendyError (bad input, an id
// that isn't the user's) becomes a tool error Claude can read and correct.
const run = async (work: () => Promise<unknown>): Promise<CallToolResult> => {
  try {
    return { content: [{ type: 'text', text: JSON.stringify(await work(), null, 2) }] }
  } catch (error) {
    if (error instanceof SpendyError) {
      return { isError: true, content: [{ type: 'text', text: error.message }] }
    }
    throw error
  }
}

// One MCP server per request, bound to the user the access token belongs to.
export const createSpendyMcpServer = (db: Firestore, uid: string, timeZone = 'UTC') => {
  const server = new McpServer({ name: 'spendy', version: '1.0.0' }, { instructions: INSTRUCTIONS })

  server.registerTool('list_categories', {
    title: 'List categories',
    description: 'All categories, with how many expenses each has and their total.',
    annotations: READ
  }, () => run(() => listCategories(db, uid)))

  server.registerTool('search_expenses', {
    title: 'Search expenses',
    description: 'Expenses matching every filter given, newest first. Returns the match count and total, and one page of expenses.',
    inputSchema: {
      text: z.string().optional().describe('Case-insensitive text to find in the description'),
      categoryId: z.string().optional(),
      from: bound.optional(),
      to: bound.optional(),
      minAmount: z.number().optional(),
      maxAmount: z.number().optional(),
      limit: z.number().int().min(1).max(MAX_BATCH).optional().describe('Page size, default 100'),
      offset: z.number().int().min(0).optional()
    },
    annotations: READ
  }, filters => run(() => searchExpenses(db, uid, filters)))

  server.registerTool('get_spending_summary', {
    title: 'Spending summary',
    description: 'Total spent in a date range, grouped by category or by month.',
    inputSchema: {
      groupBy: z.enum(['category', 'month']),
      from: bound.optional(),
      to: bound.optional()
    },
    annotations: READ
  }, input => run(() => spendingSummary(db, uid, input)))

  server.registerTool('get_wallet', {
    title: 'Wallet',
    description: 'Wallet balance, spending this month and what remains, as shown on the wallet card.',
    annotations: READ
  }, () => run(() => getWallet(db, uid, timeZone)))

  server.registerTool('create_category', {
    title: 'Create category',
    description: 'Creates a category. Names must be unique, ignoring case.',
    inputSchema: {
      name: z.string(),
      color: color.optional().describe('Defaults to blue')
    },
    annotations: ADD
  }, input => run(() => createCategory(db, uid, input)))

  server.registerTool('update_category', {
    title: 'Update category',
    description: 'Renames or recolours a category. Its expenses pick up the change.',
    inputSchema: {
      categoryId: z.string(),
      name: z.string().optional(),
      color: color.optional()
    },
    annotations: OVERWRITE
  }, ({ categoryId, ...changes }) => run(() => updateCategory(db, uid, categoryId, changes)))

  server.registerTool('move_expenses', {
    title: 'Move expenses',
    description: `Moves up to ${MAX_BATCH} expenses to a category in one atomic write. If any id is not found, nothing moves. Returns each expense's previous category.`,
    inputSchema: {
      expenseIds: z.array(z.string()).min(1).max(MAX_BATCH),
      categoryId: z.string().describe('Target category')
    },
    annotations: { ...ADD, idempotentHint: true }
  }, ({ expenseIds, categoryId }) => run(() => moveExpenses(db, uid, expenseIds, categoryId)))

  server.registerTool('create_expense', {
    title: 'Create expense',
    description: 'Adds an expense. The date defaults to now.',
    inputSchema: {
      amount: z.number().positive(),
      description: z.string(),
      categoryId: z.string(),
      date: day.optional()
    },
    annotations: ADD
  }, input => run(() => createExpense(db, uid, input)))

  server.registerTool('update_expense', {
    title: 'Update expense',
    description: 'Changes an expense\'s amount, description, date or category. Returns the values before and after.',
    inputSchema: {
      expenseId: z.string(),
      amount: z.number().positive().optional(),
      description: z.string().optional(),
      categoryId: z.string().optional(),
      date: z.string().optional().describe('YYYY-MM-DD, or a full ISO 8601 date-time with a time zone to set the exact time')
    },
    annotations: OVERWRITE
  }, ({ expenseId, ...changes }) => run(() => updateExpense(db, uid, expenseId, changes)))

  return server
}
