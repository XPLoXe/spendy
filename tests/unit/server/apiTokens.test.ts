import { describe, expect, it } from 'vitest'
import {
  MAX_TOKENS_PER_USER,
  bearerToken,
  createToken,
  generateToken,
  hashToken,
  listTokens,
  resolveToken,
  revokeToken
} from '../../../server/utils/apiTokens'
import { SpendyError } from '../../../server/utils/spendy'
import { createFakeFirestore } from '../helpers/fakeFirestore'

describe('bearerToken', () => {
  it('reads the token from an Authorization header', () => {
    expect(bearerToken('Bearer abc')).toBe('abc')
    expect(bearerToken('bearer  abc ')).toBe('abc')
  })

  it('returns null for anything else', () => {
    expect(bearerToken(undefined)).toBeNull()
    expect(bearerToken('Basic abc')).toBeNull()
    expect(bearerToken('Bearer a b')).toBeNull()
  })
})

describe('tokens', () => {
  it('generates distinct, well-formed tokens', () => {
    const token = generateToken()

    expect(token).toMatch(/^spendy_[A-Za-z0-9_-]{43}$/)
    expect(generateToken()).not.toBe(token)
  })

  it('stores only the hash, and resolves the token to its owner', async () => {
    const fake = createFakeFirestore()

    const created = await createToken(fake.db, 'u1', ' Laptop ')

    expect(created).toMatchObject({ name: 'Laptop', lastUsedAt: null, id: hashToken(created.token) })
    expect(JSON.stringify(fake.all('apiTokens'))).not.toContain(created.token)
    expect(await resolveToken(fake.db, created.token)).toEqual({ uid: 'u1', timeZone: 'UTC' })
  })

  it('remembers the time zone, ignoring one that does not exist', async () => {
    const fake = createFakeFirestore()
    const zoneOf = async (timeZone: unknown) =>
      (await resolveToken(fake.db, (await createToken(fake.db, 'u1', 'Laptop', timeZone)).token))!.timeZone

    expect(await zoneOf('Europe/Madrid')).toBe('Europe/Madrid')
    expect(await zoneOf('Mars/Base')).toBe('UTC')
    expect(await zoneOf({})).toBe('UTC')
  })

  it('names a token "Claude" when no name is given', async () => {
    const fake = createFakeFirestore()

    expect((await createToken(fake.db, 'u1', undefined)).name).toBe('Claude')
  })

  it('does not resolve a malformed, unknown or revoked token', async () => {
    const fake = createFakeFirestore()
    const created = await createToken(fake.db, 'u1', 'Laptop')

    expect(await resolveToken(fake.db, 'not-a-token')).toBeNull()
    expect(await resolveToken(fake.db, generateToken())).toBeNull()

    await revokeToken(fake.db, 'u1', created.id)

    expect(await resolveToken(fake.db, created.token)).toBeNull()
  })

  it('refreshes lastUsedAt at most every five minutes', async () => {
    const fake = createFakeFirestore()
    const { id, token } = await createToken(fake.db, 'u1', 'Laptop')
    const first = new Date('2026-11-30T10:00:00Z')

    await resolveToken(fake.db, token, first)
    await resolveToken(fake.db, token, new Date('2026-11-30T10:04:00Z'))

    expect(fake.doc('apiTokens', id)!.lastUsedAt).toEqual(first)

    const later = new Date('2026-11-30T10:06:00Z')
    await resolveToken(fake.db, token, later)

    expect(fake.doc('apiTokens', id)!.lastUsedAt).toEqual(later)
  })

  it('lists only the user\'s tokens, newest first', async () => {
    const fake = createFakeFirestore({
      apiTokens: {
        a: { userId: 'u1', name: 'Old', createdAt: new Date('2026-01-01'), lastUsedAt: null },
        b: { userId: 'u1', name: 'New', createdAt: new Date('2026-06-01'), lastUsedAt: new Date('2026-06-02') },
        c: { userId: 'u2', name: 'Theirs', createdAt: new Date('2026-07-01'), lastUsedAt: null }
      }
    })

    expect(await listTokens(fake.db, 'u1')).toEqual([
      { id: 'b', name: 'New', createdAt: '2026-06-01T00:00:00.000Z', lastUsedAt: '2026-06-02T00:00:00.000Z' },
      { id: 'a', name: 'Old', createdAt: '2026-01-01T00:00:00.000Z', lastUsedAt: null }
    ])
  })

  it('refuses a long name and more than the token limit', async () => {
    const fake = createFakeFirestore()

    await expect(createToken(fake.db, 'u1', 'x'.repeat(41))).rejects.toThrow(SpendyError)

    for (let i = 0; i < MAX_TOKENS_PER_USER; i++) {
      await createToken(fake.db, 'u1', `Token ${i}`)
    }

    await expect(createToken(fake.db, 'u1', 'One more')).rejects.toThrow('You can have at most 10 tokens. Revoke one first.')
  })

  it('does not let a user revoke someone else\'s token', async () => {
    const fake = createFakeFirestore()
    const theirs = await createToken(fake.db, 'u2', 'Theirs')

    await expect(revokeToken(fake.db, 'u1', theirs.id)).rejects.toThrow('Token not found.')
    expect(await resolveToken(fake.db, theirs.token)).toMatchObject({ uid: 'u2' })
  })
})
