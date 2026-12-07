import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Input, { Select } from '../ui/Input'
import Button from '../ui/Button'
import Alert from '../ui/Alert'
import OtpRow from './OtpRow'
import PasswordFields from './PasswordFields'
import { authApi } from '../../api/auth'
import { AUTH_ERROR, authErrorCode, authErrorField, authErrorMessage } from '../../api/authErrors'
import { setCsrfToken } from '../../api/client'
import { productsApi } from '../../api/products'
import { useAsync } from '../../hooks/useAsync'
import { useAuth } from '../../hooks/useAuth'
import { VERIFY, useRegistrationVerification } from '../../hooks/useRegistrationVerification'
import { queryKeys } from '../../lib/queryKeys'
import { ROLE_HOME } from '../../utils/constants'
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

/**
 * What still stands between the student and "Create account", one thing at a
 * time in the order of the form; '' when nothing does.
 */
function missingStep({ emailVerified, emailValid, fieldErrors, noProducts }) {
  if (fieldErrors.first_name) return 'Enter your first name.'
  if (fieldErrors.last_name) return 'Enter your last name.'
  if (!emailValid) return 'Enter a valid email to continue.'
  if (!emailVerified) return 'Verify your email to continue.'
  if (fieldErrors.is_nxtwave_student) return 'Answer whether you are with a NxtWave product.'
  if (fieldErrors.product_id) {
    return noProducts ? 'No products are open for sign-up yet.' : 'Select your product.'
  }
  if (fieldErrors.password) return 'Choose a password with 8+ characters, a letter and a number.'
  if (fieldErrors.confirm_password) return 'Make both passwords match.'
  return ''
}

/**
 * Short (V2) student sign-up: name, email (always OTP-verified, whatever the
 * config's student email toggle says), the NxtWave question, the product
 * when the answer is Yes, and a password. The mobile number, campus, batch and
 * NIAT ID are asked on first login at /complete-profile, which the Layout
 * redirect sends the new account to (`profile_completed: false`).
 */
export default function StudentRegisterForm() {
  const navigate = useNavigate()
  const { refresh } = useAuth()
  const [form, setForm] = useState(INITIAL)
  const [errors, setErrors] = useState({})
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

  // Email only: no mobile is asked at sign-up, so the phone channel is off.
  const verification = useRegistrationVerification({
    emailRequired: true,
    phoneRequired: false,
    email: form.email,
    countryCode: '+91',
    mobileNational: '',
    onFieldError: (field, message) => setErrors((prev) => ({ ...prev, [field]: message })),
  })

  const emailVerified = verification.emailState === VERIFY.VERIFIED
  const fieldErrors = validateStudentSignupForm(form)
  const canSubmit = emailVerified && Object.keys(fieldErrors).length === 0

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

  // "Change" on a verified email: unlock it and throw the verification away,
  // so whatever address ends up there needs a new code.
  const changeEmail = () => {
    verification.forgetSession()
    setErrors((prev) => ({ ...prev, email: undefined }))
    setSubmitError('')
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
    if (!emailVerified) {
      setErrors((prev) => ({ ...prev, email: 'Verify your email first' }))
      return
    }
    if (Object.keys(validation).length) return
    setLoading(true)
    setSubmitError('')
    try {
      // The session the email OTP was verified on (the backend requires it).
      const data = await authApi.registerComplete({
        session_id: verification.getSessionId(),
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
      await refresh()
      trackEvent('Student Registered', { signupVersion: 2, nxtwaveStudent: isYes })
      // profile_completed is false: Layout sends the student on to /complete-profile.
      navigate(ROLE_HOME.student, { replace: true })
    } catch (err) {
      const code = authErrorCode(err)
      // The product went away (deleted or turned off): pick again from a fresh list.
      if (PRODUCT_CODES.includes(code) && code !== AUTH_ERROR.PRODUCT_ID_REQUIRED) {
        setForm((current) => ({ ...current, product_id: '' }))
        reloadProducts({ force: true })
      }
      // The verified session is gone, or verified another address: verify again.
      if (
        code === AUTH_ERROR.NOT_VERIFIED ||
        code === AUTH_ERROR.EMAIL_MISMATCH ||
        code === AUTH_ERROR.SESSION_EXPIRED ||
        code === AUTH_ERROR.SESSION_NOT_FOUND
      ) {
        verification.restartEmailVerification()
      }
      const field = signupErrorField(err)
      if (field) setErrors((prev) => ({ ...prev, [field]: signupErrorMessage(err) }))
      else setSubmitError(signupErrorMessage(err, 'Registration failed. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  const disabledReason = canSubmit
    ? ''
    : missingStep({
        emailVerified,
        emailValid: verification.emailReady,
        fieldErrors,
        noProducts: isYes && noProducts,
      })

  const emailField = (
    <Input
      label="Email"
      type="email"
      required
      autoComplete="email"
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
          maxLength={50}
          value={form.first_name}
          onChange={update('first_name')}
          error={errors.first_name}
        />
        <Input
          label="Last name"
          required
          autoComplete="family-name"
          maxLength={50}
          value={form.last_name}
          onChange={update('last_name')}
          error={errors.last_name}
        />
      </div>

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
        onChangeValue={changeEmail}
        extra={emailField}
      />

      <fieldset className="field" aria-describedby={errors.is_nxtwave_student ? 'nxtwave-error' : undefined}>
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
                className="size-4 accent-volt"
              />
              {option.label}
            </label>
          ))}
        </div>
        {errors.is_nxtwave_student && (
          <span id="nxtwave-error" className="field__error">
            {errors.is_nxtwave_student}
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
            error={errors.product_id}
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
        errors={errors}
      />

      <Button type="submit" variant="accent" block loading={loading} disabled={!canSubmit}>
        Create account
      </Button>
      {disabledReason && <p className="text-center text-sm text-muted">{disabledReason}</p>}
    </form>
  )
}
