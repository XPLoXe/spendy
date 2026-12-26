import { createHash, randomBytes } from 'node:crypto'
import type { DocumentData, Firestore } from 'firebase-admin/firestore'
import { SpendyError, checkTimeZone, toDate } from './spendy'

// Personal access tokens for the MCP endpoint. Only a SHA-256 hash of each
// token is stored, as the document id, so a leaked database does not leak
// working tokens. Clients must never read or write this collection directly.
export const TOKENS_COLLECTION = 'apiTokens'
export const TOKEN_PREFIX = 'spendy_'
export const MAX_TOKENS_PER_USER = 10
export const MAX_TOKEN_NAME_LENGTH = 40

// lastUsedAt is informational, so it is refreshed at most this often.
const LAST_USED_REFRESH_MS = 5 * 60 * 1000

const TOKEN_PATTERN = /^spendy_[A-Za-z0-9_-]{43}$/

export interface ApiTokenInfo {
  id: string
  name: string
  createdAt: string
  lastUsedAt: string | null
}

export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex')

export const generateToken = () =>
  TOKEN_PREFIX + randomBytes(32).toString('base64url')

// The token from an `Authorization: Bearer <token>` header, or null.
export const bearerToken = (header: string | null | undefined) => {
  const match = header?.match(/^Bearer\s+(\S+)\s*$/i)
  return match ? match[1]! : null
}

const toInfo = (id: string, data: DocumentData): ApiTokenInfo => ({
  id,
  name: data.name,
  createdAt: toDate(data.createdAt).toISOString(),
  lastUsedAt: data.lastUsedAt ? toDate(data.lastUsedAt).toISOString() : null
})

export const listTokens = async (db: Firestore, uid: string) => {
  const snapshot = await db.collection(TOKENS_COLLECTION).where('userId', '==', uid).get()
  return snapshot.docs
    .map(doc => toInfo(doc.id, doc.data()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

// Returns the plain token. It is not stored, so this is the only chance to see
// it. The browser's time zone is stored, since MCP requests don't carry one.
export const createToken = async (db: Firestore, uid: string, rawName: unknown, timeZone?: unknown) => {
  const name = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : 'Claude'
  if (name.length > MAX_TOKEN_NAME_LENGTH) {
    throw new SpendyError(`Token names can be at most ${MAX_TOKEN_NAME_LENGTH} characters.`)
  }

  const existing = await listTokens(db, uid)
  if (existing.length >= MAX_TOKENS_PER_USER) {
    throw new SpendyError(`You can have at most ${MAX_TOKENS_PER_USER} tokens. Revoke one first.`)
  }

  const token = generateToken()
  const id = hashToken(token)
  const createdAt = new Date()
  await db.collection(TOKENS_COLLECTION).doc(id).set({
    userId: uid,
    name,
    createdAt,
    lastUsedAt: null,
    timeZone: checkTimeZone(timeZone)
  })

  return { ...toInfo(id, { name, createdAt }), token }
}

export const revokeToken = async (db: Firestore, uid: string, id: string) => {
  const ref = db.collection(TOKENS_COLLECTION).doc(id)
  const snapshot = await ref.get()
  if (!snapshot.exists || snapshot.data()!.userId !== uid) {
    throw new SpendyError('Token not found.')
  }
  await ref.delete()
}

// The uid a token belongs to and its time zone, or null if it is malformed, unknown or revoked.
export const resolveToken = async (db: Firestore, token: string, now = new Date()) => {
  if (!TOKEN_PATTERN.test(token)) {
    return null
  }

  const ref = db.collection(TOKENS_COLLECTION).doc(hashToken(token))
  const snapshot = await ref.get()
  if (!snapshot.exists) {
    return null
  }

  const data = snapshot.data()!
  const lastUsed = data.lastUsedAt ? toDate(data.lastUsedAt).getTime() : 0
  if (now.getTime() - lastUsed > LAST_USED_REFRESH_MS) {
    await ref.update({ lastUsedAt: now })
  }

  return { uid: data.userId as string, timeZone: checkTimeZone(data.timeZone) }
}
