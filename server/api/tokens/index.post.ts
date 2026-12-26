import { defineEventHandler, readBody } from 'h3'
import { createToken } from '../../utils/apiTokens'
import { adminDb } from '../../utils/firebaseAdmin'
import { asBadRequest, requireUser } from '../../utils/requireUser'

export default defineEventHandler(async (event) => {
  const uid = await requireUser(event)
  const body = await readBody<{ name?: unknown, timeZone?: unknown } | undefined>(event)
  return createToken(adminDb(), uid, body?.name, body?.timeZone).catch(asBadRequest)
})
