// "Login as tester": signs in one shared test user without a Google account,
// for testing on staging and localhost. The home page uses this to decide
// whether to show the button, and the server route enforces it.

// An ordinary user, who sees nobody else's data.
export const TEST_USER_UID = 'staging-test-user'

// TEST_LOGIN_SECRET switches it on, and is set only for Vercel's `staging`
// branch and in a local .env. Even with it set, nothing but a Vercel Preview
// deployment or the local dev server qualifies, so production never does.
export const isTestLoginEnabled = (env: Record<string, string | undefined>, isDev: boolean) =>
  !!env.TEST_LOGIN_SECRET?.trim() &&
  (env.VERCEL_ENV === 'preview' || (isDev && !env.VERCEL_ENV))
