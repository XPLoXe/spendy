import { afterEach, describe, expect, it, vi } from 'vitest'
import { adminAuth } from '../../../server/utils/firebaseAdmin'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the service account', () => {
  it('says when it is missing', () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '')

    expect(() => adminAuth()).toThrow('FIREBASE_SERVICE_ACCOUNT is not set.')
  })

  it('says when it is not JSON, without quoting it', () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '\'{"private_key":"hush"}\'')

    expect(() => adminAuth()).toThrow(/^FIREBASE_SERVICE_ACCOUNT is not valid JSON\. Paste the whole key file, without quotes around it\.$/)
  })
})
