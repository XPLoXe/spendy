import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineEventHandler, toWebHandler } from 'h3'

const mocks = vi.hoisted(() => ({ adminAuth: vi.fn(), verifyIdToken: vi.fn() }))

vi.mock('../../../server/utils/firebaseAdmin', () => ({ adminAuth: mocks.adminAuth }))

const { requireUser } = await import('../../../server/utils/requireUser')

const onError = vi.fn()
const send = toWebHandler(createApp({ onError }).use(defineEventHandler(async event => ({ uid: await requireUser(event) }))))
const request = (authorization?: string) =>
  send(new Request('http://localhost/', { headers: authorization ? { authorization } : {} }))

beforeEach(() => {
  onError.mockReset()
  mocks.verifyIdToken.mockReset().mockResolvedValue({ uid: 'u1' })
  mocks.adminAuth.mockReset().mockReturnValue({ verifyIdToken: mocks.verifyIdToken })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('requireUser', () => {
  it('returns the uid of a valid ID token', async () => {
    expect(await (await request('Bearer id-token')).json()).toEqual({ uid: 'u1' })
  })

  it('answers 401 without an ID token', async () => {
    expect((await request()).status).toBe(401)
    expect(mocks.adminAuth).not.toHaveBeenCalled()
  })

  it('answers 401 and logs why when Firebase refuses the ID token', async () => {
    mocks.verifyIdToken.mockRejectedValue(new Error('incorrect "aud" claim'))

    expect((await request('Bearer id-token')).status).toBe(401)
    expect(console.warn).toHaveBeenCalledWith(expect.any(String), 'incorrect "aud" claim')
  })

  it('answers 500, not 401, when the service account is missing or broken', async () => {
    mocks.adminAuth.mockImplementation(() => { throw new Error('FIREBASE_SERVICE_ACCOUNT is not set.') })

    expect((await request('Bearer id-token')).status).toBe(500)
    // Unhandled errors are the ones Nitro logs.
    expect(onError.mock.calls[0]![0]).toMatchObject({ unhandled: true, message: 'FIREBASE_SERVICE_ACCOUNT is not set.' })
  })
})
