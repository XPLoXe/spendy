import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { createError, defineEventHandler, getHeader, readBody, setResponseHeader, toWebRequest } from 'h3'
import { bearerToken, resolveToken } from '../utils/apiTokens'
import { adminDb } from '../utils/firebaseAdmin'
import { createSpendyMcpServer } from '../utils/mcpServer'

// The MCP endpoint. Stateless: every POST authenticates with a personal access
// token, builds a server for that user and answers with plain JSON, which suits
// serverless functions. There is no server-to-client stream, so GET is refused.
export default defineEventHandler(async (event) => {
  const db = adminDb()
  const token = bearerToken(getHeader(event, 'authorization'))
  const access = token ? await resolveToken(db, token) : null

  if (!access) {
    setResponseHeader(event, 'WWW-Authenticate', 'Bearer realm="spendy"')
    throw createError({ statusCode: 401, statusMessage: 'Missing or revoked Spendy access token' })
  }

  if (event.method !== 'POST') {
    setResponseHeader(event, 'Allow', 'POST')
    throw createError({ statusCode: 405, statusMessage: 'Method not allowed' })
  }

  const server = createSpendyMcpServer(db, access.uid, access.timeZone)
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true
  })

  try {
    await server.connect(transport)
    return await transport.handleRequest(toWebRequest(event), { parsedBody: await readBody(event) })
  } finally {
    await server.close()
  }
})
