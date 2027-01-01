import { lazy, Suspense } from 'react'
import { useAuth } from '../../hooks/useAuth'

// Only downloaded when someone is due.
const VerificationDialog = lazy(() => import('./VerificationDialog'))

/**
 * Blocks the app with the verification popup while the signed-in account has
 * `verification_due.email` set — students, evaluators and Application Access
 * (admin and custom) accounts whom a Super Admin sent verification to,
 * including an evaluator still pending approval. The auth service sets it
 * only while email verification is on for that person's group, and never for
 * Super Admin; AuthContext takes it from /auth-v2/me for every role. That runs
 * on every load, so a refresh brings it back until verification is finished.
 */
export default function VerificationGate() {
  const { user } = useAuth()
  if (!user || !user.verification_due?.email) return null
  return (
    <Suspense fallback={null}>
      <VerificationDialog key={user.id || user.email} />
    </Suspense>
  )
}
