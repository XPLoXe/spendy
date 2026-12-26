import { afterEach, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { CATEGORY_PALETTE } from '~/constants'
import { createSpendyMcpServer } from '../../../server/utils/mcpServer'
import { createFakeFirestore } from '../helpers/fakeFirestore'

const seed = () => createFakeFirestore({
  categories: {
    fun: { name: 'Entertainment', color: CATEGORY_PALETTE.violet, userId: 'u1' },
    theirs: { name: 'Theirs', color: CATEGORY_PALETTE.red, userId: 'u2' }
  },
  expenses: {
    e1: { amount: 450, description: 'Flight to Rome', categoryId: 'fun', categoryName: 'Entertainment', categoryColor: CATEGORY_PALETTE.violet, userId: 'u1', createdAt: new Date('2026-10-03T10:00:00Z') },
    e2: { amount: 30, description: 'Cinema', categoryId: 'fun', categoryName: 'Entertainment', categoryColor: CATEGORY_PALETTE.violet, userId: 'u1', createdAt: new Date('2026-11-05T20:00:00Z') },
    x1: { amount: 999, description: 'Flight elsewhere', categoryId: 'theirs', categoryName: 'Theirs', categoryColor: CATEGORY_PALETTE.red, userId: 'u2', createdAt: new Date('2026-11-01T10:00:00Z') }
  }
})

let client: Client | undefined

const connect = async (fake: ReturnType<typeof seed>, uid = 'u1') => {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await createSpendyMcpServer(fake.db, uid).connect(serverTransport)
  client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(clientTransport)
  return client
}

const call = async (c: Client, name: string, args: Record<string, unknown> = {}) => {
  const result = await c.callTool({ name, arguments: args }) as CallToolResult
  const text = (result.content[0] as { text: string }).text
  return { isError: result.isError ?? false, text, json: result.isError ? undefined : JSON.parse(text) }
}

afterEach(async () => {
  await client?.close()
  client = undefined
})

describe('Spendy MCP server', () => {
  it('offers no tool that deletes', async () => {
    const c = await connect(seed())

    const { tools } = await c.listTools()

    expect(tools.map(t => t.name).sort()).toEqual([
      'create_category',
      'create_expense',
      'get_spending_summary',
      'get_wallet',
      'list_categories',
      'move_expenses',
      'search_expenses',
      'update_category',
      'update_expense'
    ])
    expect(tools.filter(t => t.annotations?.readOnlyHint).map(t => t.name).sort())
      .toEqual(['get_spending_summary', 'get_wallet', 'list_categories', 'search_expenses'])
  })

  it('tells Claude how to work with the data', async () => {
    const c = await connect(seed())

    expect(c.getInstructions()).toContain('Nothing can be deleted')
  })

  it('moves travel expenses into a new category', async () => {
    const fake = seed()
    const c = await connect(fake)

    const found = await call(c, 'search_expenses', { categoryId: 'fun', text: 'flight' })
    const travel = await call(c, 'create_category', { name: 'Travel', color: 'cyan' })
    const moved = await call(c, 'move_expenses', {
      expenseIds: found.json.expenses.map((e: { id: string }) => e.id),
      categoryId: travel.json.id
    })

    expect(found.json.expenses.map((e: { id: string }) => e.id)).toEqual(['e1'])
    expect(moved.json.moved).toEqual([
      { id: 'e1', description: 'Flight to Rome', fromCategoryId: 'fun', fromCategoryName: 'Entertainment' }
    ])
    expect(fake.doc('expenses', 'e1')).toMatchObject({ categoryId: travel.json.id, categoryName: 'Travel' })
    expect(fake.doc('expenses', 'e2')).toMatchObject({ categoryId: 'fun' })
  })

  it('only sees the token owner\'s data', async () => {
    const c = await connect(seed())

    const found = await call(c, 'search_expenses', { text: 'flight' })
    const categories = await call(c, 'list_categories')

    expect(found.json.expenses.map((e: { id: string }) => e.id)).toEqual(['e1'])
    expect(categories.json.map((cat: { id: string }) => cat.id)).toEqual(['fun'])
  })

  it('accepts the date it returned, so a date change can be undone', async () => {
    const c = await connect(seed())

    const changed = await call(c, 'update_expense', { expenseId: 'e2', date: '2026-11-06' })
    const undone = await call(c, 'update_expense', { expenseId: 'e2', date: changed.json.before.date })

    expect(undone.json.after.date).toBe('2026-11-05T20:00:00.000Z')
  })

  it('returns a readable tool error for bad input', async () => {
    const fake = seed()
    const c = await connect(fake)

    const result = await call(c, 'move_expenses', { expenseIds: ['e1', 'x1'], categoryId: 'fun' })

    expect(result).toMatchObject({ isError: true, text: 'No expense with id "x1". Nothing was moved.' })
  })

  it('rejects arguments that fail the schema', async () => {
    const c = await connect(seed())

    const result = await call(c, 'create_category', { name: 'Travel', color: 'orange' })

    expect(result.isError).toBe(true)
  })
})
