import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, toWebHandler } from 'h3'
import { TEST_USER_UID, isTestLoginEnabled } from '~/utils/testLogin'

const mocks = vi.hoisted(() => ({ createCustomToken: vi.fn() }))

vi.mock('../../../server/utils/firebaseAdmin', () => ({
  adminAuth: () => ({ createCustomToken: mocks.createCustomToken })
}))

const { default: handler } = await import('../../../server/api/test-login.post')
const send = toWebHandler(createApp().use('/api/test-login', handler))

const login = (body?: unknown) =>
  send(new Request('http://localhost/api/test-login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {})
  }))

beforeEach(() => {
  mocks.createCustomToken.mockReset().mockResolvedValue('custom-token')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('TEST_LOGIN_SECRET', 'secret')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('isTestLoginEnabled', () => {
  const on = { TEST_LOGIN_SECRET: 'secret' }

  it.each([
    ['staging', { ...on, VERCEL_ENV: 'preview' }, false, true],
    ['localhost', on, true, true],
    ['production', { ...on, VERCEL_ENV: 'production' }, false, false],
    ['production, even in a dev build', { ...on, VERCEL_ENV: 'production' }, true, false],
    ['a production build outside Vercel', on, false, false],
    ['a preview without the secret', { VERCEL_ENV: 'preview' }, false, false],
    ['a preview with a blank secret', { VERCEL_ENV: 'preview', TEST_LOGIN_SECRET: ' ' }, false, false],
    ['localhost without the secret', {}, true, false]
  ])('%s', (_, env, isDev, expected) => {
    expect(isTestLoginEnabled(env, isDev)).toBe(expected)
  })
})

describe('POST /api/test-login', () => {
  it('signs in the test user, whoever the caller asks for', async () => {
    const response = await login({ uid: 'someone-else' })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ token: 'custom-token' })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(mocks.createCustomToken.mock.calls).toEqual([[TEST_USER_UID]])
  })

  it('does not exist in production, or without the secret', async () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    expect((await login()).status).toBe(404)

    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('TEST_LOGIN_SECRET', undefined)
    expect((await login()).status).toBe(404)

    expect(mocks.createCustomToken).not.toHaveBeenCalled()
  })
})
