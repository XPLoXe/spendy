import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { signInWithCustomToken } from 'firebase/auth'
import TestLoginPage from '~/pages/test-login.vue'

const mocks = vi.hoisted(() => ({ auth: { name: 'auth' }, navigateTo: vi.fn(), status: 200 }))

mockNuxtImport('useNuxtApp', original => () => new Proxy(original(), {
  get: (target, key) => key === '$auth' ? mocks.auth : Reflect.get(target, key)
}))
mockNuxtImport('navigateTo', () => mocks.navigateTo)

vi.mock('firebase/auth', async original => ({
  ...await original<typeof import('firebase/auth')>(),
  signInWithCustomToken: vi.fn()
}))

registerEndpoint('/api/test-login', {
  method: 'POST',
  handler: async (event) => {
    if (mocks.status !== 200) throw createError({ statusCode: mocks.status })
    return { token: `token-for-${(await readBody(event)).secret}` }
  }
})

const submit = async (secret: string) => {
  const wrapper = await mountSuspended(TestLoginPage)
  await wrapper.find('input').setValue(secret)
  await wrapper.find('form').trigger('submit')
  await flushPromises()
  await vi.waitFor(() => {
    if (!mocks.navigateTo.mock.calls.length && !wrapper.find('[role="alert"]').exists()) throw new Error('pending')
  })
  return wrapper
}

beforeEach(() => {
  mocks.status = 200
  mocks.navigateTo.mockReset()
  vi.mocked(signInWithCustomToken).mockReset()
})

describe('test sign-in page', () => {
  it('signs in with the token and opens the dashboard', async () => {
    await submit('abc')

    expect(signInWithCustomToken).toHaveBeenCalledWith(mocks.auth, 'token-for-abc')
    expect(mocks.navigateTo).toHaveBeenCalledWith('/')
  })

  it('hides the secret as it is typed', async () => {
    const wrapper = await mountSuspended(TestLoginPage)

    expect(wrapper.find('input').attributes('type')).toBe('password')
  })

  it.each([[401, 'Wrong secret.'], [404, 'Test sign-in is switched off here.']])('explains a %i', async (status, message) => {
    mocks.status = status
    const wrapper = await submit('abc')

    expect(wrapper.text()).toContain(message)
    expect(signInWithCustomToken).not.toHaveBeenCalled()
    expect(mocks.navigateTo).not.toHaveBeenCalled()
  })
})
