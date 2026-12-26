import { cert, getApps, initializeApp, type App } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'

// Server-side Firebase. The Admin SDK ignores Firestore security rules, so
// every caller must scope reads and writes to the signed-in user itself.
const adminApp = (): App => {
  const existing = getApps()[0]
  if (existing) {
    return existing
  }

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT
  if (!raw) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT is not set. See env.example.')
  }

  let serviceAccount
  try {
    serviceAccount = JSON.parse(raw)
  } catch {
    // Not the parser's own message, which quotes part of the key.
    throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON. Paste the whole key file, without quotes around it.')
  }

  return initializeApp({ credential: cert(serviceAccount) })
}

export const adminDb = () => getFirestore(adminApp())

export const adminAuth = () => getAuth(adminApp())
