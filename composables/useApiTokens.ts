import type { ApiToken, NewApiToken } from '~/types'

// The signed-in user's MCP access tokens, through the server's token API. The
// apiTokens collection is server-only, so this never touches Firestore.
export const useApiTokens = () => {
  const { user } = useAuth()

  const headers = async () => {
    if (!user.value) {
      throw new Error('You need to be signed in.')
    }
    return { Authorization: `Bearer ${await user.value.getIdToken()}` }
  }

  const listTokens = async () =>
    $fetch<ApiToken[]>('/api/tokens', { headers: await headers() })

  const createToken = async (name: string) =>
    $fetch<NewApiToken>('/api/tokens', {
      method: 'POST',
      body: { name, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
      headers: await headers()
    })

  const revokeToken = async (id: string) =>
    $fetch(`/api/tokens/${encodeURIComponent(id)}`, { method: 'DELETE', headers: await headers() })

  return { listTokens, createToken, revokeToken }
}
