import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createApp, toNodeListener, toWebHandler } from 'h3'
import { CATEGORY_PALETTE } from '~/constants'
import { createToken } from '../../../server/utils/apiTokens'
import { createFakeFirestore } from '../helpers/fakeFirestore'

const mocks = vi.hoisted(() => ({ db: undefined as unknown }))

vi.mock('../../../server/utils/firebaseAdmin', () => ({ adminDb: () => mocks.db }))

const { default: handler } = await import('../../../server/routes/mcp')
const app = createApp().use('/mcp', handler)
const fetchMcp = toWebHandler(app)

let token: string

beforeEach(async () => {
  const fake = createFakeFirestore({
    categories: { fun: { name: 'Entertainment', color: CATEGORY_PALETTE.violet, userId: 'u1' } },
    expenses: {
      e1: { amount: 450, description: 'Flight to Rome', categoryId: 'fun', categoryName: 'Entertainment', userId: 'u1', createdAt: new Date('2026-10-03T10:00:00Z') }
    }
  })
  mocks.db = fake.db
  token = (await createToken(fake.db, 'u1', 'Test')).token
})

const rpc = (body: unknown, auth: string | null = `Bearer ${token}`, method = 'POST') =>
  fetchMcp(new Request('http://localhost/mcp', {
    method,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
      ...(auth ? { authorization: auth } : {})
    },
    body: method === 'POST' ? JSON.stringify(body) : undefined
  }))

describe('POST /mcp', () => {
  it('answers initialize with the server\'s name and instructions', async () => {
    const response = await rpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }
    })

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.result.serverInfo.name).toBe('spendy')
    expect(body.result.instructions).toContain('Nothing can be deleted')
  })

  it('runs a tool for the token\'s owner', async () => {
    const response = await rpc({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'search_expenses', arguments: { text: 'rome' } }
    })

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(JSON.parse(body.result.content[0].text).expenses.map((e: { id: string }) => e.id)).toEqual(['e1'])
  })

  it('gives the wallet in the token\'s time zone', async () => {
    token = (await createToken(mocks.db as Parameters<typeof createToken>[0], 'u1', 'Test', 'Asia/Tokyo')).token

    const response = await rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_wallet', arguments: {} } })

    const body = await response.json()
    expect(JSON.parse(body.result.content[0].text).timeZone).toBe('Asia/Tokyo')
  })

  it('refuses a request without a valid token', async () => {
    for (const auth of [null, 'Bearer spendy_wrong', 'Basic abc']) {
      const response = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, auth)

      expect(response.status).toBe(401)
      expect(response.headers.get('www-authenticate')).toBe('Bearer realm="spendy"')
    }
  })

  it('refuses GET, since it has no stream to offer', async () => {
    const response = await rpc(undefined, `Bearer ${token}`, 'GET')

    expect(response.status).toBe(405)
  })

  // Vercel runs the handler on Node, where the body arrives as a stream.
  it('works behind a Node HTTP server', async () => {
    const server = createServer(toNodeListener(app))
    await new Promise<void>(resolve => server.listen(0, resolve))
    const { port } = server.address() as AddressInfo

    try {
      const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_categories', arguments: {} } })
      })

      expect(response.status).toBe(200)
      const body = await response.json()
      expect(JSON.parse(body.result.content[0].text)).toEqual([
        { id: 'fun', name: 'Entertainment', color: 'violet', expenseCount: 1, total: 450 }
      ])
    } finally {
      server.close()
    }
  })
})
