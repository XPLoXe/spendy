import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, toWebHandler } from 'h3'
import { TEST_USER_UID } from '../../../server/utils/testLogin'

const mocks = vi.hoisted(() => ({ createCustomToken: vi.fn() }))

vi.mock('../../../server/utils/firebaseAdmin', () => ({
  adminAuth: () => ({ createCustomToken: mocks.createCustomToken })
}))

const { default: handler } = await import('../../../server/api/test-login.post')
const send = toWebHandler(createApp().use('/api/test-login', handler))

const SECRET = 's'.repeat(40)

const login = (body: unknown = { secret: SECRET }) =>
  send(new Request('http://localhost/api/test-login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  }))

beforeEach(() => {
  mocks.createCustomToken.mockReset().mockResolvedValue('custom-token')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('TEST_LOGIN_SECRET', SECRET)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('POST /api/test-login', () => {
  it('signs in only the test user, given the secret', async () => {
    const response = await login()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ token: 'custom-token' })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(mocks.createCustomToken.mock.calls).toEqual([[TEST_USER_UID]])
  })

  it('ignores any user the caller asks for', async () => {
    await login({ secret: SECRET, uid: 'someone-else' })

    expect(mocks.createCustomToken.mock.calls).toEqual([[TEST_USER_UID]])
  })

  it.each(['production', 'development', undefined])('does not exist when VERCEL_ENV is %s, even with the right secret', async (env) => {
    vi.stubEnv('VERCEL_ENV', env)

    expect((await login()).status).toBe(404)
    expect(mocks.createCustomToken).not.toHaveBeenCalled()
  })

  it.each([undefined, '', '   ', 'too-short'])('does not exist when the configured secret is %j', async (secret) => {
    vi.stubEnv('TEST_LOGIN_SECRET', secret)

    expect((await login({ secret })).status).toBe(404)
    expect(mocks.createCustomToken).not.toHaveBeenCalled()
  })

  it.each([{ secret: 'x'.repeat(40) }, { secret: '' }, { secret: [SECRET] }, { secret: null }, {}])('refuses %j', async (body) => {
    expect((await login(body)).status).toBe(401)
    expect(mocks.createCustomToken).not.toHaveBeenCalled()
  })

  it('tolerates whitespace pasted around the secret', async () => {
    vi.stubEnv('TEST_LOGIN_SECRET', `${SECRET}\n`)

    expect((await login({ secret: ` ${SECRET}\r\n` })).status).toBe(200)
  })
})
