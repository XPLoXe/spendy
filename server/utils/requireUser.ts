import { createError, getHeader, type H3Event } from 'h3'
import { bearerToken } from './apiTokens'
import { adminAuth } from './firebaseAdmin'
import { SpendyError } from './spendy'

// The uid of the signed-in Spendy user, from the Firebase ID token the app
// sends as `Authorization: Bearer <idToken>`.
export const requireUser = async (event: H3Event) => {
  const idToken = bearerToken(getHeader(event, 'authorization'))
  if (!idToken) {
    throw createError({ statusCode: 401, statusMessage: 'Sign in required' })
  }

  // Outside the try: a missing or broken service account is the server's
  // fault, so it must surface as a logged 500, not as "Sign in required".
  const auth = adminAuth()

  try {
    return (await auth.verifyIdToken(idToken)).uid
  } catch (error) {
    // Logged because a key for the wrong Firebase project also ends up here.
    // eslint-disable-next-line no-console
    console.warn('Refused a Firebase ID token:', error instanceof Error ? error.message : error)
    throw createError({ statusCode: 401, statusMessage: 'Sign in required' })
  }
}

// Turns a SpendyError into a 400 with its message; anything else is rethrown.
export const asBadRequest = (error: unknown): never => {
  if (error instanceof SpendyError) {
    throw createError({ statusCode: 400, statusMessage: error.message })
  }
  throw error
}
