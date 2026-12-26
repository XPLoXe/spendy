import { createError, defineEventHandler, setResponseHeader } from 'h3'
import { TEST_USER_UID, isTestLoginEnabled } from '../../utils/testLogin'
import { adminAuth } from '../utils/firebaseAdmin'

// A Firebase sign-in token for the test user, on staging and localhost only.
export default defineEventHandler(async (event) => {
  if (!isTestLoginEnabled(process.env, !!import.meta.dev)) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  setResponseHeader(event, 'Cache-Control', 'no-store')
  return { token: await adminAuth().createCustomToken(TEST_USER_UID) }
})
