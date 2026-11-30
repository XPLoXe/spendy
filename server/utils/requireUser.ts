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

  try {
    return (await adminAuth().verifyIdToken(idToken)).uid
  } catch {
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
