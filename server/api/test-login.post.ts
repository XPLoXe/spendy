import { createError, defineEventHandler, readBody, setResponseHeader } from 'h3'
import { adminAuth } from '../utils/firebaseAdmin'
import { TEST_USER_UID, secretMatches, testLoginSecret } from '../utils/testLogin'

// Trades the staging test secret for a Firebase sign-in token for the test user.
export default defineEventHandler(async (event) => {
  const expected = testLoginSecret()
  if (!expected) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const body = await readBody<{ secret?: unknown } | undefined>(event)
  if (!secretMatches(body?.secret, expected)) {
    throw createError({ statusCode: 401, statusMessage: 'Wrong secret' })
  }

  setResponseHeader(event, 'Cache-Control', 'no-store')
  return { token: await adminAuth().createCustomToken(TEST_USER_UID) }
})
