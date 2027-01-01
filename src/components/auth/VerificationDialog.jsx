import { useEffect, useRef, useState } from 'react'
import { authV2Api } from '../../api/authV2'
import { AUTH_ERROR, authErrorCode, authErrorMessage } from '../../api/authErrors'
import { useAuth } from '../../hooks/useAuth'
import { useRegistrationVerification } from '../../hooks/useRegistrationVerification'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Input from '../ui/Input'
import { LoadingBlock } from '../ui/Spinner'
import OtpRow from './OtpRow'

/** Codes meaning there is nothing left to verify: re-read the account and close. */
const NOTHING_TO_DO = [AUTH_ERROR.ALREADY_VERIFIED, AUTH_ERROR.VERIFICATION_NOT_REQUIRED]

/** The email code step for one verification session (the account's own email). */
function VerificationSteps({ session, onSignOut }) {
  const { setUser, refresh } = useAuth()
  const [completing, setCompleting] = useState(false)
  const [completeError, setCompleteError] = useState('')
  const [fieldError, setFieldError] = useState('')
  const triedRef = useRef(false)

  const verification = useRegistrationVerification({
    // The code is sent and checked by the auth service, like the session.
    api: authV2Api,
    // The session already carries the email: verify against it, never
    // re-bind. It is not editable here.
    sessionId: session.session_id,
    email: session.email || '',
    emailRequired: true,
    onFieldError: (_field, message) => setFieldError(message),
  })

  const complete = async () => {
    setCompleting(true)
    setCompleteError('')
    const account = await authV2Api.verificationComplete(session.session_id).catch((err) => {
      const code = authErrorCode(err)
      if (NOTHING_TO_DO.includes(code)) {
        refresh()
        return null
      }
      setCompleteError(
        code === AUTH_ERROR.NOT_VERIFIED
          ? 'Finish the verification above first.'
          : authErrorMessage(err, 'Could not finish verification. Try again.'),
      )
      return null
    })
    setCompleting(false)
    if (!account) return
    // The answer is the auth service's user. Take only the verification
    // fields, so the rest of the signed-in user (a staff user's permissions,
    // read from the backend) is kept. The gate closes once
    // verification_due.email is false.
    setUser((current) =>
      current
        ? {
            ...current,
            verification_due: account.verification_due,
            email_verified: account.email_verified,
          }
        : current,
    )
  }

  // Finish on its own as soon as the email is verified (once).
  const ready = verification.bothVerified
  useEffect(() => {
    if (!ready || triedRef.current) return undefined
    triedRef.current = true
    const timer = setTimeout(complete, 0)
    return () => clearTimeout(timer)
    // complete reads the latest session through closure; only `ready` matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  return (
    <div className="stack-md">
      {fieldError && <Alert variant="danger">{fieldError}</Alert>}
      {completeError && <Alert variant="danger">{completeError}</Alert>}

      <OtpRow
        label="Email"
        state={verification.emailState}
        code={verification.emailCode}
        error={verification.emailError}
        cooldown={verification.emailCooldown}
        canStart={verification.emailReady}
        onCodeChange={verification.setEmailCode}
        sentTo={verification.email}
        onVerify={verification.sendEmailOtp}
        onConfirm={verification.confirmEmailOtp}
        onResend={verification.sendEmailOtp}
        extra={<Input label="Email" type="email" value={session.email || ''} readOnly disabled />}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
        <button type="button" className="link-btn text-sm" onClick={onSignOut}>
          Sign out
        </button>
        <Button
          variant="accent"
          loading={completing}
          disabled={!ready || completing}
          onClick={complete}
        >
          {ready ? 'Continue' : 'Verify to continue'}
        </Button>
      </div>
    </div>
  )
}

/**
 * The blocking verification popup, all on the auth service. Opens a session
 * for the account's own email (POST /auth-v2/verification/start), asks for the
 * email code (/auth-v2/email/send-otp and verify-otp), and finishes with
 * /auth-v2/verification/complete. It cannot be dismissed — only signing out
 * leaves it.
 */
export default function VerificationDialog() {
  const { refresh, logout } = useAuth()
  const [session, setSession] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  // Keep the page behind still while the popup is up.
  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  useEffect(() => {
    let active = true
    authV2Api
      .verificationStart()
      .then((payload) => {
        if (active) setSession(payload)
      })
      .catch((err) => {
        if (!active) return
        if (NOTHING_TO_DO.includes(authErrorCode(err))) {
          refresh()
          return
        }
        setError(authErrorMessage(err, 'Could not start verification.'))
      })
    return () => {
      active = false
    }
  }, [attempt, refresh])

  return (
    <div
      className="drop fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verification-title"
    >
      <div className="w-full max-w-lg rounded-drop border border-hairline bg-surface shadow-2xl">
        <div className="border-b border-hairline px-6 py-5">
          <h2 id="verification-title" className="text-[18px] font-semibold text-ink">
            Verify your account
          </h2>
          <p className="mt-1 text-[13.5px] text-muted">
            Confirm the email on your account to keep using Challazo. This takes a minute.
          </p>
        </div>
        <div className="px-6 py-5">
          {error ? (
            <div className="stack-md">
              <Alert variant="danger">{error}</Alert>
              <div className="flex items-center justify-between gap-3">
                <button type="button" className="link-btn text-sm" onClick={logout}>
                  Sign out
                </button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setError('')
                    setAttempt((value) => value + 1)
                  }}
                >
                  Try again
                </Button>
              </div>
            </div>
          ) : !session ? (
            <LoadingBlock label="Preparing verification…" />
          ) : (
            <VerificationSteps session={session} onSignOut={logout} />
          )}
        </div>
      </div>
    </div>
  )
}
