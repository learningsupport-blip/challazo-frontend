import { useEffect, useRef, useState } from 'react'
import { authV2Api } from '../api/authV2'
import {
  AUTH_ERROR,
  authErrorCode,
  authErrorField,
  authErrorMessage,
  resendCooldownSeconds,
} from '../api/authErrors'
import { isEmail } from '../utils/validators'

/** Verification states of the email code. */
export const VERIFY = {
  IDLE: 'idle',
  SENDING: 'sending',
  AWAITING: 'awaiting_code',
  VERIFYING: 'verifying',
  VERIFIED: 'verified',
  ERROR: 'error',
}

const { IDLE, SENDING, AWAITING, VERIFYING, VERIFIED, ERROR } = VERIFY

const RESEND_WINDOW = 60

/** Start failed over another field, already reported under it. */
const OTHER_FIELD = Symbol('other field')

/**
 * Email code verification, shared by sign-up, password reset, the staff
 * first-login profile and the account verification popup.
 *
 * The code is checked against a session (email/send-otp, email/verify-otp).
 * Three ways the session gets there:
 *
 * - Sign-up opens it here with register/start, binding the email (and the
 *   role, for evaluators).
 * - Password reset and the verification popup open it before this hook is
 *   mounted. Pass that id as `sessionId` and the hook verifies against it
 *   without ever calling register/start.
 * - The staff first-login profile passes `startSession`. /auth-v2/profile/start
 *   binds the sign-in email and opens a new session every call, so a session
 *   is reused only while it still has the email on screen, and opening a new
 *   one drops the old session's check.
 *
 * @param {object}   options
 * @param {boolean}  [options.emailRequired=true]   False when email verification is switched off: the
 *   email is still collected and bound to the session, it just never needs a code.
 * @param {Function} [options.startSession]          ({ email }) => Promise<session_id>; opens a session for the email.
 * @param {string}   [options.sessionId]             Session opened by the caller; when set the hook never opens one.
 * @param {string}   [options.role]                  Role bound on the session (omitted for students).
 * @param {string}   options.email                   Raw email field value.
 * @param {Function} [options.onFieldError]          (field, message) => void for field-level failures.
 * @param {Function} [options.isEmailValid]          Overrides the accepted email shape.
 * @param {string}   [options.invalidEmailMessage]   Shown when `isEmailValid` rejects the value.
 * @param {object}   [options.api]                   Where the session and code calls go; the auth
 *   service (authV2Api) unless a test passes another.
 */
export function useRegistrationVerification({
  api: authClient = authV2Api,
  emailRequired = true,
  startSession,
  sessionId: externalSessionId = '',
  role,
  email: rawEmail,
  onFieldError,
  isEmailValid = isEmail,
  invalidEmailMessage = 'Enter a valid email',
}) {
  const [sessionId, setSessionId] = useState('')
  // Mirrors sessionId for the async send → confirm handoff. The confirm step
  // runs in a later tick than the send that bound the session, so reading
  // state there risks posting a stale (or empty) session_id.
  const sessionIdRef = useRef('')
  const [sessionEmail, setSessionEmail] = useState('')

  const [emailState, setEmailState] = useState(IDLE)
  const [emailError, setEmailError] = useState('')
  const [emailCode, setEmailCode] = useState('')
  const [emailCooldown, setEmailCooldown] = useState(0)

  // Held in a ref so callers need not memoise the callback.
  const fieldErrorRef = useRef(onFieldError)
  useEffect(() => {
    fieldErrorRef.current = onFieldError
  })

  const email = String(rawEmail || '').trim().toLowerCase()
  const emailReady = isEmailValid(email)
  // "Ready to submit": the email is verified, or its code is switched off.
  // Profile completion: the check only counts while the session still has the
  // email on screen. With the code off no Verify step ever opens a session, so
  // there is nothing to match yet; ensureFullSession opens one.
  const bothVerified =
    (!emailRequired || emailState === VERIFIED) &&
    (!startSession || !emailRequired || sessionEmail === email)

  useEffect(() => {
    if (emailCooldown <= 0) return undefined
    const id = setTimeout(() => setEmailCooldown((s) => s - 1), 1000)
    return () => clearTimeout(id)
  }, [emailCooldown])

  /** The id to post right now — the ref leads state during an async handoff. */
  const getSessionId = () => externalSessionId || sessionIdRef.current || sessionId

  const resetEmailVerification = () => {
    setEmailState(IDLE)
    setEmailCode('')
    setEmailError('')
  }

  /**
   * The session no longer agrees about the email (EMAIL_MISMATCH and the like).
   * Forgetting what we bound makes the next send re-bind before it sends,
   * rather than posting a code against a session that will reject it again.
   */
  const restartEmailVerification = () => {
    setSessionEmail('')
    setEmailCooldown(0)
    resetEmailVerification()
  }

  /**
   * Drop the session and its check, so the next Verify (or submit) opens a
   * new one. For a session that expired or no longer exists.
   */
  const forgetSession = () => {
    sessionIdRef.current = ''
    setSessionId('')
    setSessionEmail('')
    setEmailCooldown(0)
    resetEmailVerification()
  }

  /** Bind the email (and role) to the session, opening one if needed. */
  const bindSession = async (nextEmail) => {
    const payload = { email: nextEmail }
    if (role) payload.role = role
    const current = getSessionId()
    if (current) payload.session_id = current
    const { session_id: nextId } = await authClient.registerStart(payload)
    sessionIdRef.current = nextId
    setSessionId(nextId)
    setSessionEmail(nextEmail)
    return nextId
  }

  /**
   * Open a session for the email (profile completion). A new id is a new
   * session, so whatever was verified before is void.
   */
  const bindProfileSession = async () => {
    const nextId = await startSession({ email })
    if (!nextId) throw new Error('Could not start verification. Try again.')
    if (nextId !== sessionIdRef.current) resetEmailVerification()
    sessionIdRef.current = nextId
    setSessionId(nextId)
    setSessionEmail(email)
    return nextId
  }

  /** Does the open session still have the email on screen? */
  const sessionMatches = () => !!getSessionId() && sessionEmail === email

  const ensureEmailSession = async () => {
    if (!emailReady) {
      fieldErrorRef.current?.('email', invalidEmailMessage)
      throw new Error(`${invalidEmailMessage} to receive a verification code.`)
    }
    // The caller's session already carries the email; re-binding is neither
    // needed nor allowed.
    if (externalSessionId) return externalSessionId
    if (startSession) return sessionMatches() ? getSessionId() : bindProfileSession()
    if (sessionMatches()) return getSessionId()
    if (sessionId && sessionEmail && sessionEmail !== email) {
      setEmailState(IDLE)
      setEmailCode('')
    }
    return bindSession(email)
  }

  /**
   * The session to submit with; returns the live id. Opens one for the email
   * when no Verify step has (the email code switched off).
   */
  const ensureFullSession = async () => {
    if (externalSessionId) return externalSessionId
    if (startSession) {
      // Re-opening would start a new session and void the check.
      if (sessionMatches()) return getSessionId()
      // ...unless there is no check to void.
      if (!emailRequired) return bindProfileSession()
      throw new Error('Verify your email again.')
    }
    if (!emailReady) {
      fieldErrorRef.current?.('email', invalidEmailMessage)
      throw new Error(`${invalidEmailMessage} before creating your account.`)
    }
    if (sessionMatches()) return getSessionId()
    return bindSession(email)
  }

  /**
   * Open the email entry box for a code the backend has ALREADY sent.
   *
   * forgot-password/start emails one as it creates the session, so the reset
   * flow arrives here mid-verification. Calling send-otp to get to the same
   * place would burn a second of the five an address gets per hour, and
   * invalidate the code the user is already reading.
   */
  const adoptEmailCode = (cooldown = RESEND_WINDOW) => {
    setEmailError('')
    setEmailCode('')
    setEmailState(AWAITING)
    setEmailCooldown(cooldown)
  }

  const sendEmailOtp = async () => {
    setEmailError('')
    setEmailState(SENDING)
    try {
      const id = await ensureEmailSession().catch((err) => {
        // Opening the session failed over another field (the staff profile's
        // mobile, say): no code was sent, so the error goes under that field
        // only and the row goes back to Verify.
        const field = authErrorField(err)
        if (!field || field === 'email') throw err
        fieldErrorRef.current?.(field, authErrorMessage(err))
        return OTHER_FIELD
      })
      if (id === OTHER_FIELD) {
        setEmailState(IDLE)
        return
      }
      await authClient.sendEmailOtp({ session_id: id, email })
      setEmailState(AWAITING)
      setEmailCooldown(RESEND_WINDOW)
    } catch (err) {
      const code = authErrorCode(err)
      if (code === AUTH_ERROR.RESEND_COOLDOWN) {
        // A code is already in flight — keep the entry box open and count the
        // window down rather than pushing the row into an error state.
        setEmailCooldown(resendCooldownSeconds(err, RESEND_WINDOW))
        setEmailState(AWAITING)
        return
      }
      if (code === AUTH_ERROR.EMAIL_TAKEN) {
        fieldErrorRef.current?.('email', authErrorMessage(err))
        setEmailState(IDLE)
        return
      }
      if (code === AUTH_ERROR.EMAIL_MISMATCH) {
        restartEmailVerification()
        fieldErrorRef.current?.('email', authErrorMessage(err))
        return
      }
      setEmailState(ERROR)
      setEmailError(authErrorMessage(err, 'Could not send email code'))
    }
  }

  const confirmEmailOtp = async () => {
    setEmailError('')
    setEmailState(VERIFYING)
    try {
      await authClient.verifyEmailOtp({ session_id: getSessionId(), code: emailCode })
      setEmailState(VERIFIED)
    } catch (err) {
      const code = authErrorCode(err)
      if (code === AUTH_ERROR.EMAIL_MISMATCH) {
        restartEmailVerification()
        fieldErrorRef.current?.('email', authErrorMessage(err))
        return
      }
      if (code === AUTH_ERROR.TOO_MANY_ATTEMPTS) {
        // This code is spent; clear it and open the resend immediately.
        setEmailCode('')
        setEmailCooldown(0)
        setEmailState(ERROR)
        setEmailError(authErrorMessage(err))
        return
      }
      setEmailState(ERROR)
      setEmailError(authErrorMessage(err, 'Invalid code'))
    }
  }

  return {
    email,
    emailReady,
    bothVerified,
    getSessionId,

    emailState,
    emailError,
    emailCode,
    emailCooldown,
    setEmailCode,
    adoptEmailCode,
    sendEmailOtp,
    confirmEmailOtp,
    resetEmailVerification,
    restartEmailVerification,

    ensureFullSession,
    forgetSession,
  }
}
