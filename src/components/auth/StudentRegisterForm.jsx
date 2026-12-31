import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Input, { Select } from '../ui/Input'
import Button from '../ui/Button'
import Alert from '../ui/Alert'
import { LoadingBlock } from '../ui/Spinner'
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
import { setCsrfToken } from '../../api/client'
import { productsApi } from '../../api/products'
import { useAsync } from '../../hooks/useAsync'
import { useAuth } from '../../hooks/useAuth'
import { useRegistrationConfig } from '../../hooks/useRegistrationConfig'
import { VERIFY, useRegistrationVerification } from '../../hooks/useRegistrationVerification'
import { queryKeys } from '../../lib/queryKeys'
import { homePath } from '../../utils/access'
import { VERIFICATION_GROUPS } from '../../utils/constants'
import { validateStudentSignupForm } from '../../utils/validators'
import { trackEvent } from '../../lib/logrocket'

const INITIAL = {
  email: '',
  first_name: '',
  last_name: '',
  // 'yes' | 'no' | '' (not answered yet)
  is_nxtwave_student: '',
  product_id: '',
  password: '',
  confirm_password: '',
}

const PRODUCT_CODES = [
  AUTH_ERROR.PRODUCT_ID_REQUIRED,
  AUTH_ERROR.PRODUCT_INACTIVE,
  AUTH_ERROR.PRODUCT_NOT_SELECTABLE,
  AUTH_ERROR.PRODUCT_NOT_FOUND,
]

/** Sign-up says some codes differently: there is only an email to verify here. */
const SIGNUP_MESSAGES = {
  [AUTH_ERROR.NOT_VERIFIED]: 'Verify your email before creating your account.',
  [AUTH_ERROR.EMAIL_MISMATCH]: 'This is not the email you verified. Verify it again.',
  [AUTH_ERROR.SESSION_EXPIRED]: 'Your email verification expired. Send a new OTP.',
  [AUTH_ERROR.SESSION_NOT_FOUND]: 'Your email verification expired. Send a new OTP.',
}

/** Field for a failure on this form, or '' for the form-level alert. */
function signupErrorField(err) {
  const code = authErrorCode(err)
  if (code === AUTH_ERROR.NOT_VERIFIED) return 'email'
  return authErrorField(err)
}

const signupErrorMessage = (err, fallback) =>
  SIGNUP_MESSAGES[authErrorCode(err)] || authErrorMessage(err, fallback)

/** Codes meaning the sign-up session is gone: a new one is needed. */
const DEAD_SESSION_CODES = [AUTH_ERROR.SESSION_EXPIRED, AUTH_ERROR.SESSION_NOT_FOUND]

/**
 * Waits for the auth service's registration config (the one its sign-up
 * enforces), then renders the form: with the student email switch off, the
 * email keeps its field but loses its Verify step.
 */
export default function StudentRegisterForm() {
  const { ready, emailRequired } = useRegistrationConfig(VERIFICATION_GROUPS.STUDENT, {
    authService: true,
  })
  if (!ready) return <LoadingBlock label="Loading registration…" />
  return <StudentRegisterFormBody emailRequired={emailRequired} />
}

/**
 * Short (V2) student sign-up: name, email (OTP-verified while the student
 * email switch is on), the NxtWave question, the product when the answer is
 * Yes, and a password. The mobile number, campus, batch and NIAT ID are asked
 * on first login at /complete-profile, which the Layout redirect sends the new
 * account to (`profile_completed: false`).
 *
 * Every call goes to the auth service, through /auth-v2.
 */
function StudentRegisterFormBody({ emailRequired }) {
  const navigate = useNavigate()
  const { continueAuthV2Session } = useAuth()
  const [form, setForm] = useState(INITIAL)
  const [errors, setErrors] = useState({})
  // Fields the user has visited and left. A field's own rule (empty, bad
  // email, weak password) is only shown once it is in here.
  const [touched, setTouched] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [loading, setLoading] = useState(false)

  const isYes = form.is_nxtwave_student === 'yes'

  // Public list (active products, never General). Only needed after "Yes".
  const {
    data: productData,
    loading: productsLoading,
    error: productsError,
    reload: reloadProducts,
  } = useAsync((options) => productsApi.list(options), {
    key: queryKeys.products,
    staleTime: 60_000,
  })
  const products = Array.isArray(productData) ? productData : []
  const noProducts = !productsLoading && !productsError && products.length === 0

  // Email only: no mobile is asked at sign-up.
  const verification = useRegistrationVerification({
    api: authV2Api,
    emailRequired,
    email: form.email,
    onFieldError: (field, message) => setErrors((prev) => ({ ...prev, [field]: message })),
  })

  const emailVerified = verification.emailState === VERIFY.VERIFIED
  const fieldErrors = validateStudentSignupForm(form)
  // With the switch off there is no code to wait for.
  const canSubmit = verification.bothVerified && Object.keys(fieldErrors).length === 0

  const touch = (key) => () => setTouched((prev) => (prev[key] ? prev : { ...prev, [key]: true }))

  /**
   * What to show under one field: an error the server or the Verify step
   * reported, else the field's own rule once the user has left the field.
   */
  const shownError = (key) => errors[key] || (touched[key] ? fieldErrors[key] : undefined)

  const update = (key) => (event) => {
    const value = event.target.value
    setForm((current) => ({ ...current, [key]: value }))
    setErrors((prev) => ({ ...prev, [key]: undefined }))
    setSubmitError('')
    // A code sent to the old address must not verify the new one: back to
    // Verify. The hook re-binds the session on the next send.
    if (key === 'email' && verification.emailState !== VERIFY.IDLE) {
      verification.resetEmailVerification()
    }
  }

  const updateNxtwave = (event) => {
    const value = event.target.value
    // "No" puts the student on the General product (backend): drop any pick.
    setForm((current) => ({
      ...current,
      is_nxtwave_student: value,
      product_id: value === 'yes' ? current.product_id : '',
    }))
    setErrors((prev) => ({ ...prev, is_nxtwave_student: undefined, product_id: undefined }))
    setSubmitError('')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const validation = validateStudentSignupForm(form)
    setErrors(validation)
    if (emailRequired && !emailVerified) {
      setErrors((prev) => ({ ...prev, email: 'Verify your email first' }))
      return
    }
    if (Object.keys(validation).length) return
    setLoading(true)
    setSubmitError('')
    try {
      // The backend always needs a sign-up session. With the switch on it is
      // the one the email OTP was verified on; off, no Verify step opened one,
      // so it is opened here with the email.
      const sessionId = emailRequired
        ? verification.getSessionId()
        : await verification.ensureFullSession()
      const data = await authV2Api.registerComplete({
        session_id: sessionId,
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        email: verification.email,
        password: form.password,
        confirm_password: form.confirm_password,
        // Sending this field is what selects the V2 body on the backend.
        is_nxtwave_student: isYes,
        ...(isYes ? { product_id: form.product_id } : {}),
      })
      if (data?.csrf_token) setCsrfToken(data.csrf_token)
      // The response already signed the student in (access token kept by
      // authV2Api): continue as after a login, straight to the next screen,
      // which is Complete profile while profile_completed is false.
      const me = await continueAuthV2Session(data)
      trackEvent('Student Registered', { signupVersion: 2, nxtwaveStudent: isYes })
      // No user only when the new session itself was refused: sign in then.
      navigate(me ? homePath(me) : '/login', { replace: true })
    } catch (err) {
      const code = authErrorCode(err)
      // The product went away (deleted or turned off): pick again from a fresh list.
      if (PRODUCT_CODES.includes(code) && code !== AUTH_ERROR.PRODUCT_ID_REQUIRED) {
        setForm((current) => ({ ...current, product_id: '' }))
        reloadProducts({ force: true })
      }
      if (!emailRequired) {
        // Nothing to verify: the next press opens a new session by itself.
        if (DEAD_SESSION_CODES.includes(code)) {
          verification.forgetSession()
          setSubmitError('Your session expired. Select Create account again.')
          return
        }
        // The auth service still wants the code: the switch was turned on
        // after this page loaded (or the service is not updated yet).
        if (code === AUTH_ERROR.NOT_VERIFIED) {
          setSubmitError('Email verification is needed now. Reload the page and verify your email.')
          return
        }
      } else if (
        // The verified session is gone, or verified another address: verify again.
        code === AUTH_ERROR.NOT_VERIFIED ||
        code === AUTH_ERROR.EMAIL_MISMATCH ||
        DEAD_SESSION_CODES.includes(code)
      ) {
        verification.restartEmailVerification()
      }
      // A password the auth service refused: its reason under that field.
      const passwordErrors = passwordFieldErrors(err)
      if (passwordErrors) {
        setErrors((prev) => ({ ...prev, ...passwordErrors }))
        return
      }
      const field = signupErrorField(err)
      if (field) setErrors((prev) => ({ ...prev, [field]: signupErrorMessage(err) }))
      else setSubmitError(signupErrorMessage(err, 'Registration failed. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  const emailField = (
    <Input
      label="Email"
      type="email"
      required
      autoComplete="email"
      value={form.email}
      onChange={update('email')}
      onBlur={touch('email')}
      error={shownError('email')}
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
          maxLength={50}
          value={form.first_name}
          onChange={update('first_name')}
          onBlur={touch('first_name')}
          error={shownError('first_name')}
        />
        <Input
          label="Last name"
          required
          autoComplete="family-name"
          maxLength={50}
          value={form.last_name}
          onChange={update('last_name')}
          onBlur={touch('last_name')}
          error={shownError('last_name')}
        />
      </div>

      {/* With the switch on, the email must be verified before sign-up; off,
          it is collected and saved as not verified. */}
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
          confirmLabel="Confirm"
          extra={emailField}
        />
      ) : (
        emailField
      )}

      <fieldset
        className="field"
        aria-describedby={shownError('is_nxtwave_student') ? 'nxtwave-error' : undefined}
      >
        <legend className="label">
          Are you associated with a NxtWave product?
          <span className="req">*</span>
        </legend>
        <div className="flex flex-wrap gap-3">
          {[
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'No' },
          ].map((option) => (
            <label
              key={option.value}
              className={`flex min-h-11 min-w-[6.5rem] cursor-pointer items-center gap-2.5 rounded-drop border px-4 py-2 text-[14px] ${
                form.is_nxtwave_student === option.value
                  ? 'border-volt-edge bg-volt-tint font-semibold'
                  : 'border-hairline'
              }`}
            >
              <input
                type="radio"
                name="is_nxtwave_student"
                value={option.value}
                checked={form.is_nxtwave_student === option.value}
                onChange={updateNxtwave}
                onBlur={touch('is_nxtwave_student')}
                className="size-4 accent-volt"
              />
              {option.label}
            </label>
          ))}
        </div>
        {shownError('is_nxtwave_student') && (
          <span id="nxtwave-error" className="field__error">
            {shownError('is_nxtwave_student')}
          </span>
        )}
      </fieldset>

      {isYes && (
        <>
          <Select
            label="Select your product"
            required
            value={form.product_id}
            onChange={update('product_id')}
            onBlur={touch('product_id')}
            error={shownError('product_id')}
            disabled={productsLoading || noProducts}
            hint={noProducts ? 'No products are open for sign-up yet.' : undefined}
          >
            <option value="" disabled>
              {productsLoading ? 'Loading products…' : 'Select your product'}
            </option>
            {products.map((product) => (
              <option key={product.id} value={product.id}>
                {product.name}
              </option>
            ))}
          </Select>
          {productsError && (
            <Alert variant="warning">
              The product list could not be loaded.{' '}
              <button type="button" className="link-btn" onClick={() => reloadProducts({ force: true })}>
                Try again
              </button>
            </Alert>
          )}
        </>
      )}

      <PasswordFields
        password={form.password}
        confirmPassword={form.confirm_password}
        onPasswordChange={update('password')}
        onConfirmPasswordChange={update('confirm_password')}
        onPasswordBlur={touch('password')}
        onConfirmPasswordBlur={touch('confirm_password')}
        errors={{
          password: shownError('password'),
          confirm_password: shownError('confirm_password'),
        }}
      />

      <Button type="submit" variant="accent" block loading={loading} disabled={!canSubmit}>
        Create account
      </Button>
    </form>
  )
}
