import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { mockComponent, mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { ref, type Ref } from 'vue'
import ClaudeConnect from '~/components/ClaudeConnect.vue'
import type { ApiToken } from '~/types'
import { findButton, findModal } from '../helpers/dom'

type Fn = Mock<(...args: unknown[]) => Promise<unknown>>

const mocks = vi.hoisted(() => ({
  user: undefined as unknown as Ref<{ uid: string } | null>,
  listTokens: undefined as unknown as Fn,
  createToken: undefined as unknown as Fn,
  revokeToken: undefined as unknown as Fn
}))

mockNuxtImport('useAuth', () => () => ({ user: mocks.user }))
mockNuxtImport('useApiTokens', () => () => ({
  listTokens: (...args: unknown[]) => mocks.listTokens(...args),
  createToken: (...args: unknown[]) => mocks.createToken(...args),
  revokeToken: (...args: unknown[]) => mocks.revokeToken(...args)
}))
mockComponent('UModal', async () => (await import('../helpers/stubs')).ModalStub)

const LAPTOP: ApiToken = { id: 'h1', name: 'Laptop', createdAt: '2026-11-01T10:00:00.000Z', lastUsedAt: null }
const DESKTOP: ApiToken = { id: 'h2', name: 'Desktop', createdAt: '2026-10-01T10:00:00.000Z', lastUsedAt: '2026-11-02T10:00:00.000Z' }

const mountPanel = async () => {
  const wrapper = await mountSuspended(ClaudeConnect)
  await flushPromises()
  return wrapper
}

type Wrapper = Awaited<ReturnType<typeof mountPanel>>

const createToken = async (wrapper: Wrapper) => {
  await findButton(wrapper, 'Create token').trigger('click')
  await flushPromises()
}

beforeEach(() => {
  mocks.user = ref({ uid: 'u1' })
  mocks.listTokens = vi.fn(async () => [LAPTOP, DESKTOP])
  mocks.createToken = vi.fn(async () => ({ ...LAPTOP, id: 'h3', name: 'Phone', token: 'spendy_secret' }))
  mocks.revokeToken = vi.fn(async () => ({ revoked: true }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ClaudeConnect', () => {
  it('lists the user\'s tokens', async () => {
    const wrapper = await mountPanel()

    const items = wrapper.findAll('.token-item')
    expect(items.map(item => item.find('.token-name').text())).toEqual(['Laptop', 'Desktop'])
    expect(items[0]!.text()).toContain('Never used')
    expect(items[1]!.text()).toContain('Last used')
  })

  it('says when there are no tokens', async () => {
    mocks.listTokens.mockResolvedValue([])

    const wrapper = await mountPanel()

    expect(wrapper.text()).toContain('No tokens yet.')
  })

  it('shows a new token once, inside the Claude Code command', async () => {
    const wrapper = await mountPanel()

    await wrapper.find('input').setValue('Phone')
    await createToken(wrapper)

    expect(mocks.createToken).toHaveBeenCalledWith('Phone')
    expect(wrapper.find('.command').text()).toBe(
      `claude mcp add --transport http spendy ${window.location.origin}/mcp --header "Authorization: Bearer spendy_secret"`
    )
    expect(wrapper.find<HTMLInputElement>('input').element.value).toBe('')
    expect(mocks.listTokens).toHaveBeenCalledTimes(2)
  })

  it('copies the command', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const wrapper = await mountPanel()
    await createToken(wrapper)

    await findButton(wrapper, 'Copy command').trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('spendy_secret'))
    expect(findButton(wrapper, 'Copied').exists()).toBe(true)
  })

  it('shows the server\'s reason when creating is refused', async () => {
    mocks.createToken.mockRejectedValue({ statusCode: 400, data: { statusMessage: 'You can have at most 10 tokens. Revoke one first.' } })
    const wrapper = await mountPanel()

    await createToken(wrapper)

    expect(wrapper.find('[role="alert"]').text()).toContain('You can have at most 10 tokens.')
    expect(wrapper.find('[data-testid="new-token"]').exists()).toBe(false)
  })

  it('hides server errors behind a generic message', async () => {
    mocks.createToken.mockRejectedValue({ statusCode: 500, data: { statusMessage: 'internal detail' } })
    const wrapper = await mountPanel()

    await createToken(wrapper)

    expect(wrapper.find('[role="alert"]').text()).toContain('Could not create a token.')
  })

  it('revokes a token after confirmation and drops the shown token', async () => {
    mocks.createToken.mockResolvedValue({ ...LAPTOP, token: 'spendy_secret' })
    const wrapper = await mountPanel()
    await createToken(wrapper)

    await findButton(wrapper.findAll('.token-item')[0]!, 'Revoke').trigger('click')
    const modal = findModal(wrapper, 'Revoke Token')
    expect(modal.text()).toContain('"Laptop"')

    await findButton(modal, 'Revoke').trigger('click')
    await flushPromises()

    expect(mocks.revokeToken).toHaveBeenCalledWith('h1')
    expect(findModal(wrapper, 'Revoke Token').exists()).toBe(false)
    expect(wrapper.find('[data-testid="new-token"]').exists()).toBe(false)
  })

  it('does not revoke when cancelled', async () => {
    const wrapper = await mountPanel()

    await findButton(wrapper.findAll('.token-item')[0]!, 'Revoke').trigger('click')
    await findButton(findModal(wrapper, 'Revoke Token'), 'Cancel').trigger('click')

    expect(mocks.revokeToken).not.toHaveBeenCalled()
  })

  it('reports a failure to load', async () => {
    mocks.listTokens.mockRejectedValue(new Error('offline'))

    const wrapper = await mountPanel()

    expect(wrapper.find('[role="alert"]').text()).toContain('Could not load your tokens.')
  })
})
