<template>
  <UCard>
    <template #header>
      <UiCardHeader title="Connect Claude" />
    </template>

    <div class="claude-connect">
      <p class="intro">
        A token lets Claude read your expenses, add and edit them, and manage
        categories. Claude cannot delete anything.
      </p>

      <div class="create-row">
        <UInput
          v-model="name"
          class="flex-1"
          :maxlength="40"
          placeholder="Token name, e.g. Laptop"
          aria-label="Token name"
        />
        <UButton
          :loading="creating"
          @click="create"
        >
          Create token
        </UButton>
      </div>

      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="error"
        role="alert"
      />

      <div
        v-if="newToken"
        class="new-token"
        data-testid="new-token"
      >
        <p class="new-token-title">
          Copy it now: the token won't be shown again.
        </p>
        <p class="new-token-help">
          Run this in a terminal to add Spendy to Claude Code:
        </p>
        <pre class="command">{{ command }}</pre>
        <UButton
          icon="i-lucide-copy"
          color="neutral"
          variant="outline"
          size="sm"
          @click="copyCommand"
        >
          {{ copied ? 'Copied' : 'Copy command' }}
        </UButton>
      </div>

      <ul
        v-if="tokens.length"
        class="token-list"
      >
        <li
          v-for="token in tokens"
          :key="token.id"
          class="token-item"
        >
          <div class="token-text">
            <span class="token-name">{{ token.name }}</span>
            <span class="token-meta">
              Created {{ formatDate(token.createdAt) }} ·
              {{ token.lastUsedAt ? `Last used ${formatDate(token.lastUsedAt)}` : 'Never used' }}
            </span>
          </div>
          <UButton
            color="error"
            variant="ghost"
            size="xs"
            @click="tokenToRevoke = token"
          >
            Revoke
          </UButton>
        </li>
      </ul>
      <p
        v-else-if="loaded"
        class="empty"
      >
        No tokens yet.
      </p>
    </div>

    <UModal
      :open="!!tokenToRevoke"
      title="Revoke Token"
      @update:open="tokenToRevoke = null"
    >
      <template #body>
        <p class="modal-text">
          Claude will lose access through "{{ tokenToRevoke?.name }}" straight away.
        </p>
      </template>

      <template #footer>
        <div class="modal-actions">
          <UButton
            class="modal-button"
            color="error"
            @click="revoke"
          >
            Revoke
          </UButton>
          <UButton
            class="modal-button"
            color="neutral"
            variant="outline"
            @click="tokenToRevoke = null"
          >
            Cancel
          </UButton>
        </div>
      </template>
    </UModal>
  </UCard>
</template>

<script setup lang="ts">
import type { ApiToken, NewApiToken } from '~/types'

// Whether its tab is the open one: the panel stays mounted behind the others.
const props = defineProps<{ active?: boolean }>()

const { user } = useAuth()
const { listTokens, createToken, revokeToken } = useApiTokens()

const tokens = ref<ApiToken[]>([])
const loaded = ref(false)
const name = ref('')
const creating = ref(false)
const error = ref<string | null>(null)
const newToken = ref<NewApiToken | null>(null)
const copied = ref(false)
const tokenToRevoke = ref<ApiToken | null>(null)

const command = computed(() => newToken.value
  ? `claude mcp add --transport http spendy ${window.location.origin}/mcp --header "Authorization: Bearer ${newToken.value.token}"`
  : '')

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

// The server's message for a 400, a generic one for anything else.
const messageOf = (caught: unknown, fallback: string) => {
  const data = (caught as { data?: { statusMessage?: string }, statusCode?: number })
  return data?.statusCode === 400 && data.data?.statusMessage ? data.data.statusMessage : fallback
}

// Only the latest request counts, so a slow one can't bring back a revoked token.
let latestLoad = 0

const load = async ({ quiet = false } = {}) => {
  const current = ++latestLoad
  try {
    const list = await listTokens()
    if (current !== latestLoad) return
    tokens.value = list
    loaded.value = true
  } catch (caught) {
    if (current !== latestLoad) return
    // eslint-disable-next-line no-console
    console.error('Error loading tokens:', caught)
    if (!quiet) {
      error.value = 'Could not load your tokens.'
    }
  }
}

const create = async () => {
  creating.value = true
  error.value = null
  copied.value = false

  try {
    newToken.value = await createToken(name.value)
    name.value = ''
    await load()
  } catch (caught) {
    // eslint-disable-next-line no-console
    console.error('Error creating token:', caught)
    error.value = messageOf(caught, 'Could not create a token.')
  } finally {
    creating.value = false
  }
}

const copyCommand = async () => {
  try {
    await navigator.clipboard.writeText(command.value)
    copied.value = true
  } catch (caught) {
    // eslint-disable-next-line no-console
    console.error('Error copying command:', caught)
  }
}

const revoke = async () => {
  const token = tokenToRevoke.value
  tokenToRevoke.value = null
  if (!token) return

  error.value = null
  try {
    await revokeToken(token.id)
    if (newToken.value?.id === token.id) {
      newToken.value = null
    }
    await load()
  } catch (caught) {
    // eslint-disable-next-line no-console
    console.error('Error revoking token:', caught)
    error.value = 'Could not revoke the token.'
  }
}

watch(user, (current) => {
  if (current) {
    void load()
  }
}, { immediate: true })

// "Last used" changes outside this page, so catch up when the tab is opened and
// when the user comes back to the window, say from the terminal.
const refresh = () => {
  if (props.active && user.value) {
    void load({ quiet: true })
  }
}

watch(() => props.active, refresh)
onMounted(() => window.addEventListener('focus', refresh))
onUnmounted(() => window.removeEventListener('focus', refresh))
</script>

<style scoped>
@reference "~/assets/css/main.css";

.claude-connect {
  @apply space-y-4;
}

.intro {
  @apply text-sm text-toned;
}

.create-row {
  @apply flex gap-2;
}

.new-token {
  @apply space-y-2 rounded-md border border-default bg-muted p-3;
}

.new-token-title {
  @apply text-sm font-semibold text-highlighted;
}

.new-token-help {
  @apply text-sm text-toned;
}

.command {
  @apply text-xs whitespace-pre-wrap break-all rounded bg-default p-2 text-highlighted;
}

.token-list {
  @apply divide-y divide-default;
}

.token-item {
  @apply flex items-center justify-between gap-3 py-2;
}

.token-text {
  @apply flex flex-col min-w-0;
}

.token-name {
  @apply font-medium text-highlighted truncate;
}

.token-meta {
  @apply text-xs text-muted;
}

.empty {
  @apply text-sm text-muted;
}

.modal-text {
  @apply text-toned;
}

.modal-actions {
  @apply flex gap-3 w-full;
}

.modal-button {
  @apply flex-1;
}
</style>
