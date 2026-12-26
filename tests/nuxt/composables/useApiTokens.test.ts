import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, registerEndpoint } from '@nuxt/test-utils/runtime'
import { getHeader, readBody, type H3Event } from 'h3'
import { ref, type Ref } from 'vue'
import { useApiTokens } from '~/composables/useApiTokens'

const mocks = vi.hoisted(() => ({
  user: undefined as unknown as Ref<{ getIdToken: () => Promise<string> } | null>,
  requests: [] as { method: string, auth?: string, body?: unknown }[]
}))

mockNuxtImport('useAuth', () => () => ({ user: mocks.user }))

const record = async (event: H3Event) => {
  // Each endpoint is registered at one path, so reaching it checks the URL.
  mocks.requests.push({
    method: event.method,
    auth: getHeader(event, 'authorization'),
    ...(event.method === 'POST' ? { body: await readBody(event) } : {})
  })
  return { ok: true }
}

registerEndpoint('/api/tokens', { method: 'GET', handler: record })
registerEndpoint('/api/tokens', { method: 'POST', handler: record })
registerEndpoint('/api/tokens/abc', { method: 'DELETE', handler: record })

beforeEach(() => {
  mocks.user = ref({ getIdToken: async () => 'id-token' })
  mocks.requests = []
})

describe('useApiTokens', () => {
  it('lists tokens with the user\'s ID token', async () => {
    await expect(useApiTokens().listTokens()).resolves.toEqual({ ok: true })

    expect(mocks.requests).toEqual([{ method: 'GET', auth: 'Bearer id-token' }])
  })

  it('creates a named token', async () => {
    await useApiTokens().createToken('Laptop')

    expect(mocks.requests).toEqual([
      { method: 'POST', auth: 'Bearer id-token', body: { name: 'Laptop', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } }
    ])
  })

  it('revokes a token by id', async () => {
    await useApiTokens().revokeToken('abc')

    expect(mocks.requests).toEqual([{ method: 'DELETE', auth: 'Bearer id-token' }])
  })

  it('refuses when signed out', async () => {
    mocks.user.value = null

    await expect(useApiTokens().listTokens()).rejects.toThrow('You need to be signed in.')
    expect(mocks.requests).toEqual([])
  })
})
