import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import AuthShell from '../../components/layout/AuthShell'
import MobileField from '../../components/auth/MobileField'
import StudentProfileForm from '../../components/auth/StudentProfileForm'
import OtpRow from '../../components/auth/OtpRow'
import Alert from '../../components/ui/Alert'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import { LoadingBlock } from '../../components/ui/Spinner'
import { authApi } from '../../api/auth'
import { refreshAuthV2Session } from '../../api/client'
import { AUTH_ERROR, authErrorCode, authErrorField, authErrorMessage } from '../../api/authErrors'
import { useAuth } from '../../hooks/useAuth'
import { useRegistrationConfig } from '../../hooks/useRegistrationConfig'
import { useRegistrationVerification } from '../../hooks/useRegistrationVerification'
import { homePath } from '../../utils/access'
import { ROLES, VERIFICATION_GROUPS } from '../../utils/constants'
import { trackEvent } from '../../lib/logrocket'

/** Messages that read wrongly here: this person already has an account. */
const PROFILE_MESSAGES = {
  [AUTH_ERROR.NOT_VERIFIED]: 'Verify your email before saving your profile.',
  [AUTH_ERROR.EMAIL_MISMATCH]: 'This must be the email address you sign in with.',
  [AUTH_ERROR.IDENTIFIER_MISMATCH]: 'Verify your email again.',
  [AUTH_ERROR.SESSION_EXPIRED]: 'Your verification expired. Verify your email again.',
  [AUTH_ERROR.SESSION_NOT_FOUND]: 'Your verification expired. Verify your email again.',
}

/** Codes meaning the email check is gone: verify it again on a new session. */
const VERIFY_AGAIN_CODES = [
  AUTH_ERROR.SESSION_EXPIRED,
  AUTH_ERROR.SESSION_NOT_FOUND,
  AUTH_ERROR.NOT_VERIFIED,
  AUTH_ERROR.IDENTIFIER_MISMATCH,
]

const profileMessage = (err, fallback) =>
  PROFILE_MESSAGES[authErrorCode(err)] || authErrorMessage(err, fallback)

/**
 * First-login setup at /complete-profile for accounts Super Admin created
 * (`profile_completed: false`). Its own route outside Layout — no sidebar, no
 * role screens — because the API answers everything else with
 * PROFILE_INCOMPLETE; Layout sends any other page here until it is done.
 *
 * Email code only: /auth/profile/start opens a session for the sign-in email,
 * then the email OTP, then /auth/profile/complete with the mobile number (a
 * plain field, not verified) and the employee ID.
 *
 * Whether the email code is asked comes from the Application Access group of
 * the registration config; Super Admin is never asked to verify. With it off,
 * the session is opened at save and the email is stored as not verified.
 */
export default function ProfileCompletionPage() {
  const { user } = useAuth()
  // Students from the short (V2) sign-up have their own first-login form.
  if (user?.role === ROLES.STUDENT) return <StudentProfileForm />
  return <StaffProfileCompletion user={user} />
}

/**
 * The staff flow. Staff from either system use the backend's /auth/profile/*
 * (never /auth-v2/profile/*): it updates the auth service itself.
 */
function StaffProfileCompletion({ user }) {
  const config = useRegistrationConfig(VERIFICATION_GROUPS.APPLICATION_ACCESS)
  if (!config.ready) {
    return (
      <AuthShell wide>
        <LoadingBlock label="Loading…" />
      </AuthShell>
    )
  }
  const superAdmin = user?.role === ROLES.SUPER_ADMIN
  return <ProfileCompletionForm emailRequired={!superAdmin && config.emailRequired} />
}

function ProfileCompletionForm({ emailRequired }) {
  const navigate = useNavigate()
  const { user, refresh, logout } = useAuth()

  const [form, setForm] = useState({ country_code: '+91', mobile_national: '', employee_id: '' })
  const [errors, setErrors] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [saving, setSaving] = useState(false)

  const verification = useRegistrationVerification({
    emailRequired,
    startSession: async ({ email }) => {
      const data = await authApi.profileStart({ email })
      return data?.session_id
    },
    // Always the sign-in address: the backend refuses any other (EMAIL_MISMATCH).
    email: user?.email || '',
    onFieldError: (field, message) => setErrors((prev) => ({ ...prev, [field]: message })),
  })

  // Indian numbers only, exactly 10 digits, as the auth service stores them.
  // The backend takes them in E.164 (+91…).
  const mobileDigits = form.mobile_national.replace(/\s/g, '')
  const phoneReady = /^\d{10}$/.test(mobileDigits)
  const phoneE164 = `+91${mobileDigits}`
  const employeeId = form.employee_id.trim()
  const canSubmit = phoneReady && verification.bothVerified && !!employeeId && !saving

  const update = (key) => (event) => {
    const value = key === 'employee_id' ? event.target.value.toUpperCase() : event.target.value
    setForm((current) => ({ ...current, [key]: value }))
    setErrors((prev) => ({ ...prev, [key]: undefined }))
    setSubmitError('')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (!employeeId) {
      setErrors((prev) => ({ ...prev, employee_id: 'Employee ID is required' }))
      return
    }
    if (!phoneReady) {
      setErrors((prev) => ({ ...prev, mobile_national: 'Enter a 10-digit mobile number' }))
      return
    }
    if (!verification.bothVerified) {
      setSubmitError('Verify your email before saving your profile.')
      return
    }

    setSaving(true)
    setSubmitError('')
    try {
      const sessionId = await verification.ensureFullSession()
      await authApi.profileComplete({
        session_id: sessionId,
        email: verification.email,
        mobile_number: phoneE164,
        employee_id: employeeId,
      })
      // The token still says profile_completed: false (the auth service
      // refuses most calls until it changes), so get a new one before reading
      // the user again.
      await refreshAuthV2Session()
      // profile_completed is now true and permissions are filled in, so
      // homePath() gives the real first screen (/admin, /super-admin, …).
      const me = await refresh()
      trackEvent('Profile Completed', { role: me?.role || '' })
      navigate(homePath(me), { replace: true })
    } catch (err) {
      if (VERIFY_AGAIN_CODES.includes(authErrorCode(err))) verification.restartEmailVerification()
      const field = authErrorField(err)
      if (field) setErrors((prev) => ({ ...prev, [field]: profileMessage(err) }))
      else setSubmitError(profileMessage(err, 'Could not save your profile. Try again.'))
      setSaving(false)
    }
  }

  const disabledReason = !phoneReady
    ? 'Enter your 10-digit mobile number to continue.'
    : !verification.bothVerified
      ? 'Verify your email to continue.'
      : !employeeId
        ? 'Enter your employee ID to continue.'
        : ''

  const emailField = (
    <Input
      label="Email"
      type="email"
      required
      value={user?.email || ''}
      readOnly
      disabled
      error={errors.email}
      hint="The address you sign in with. It cannot be changed here."
    />
  )

  return (
    <AuthShell wide>
      <div className="stack-md register-page">
        <div>
          <h1>Complete your profile</h1>
          <p className="text-muted">
            Before you can use Challazo,{' '}
            {emailRequired
              ? 'verify your email and add your mobile number and employee ID.'
              : 'add your mobile number and employee ID.'}{' '}
            You only need to do this once.
          </p>
        </div>

        <form className="stack-md" onSubmit={handleSubmit} noValidate>
          {submitError && <Alert variant="danger">{submitError}</Alert>}

          {/* The mobile is a plain field: no code is sent to it. */}
          <MobileField
            countryCode={form.country_code}
            mobileNational={form.mobile_national}
            onChange={update}
            error={errors.mobile_national}
            countryFixed
          />

          {emailRequired ? (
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
              extra={emailField}
            />
          ) : (
            emailField
          )}

          <Input
            label="Employee ID"
            required
            value={form.employee_id}
            onChange={update('employee_id')}
            error={errors.employee_id}
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
          />

          <Button type="submit" variant="accent" block loading={saving} disabled={!canSubmit}>
            Save and continue
          </Button>
          {disabledReason && <p className="text-center text-sm text-muted">{disabledReason}</p>}
        </form>

        <p className="text-center text-sm text-muted">
          Signed in as {user?.email}.{' '}
          <button type="button" className="link-btn" onClick={logout}>
            Sign out
          </button>
        </p>
      </div>
    </AuthShell>
  )
}
