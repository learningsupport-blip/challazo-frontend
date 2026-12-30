import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Input from '../ui/Input'
import Button from '../ui/Button'
import Alert from '../ui/Alert'
import { LoadingBlock } from '../ui/Spinner'
import Icon from '../ui/Icon'
import { MONO } from '../drop/theme'
import MobileField from './MobileField'
import OtpRow from './OtpRow'
import PasswordFields from './PasswordFields'
import { authV2Api } from '../../api/authV2'
import {
  AUTH_ERROR,
  authErrorCode,
  authErrorField,
  authErrorMessage,
  passwordFieldErrors,
} from '../../api/authErrors'
import { useRegistrationConfig } from '../../hooks/useRegistrationConfig'
import { VERIFY, useRegistrationVerification } from '../../hooks/useRegistrationVerification'
import { ROLES, VERIFICATION_GROUPS } from '../../utils/constants'
import { isEmployeeId, isNxtwaveEmail, validateEvaluatorForm } from '../../utils/validators'
import { trackEvent } from '../../lib/logrocket'

/** An employee ID is exactly this long, so the field stops accepting more. */
const EMPLOYEE_ID_LENGTH = 9

/** Shown as the placeholder and the worked example under the field. */
const EMPLOYEE_ID_SAMPLE = 'NW0003800'

const INITIAL = {
  first_name: '',
  last_name: '',
  employee_id: '',
  email: '',
  country_code: '+91',
  mobile_national: '',
  password: '',
  confirm_password: '',
}

const PENDING_MESSAGE = 'Evaluator registration submitted.'

/** Sign-up says these differently: only the email is verified here. */
const SIGNUP_MESSAGES = {
  [AUTH_ERROR.NOT_VERIFIED]: 'Verify your email before creating your account.',
  [AUTH_ERROR.IDENTIFIER_MISMATCH]: 'This is not the email you verified. Verify it again.',
  [AUTH_ERROR.SESSION_EXPIRED]: 'Your email verification expired. Verify your email again.',
  [AUTH_ERROR.SESSION_NOT_FOUND]: 'Your email verification expired. Verify your email again.',
}

/** Codes meaning the verified session is gone: verify the email again on a new one. */
const DEAD_SESSION_CODES = [AUTH_ERROR.SESSION_EXPIRED, AUTH_ERROR.SESSION_NOT_FOUND]

const signupMessage = (err, fallback) =>
  SIGNUP_MESSAGES[authErrorCode(err)] || authErrorMessage(err, fallback)

/**
 * Waits for the auth service's registration config (the one its sign-up
 * enforces), then renders the form: with the evaluator email code off, the
 * email keeps its field but loses its Verify step.
 */
export default function EvaluatorRegisterForm({ onSuccess }) {
  const { ready, emailRequired } = useRegistrationConfig(VERIFICATION_GROUPS.EVALUATOR, {
    authService: true,
  })
  if (!ready) return <LoadingBlock label="Loading registration…" />
  return <EvaluatorRegisterFormBody onSuccess={onSuccess} emailRequired={emailRequired} />
}

/**
 * Evaluator self-registration on the auth service — the student flow with an
 * employee ID, a corporate email domain, and an approval gate instead of a
 * redirect to a dashboard. The email code only; the mobile number (Indian,
 * 10 digits) is collected, not verified.
 */
function EvaluatorRegisterFormBody({ onSuccess, emailRequired }) {
  const navigate = useNavigate()
  const [form, setForm] = useState(INITIAL)
  const [errors, setErrors] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)

  const verification = useRegistrationVerification({
    api: authV2Api,
    emailRequired,
    phoneRequired: false,
    role: ROLES.EVALUATOR,
    email: form.email,
    countryCode: form.country_code,
    mobileNational: form.mobile_national,
    onFieldError: (field, message) => setErrors((prev) => ({ ...prev, [field]: message })),
    isEmailValid: isNxtwaveEmail,
    invalidEmailMessage: 'Use your @nxtwave.co.in email address',
  })

  const fieldErrors = validateEvaluatorForm(form)
  const canSubmit = verification.bothVerified && Object.keys(fieldErrors).length === 0

  const employeeId = form.employee_id.trim()
  const employeeIdValid = isEmployeeId(employeeId)

  /**
   * Employee IDs are written in upper case, and the backend matches them
   * exactly when checking one is not already registered — so fold the case
   * here rather than letting "nw0003800" through as a second evaluator.
   */
  const updateEmployeeId = (event) => {
    const value = event.target.value.toUpperCase()
    setForm((current) => ({ ...current, employee_id: value }))
    setErrors((prev) => ({ ...prev, employee_id: undefined }))
    setSubmitError('')
  }

  const update = (key) => (event) => {
    const value = event.target.value
    setForm((current) => ({ ...current, [key]: value }))
    setErrors((prev) => ({ ...prev, [key]: undefined }))
    setSubmitError('')
    // A new email needs a new code; the hook re-binds it on the next send.
    if (key === 'email' && verification.emailState === VERIFY.VERIFIED) {
      verification.resetEmailVerification()
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const validation = validateEvaluatorForm(form)
    setErrors(validation)
    if (!canSubmit || Object.keys(validation).length) return
    setLoading(true)
    setSubmitError('')
    try {
      // With the email verified, the session holds it: post its id as it is.
      // With the email code off no Verify step opened one, so open it now.
      const sessionId = emailRequired
        ? verification.getSessionId()
        : await verification.ensureFullSession()
      const data = await authV2Api.registerEvaluatorComplete({
        session_id: sessionId,
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        employee_id: form.employee_id.trim(),
        email: verification.email,
        // The auth service takes the 10 digits only, without +91.
        mobile_number: form.mobile_national.replace(/\s/g, ''),
        password: form.password,
        confirm_password: form.confirm_password,
      })
      // No tokens: a pending evaluator signs in once an admin approves them.
      setResult(data || {})
      trackEvent('Evaluator Registered')
      onSuccess?.(data)
    } catch (err) {
      const code = authErrorCode(err)
      if (DEAD_SESSION_CODES.includes(code)) {
        verification.forgetSession()
        if (!emailRequired) {
          // Nothing to verify: the next press opens a new session by itself.
          setSubmitError('Your session expired. Select Complete registration again.')
          return
        }
      } else if (
        code === AUTH_ERROR.EMAIL_MISMATCH ||
        code === AUTH_ERROR.IDENTIFIER_MISMATCH ||
        code === AUTH_ERROR.NOT_VERIFIED
      ) {
        // The server disagrees that this email is verified: verify it again.
        verification.restartEmailVerification()
      }
      // A password the auth service refused: its reason under that field.
      const passwordErrors = passwordFieldErrors(err)
      if (passwordErrors) {
        setErrors((prev) => ({ ...prev, ...passwordErrors }))
        return
      }
      // EVALUATOR_NOT_SAVED keeps the form as it is, so Complete registration
      // can simply be pressed again.
      const field =
        code === AUTH_ERROR.NOT_VERIFIED || code === AUTH_ERROR.IDENTIFIER_MISMATCH
          ? 'email'
          : authErrorField(err)
      if (field) setErrors((prev) => ({ ...prev, [field]: signupMessage(err) }))
      else setSubmitError(signupMessage(err, 'Registration failed. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  if (result) {
    return (
      <div className="stack-md">
        <Alert variant="success" title={result.message || PENDING_MESSAGE}>
          Your account is pending admin approval. Evaluator pages stay locked until an
          administrator approves you.
        </Alert>
        <Button variant="accent" block onClick={() => navigate('/login')}>
          Go to sign in
        </Button>
      </div>
    )
  }

  const disabledReason = !canSubmit
    ? !verification.bothVerified
      ? 'Verify your email to create your account.'
      : form.mobile_national && fieldErrors.mobile_national
        ? 'Enter your 10-digit mobile number.'
        : 'Fill every required field and match the password rules.'
    : ''

  const emailField = (
    <Input
      label="Nxtwave email"
      type="email"
      required
      autoComplete="email"
      placeholder="you@nxtwave.co.in"
      value={form.email}
      onChange={update('email')}
      error={errors.email}
      disabled={verification.emailState === VERIFY.VERIFIED}
      readOnly={verification.emailState === VERIFY.VERIFIED}
    />
  )

  return (
    <form className="stack-md" onSubmit={handleSubmit} noValidate>
      {submitError && <Alert variant="danger">{submitError}</Alert>}

      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="First name"
          required
          autoComplete="given-name"
          value={form.first_name}
          onChange={update('first_name')}
          error={errors.first_name}
        />
        <Input
          label="Last name"
          required
          autoComplete="family-name"
          value={form.last_name}
          onChange={update('last_name')}
          error={errors.last_name}
        />
      </div>

      <div>
        <Input
          id="employee-id"
          label="Employee ID"
          required
          value={form.employee_id}
          onChange={updateEmployeeId}
          error={errors.employee_id}
          maxLength={EMPLOYEE_ID_LENGTH}
          autoComplete="off"
          spellCheck={false}
          placeholder={EMPLOYEE_ID_SAMPLE}
          aria-invalid={employeeId ? !employeeIdValid : undefined}
          aria-describedby="employee-id-status employee-id-format"
        />
        {/* Always mounted so a screen reader announces the change rather than
            the region appearing already filled in. */}
        <p
          id="employee-id-status"
          aria-live="polite"
          className={
            employeeId
              ? `mt-1.5 flex items-center gap-1.5 text-[13px] font-medium ${
                  employeeIdValid ? 'text-passed' : 'text-missing'
                }`
              : 'sr-only'
          }
        >
          {employeeId ? (
            <>
              <Icon name={employeeIdValid ? 'checkCircle' : 'xCircle'} size={15} />
              {employeeIdValid ? 'Verified' : 'Not verified'}
            </>
          ) : (
            ''
          )}
        </p>
        <p id="employee-id-format" className="mt-1 text-[12.5px] text-muted">
          It looks like this: <span className={MONO}>{EMPLOYEE_ID_SAMPLE}</span>
        </p>
      </div>

      {/* With the email code on, it must be green before submit; off, the
          email is collected, never verified. */}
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

      {/* A plain field: no code is sent to it. Indian numbers only. */}
      <MobileField
        countryCode={form.country_code}
        mobileNational={form.mobile_national}
        onChange={update}
        error={errors.mobile_national}
        countryFixed
      />

      <PasswordFields
        password={form.password}
        confirmPassword={form.confirm_password}
        onPasswordChange={update('password')}
        onConfirmPasswordChange={update('confirm_password')}
        errors={errors}
      />

      <Button type="submit" variant="accent" block loading={loading} disabled={!canSubmit}>
        Complete registration
      </Button>
      {disabledReason && <p className="text-center text-sm text-muted">{disabledReason}</p>}
    </form>
  )
}
