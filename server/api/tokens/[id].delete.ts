import { defineEventHandler, getRouterParam } from 'h3'
import { revokeToken } from '../../utils/apiTokens'
import { adminDb } from '../../utils/firebaseAdmin'
import { asBadRequest, requireUser } from '../../utils/requireUser'

export default defineEventHandler(async (event) => {
  const uid = await requireUser(event)
  await revokeToken(adminDb(), uid, getRouterParam(event, 'id') ?? '').catch(asBadRequest)
  return { revoked: true }
})
