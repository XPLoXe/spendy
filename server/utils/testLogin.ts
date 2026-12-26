import { createHash, timingSafeEqual } from 'node:crypto'

// Sign-in for testing on staging without a Google account. It can only ever
// sign in this one ordinary user, who sees nobody else's data.
export const TEST_USER_UID = 'staging-test-user'

// Long enough that guessing is hopeless without any rate limiting.
export const MIN_TEST_SECRET_LENGTH = 32

type Env = Record<string, string | undefined>

// The secret test sign-in expects, or null where it is switched off. It is off
// everywhere except Vercel Preview deployments (so in production even if the
// secret is set there by mistake), and wherever the secret is missing or short.
export const testLoginSecret = (env: Env = process.env) => {
  const secret = env.TEST_LOGIN_SECRET?.trim()
  if (env.VERCEL_ENV !== 'preview' || !secret || secret.length < MIN_TEST_SECRET_LENGTH) {
    return null
  }
  return secret
}

const digest = (value: string) => createHash('sha256').update(value).digest()

// Compares hashes in constant time, so timing reveals nothing about the secret.
export const secretMatches = (given: unknown, expected: string) =>
  typeof given === 'string' && timingSafeEqual(digest(given.trim()), digest(expected))
