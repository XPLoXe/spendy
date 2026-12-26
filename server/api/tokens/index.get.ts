import { defineEventHandler } from 'h3'
import { listTokens } from '../../utils/apiTokens'
import { adminDb } from '../../utils/firebaseAdmin'
import { requireUser } from '../../utils/requireUser'

export default defineEventHandler(async (event) => {
  const uid = await requireUser(event)
  return listTokens(adminDb(), uid)
})
