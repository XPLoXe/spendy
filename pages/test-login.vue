<template>
  <UContainer class="page">
    <UCard class="card">
      <template #header>
        <UiCardHeader title="Staging test sign-in" />
      </template>

      <form
        class="form"
        @submit.prevent="signIn"
      >
        <p class="intro">
          Signs in as the shared test user. Only works on staging.
        </p>
        <UInput
          v-model="secret"
          type="password"
          autocomplete="off"
          placeholder="Test secret"
          aria-label="Test secret"
        />
        <UButton
          type="submit"
          :loading="signingIn"
          :disabled="!secret"
        >
          Sign in as test user
        </UButton>
        <UAlert
          v-if="error"
          color="error"
          variant="subtle"
          icon="i-lucide-circle-alert"
          :title="error"
          role="alert"
        />
      </form>
    </UCard>
  </UContainer>
</template>

<script setup lang="ts">
import { signInWithCustomToken, type Auth } from 'firebase/auth'

// Hides the page outside Vercel Preview deployments. The server route enforces
// the same rule by itself; this only keeps the page out of sight.
if (import.meta.server && process.env.VERCEL_ENV !== 'preview') {
  throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
}

useHead({ meta: [{ name: 'robots', content: 'noindex' }] })

const { $auth } = useNuxtApp()

const secret = ref('')
const signingIn = ref(false)
const error = ref<string | null>(null)

const signIn = async () => {
  signingIn.value = true
  error.value = null

  try {
    const { token } = await $fetch<{ token: string }>('/api/test-login', {
      method: 'POST',
      body: { secret: secret.value }
    })
    await signInWithCustomToken($auth as unknown as Auth, token)
    secret.value = ''
    await navigateTo('/')
  } catch (caught) {
    const status = (caught as { statusCode?: number }).statusCode
    if (status === 401) {
      error.value = 'Wrong secret.'
    } else if (status === 404) {
      error.value = 'Test sign-in is switched off here.'
    } else {
      // eslint-disable-next-line no-console
      console.error('Error signing in as the test user:', caught)
      error.value = 'Could not sign in as the test user.'
    }
  } finally {
    signingIn.value = false
  }
}
</script>

<style scoped>
@reference "~/assets/css/main.css";

.page {
  @apply py-12;
}

.card {
  @apply max-w-md mx-auto;
}

.form {
  @apply flex flex-col gap-4;
}

.intro {
  @apply text-sm text-toned;
}
</style>
