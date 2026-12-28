const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isEmail(value) {
  return EMAIL_RE.test(String(value || '').trim())
}

/**
 * Evaluator accounts are staff accounts, so the address must sit on the
 * corporate domain rather than merely look like an email.
 */
export function isNxtwaveEmail(value) {
  return /^[^\s@]+@nxtwave\.co\.in$/i.test(String(value || '').trim())
}

export function required(value) {
  return String(value ?? '').trim().length > 0
}

export function minLength(value, len) {
  return String(value ?? '').length >= len
}

/**
 * Employee ID — 9 characters: `NW` followed by seven letters or digits, as in
 * NW0003800. Shape only: catches typos at the form.
 */
const EMPLOYEE_ID_RE = /^NW[A-Z0-9]{7}$/

export function isEmployeeId(value) {
  return EMPLOYEE_ID_RE.test(String(value || '').trim().toUpperCase())
}

export function isMobile(value) {
  const digits = String(value || '').replace(/\D/g, '')
  return digits.length >= 10 && digits.length <= 15
}

export function isE164(value) {
  return /^\+[1-9]\d{7,14}$/.test(String(value || '').trim())
}

/**
 * The password rule the backend and the auth service both check (backend:
 * 400 WEAK_PASSWORD on staff create, change password and the reset).
 */
export const PASSWORD_RULE_HINT = 'At least 8 characters, with a letter and a number'
export const PASSWORD_RULE_ERROR =
  'Password must be at least 8 characters with a letter and a number'

export function passwordStrength(password) {
  const value = String(password || '')
  const hasLetter = /[A-Za-z]/.test(value)
  const hasNumber = /\d/.test(value)
  const longEnough = value.length >= 8
  return {
    hasLetter,
    hasNumber,
    longEnough,
    ok: hasLetter && hasNumber && longEnough,
  }
}

export function toE164(countryCode, national) {
  const cc = String(countryCode || '+91').replace(/\s/g, '')
  const digits = String(national || '').replace(/\D/g, '')
  if (cc === '+91' && digits.length === 10) return `+91${digits}`
  if (digits.startsWith('91') && digits.length === 12) return `+${digits}`
  return `${cc}${digits}`
}

/**
 * Validate the student registration form (individual, verified contact).
 * @returns {Record<string,string>} field -> error message (empty when valid)
 */
/** A College ID is plain text (any format), up to this many characters. */
export const COLLEGE_ID_MAX_LENGTH = 50

/**
 * @param {object} form
 * @param {{ nonNiat?: boolean }} [options] `nonNiat` when the selected
 *   university is Non NIAT: a College ID is required instead of a NIAT ID.
 */
export function validateStudentForm(form, { nonNiat = false } = {}) {
  const errors = {}
  if (!required(form.first_name)) errors.first_name = 'First name is required'
  if (!required(form.last_name)) errors.last_name = 'Last name is required'
  if (!isEmail(form.email)) errors.email = 'Enter a valid email'
  if (!required(form.university_id)) errors.university_id = 'Select your university'
  else if (!required(form.batch_id)) errors.batch_id = 'Select your batch'
  if (nonNiat) {
    const collegeId = String(form.college_id || '').trim()
    if (!collegeId) errors.college_id = 'College ID is required'
    else if (collegeId.length > COLLEGE_ID_MAX_LENGTH) {
      errors.college_id = `A College ID can be up to ${COLLEGE_ID_MAX_LENGTH} characters`
    }
  } else if (!required(form.niat_id)) {
    // Required only. No length or shape rule: the backend decides what it accepts.
    errors.niat_id = 'NIAT ID is required'
  }
  const phone = toE164(form.country_code, form.mobile_national)
  if (!isE164(phone)) errors.mobile_national = 'Enter a valid mobile number'
  const strength = passwordStrength(form.password)
  if (!strength.ok) {
    errors.password = 'Password must be at least 8 characters with a letter and a number'
  }
  if (form.password !== form.confirm_password) errors.confirm_password = 'Passwords do not match'
  return errors
}

/**
 * Validate the short (V2) student sign-up: name, email, the NxtWave question,
 * the product when the answer is Yes, and the password pair. Mobile, campus,
 * batch and IDs come later, on the first-login profile.
 * @returns {Record<string,string>} field -> error message (empty when valid)
 */
export function validateStudentSignupForm(form) {
  const errors = {}
  if (!required(form.first_name)) errors.first_name = 'Enter your first name'
  if (!required(form.last_name)) errors.last_name = 'Enter your last name'
  if (!isEmail(form.email)) errors.email = 'Enter a valid email'
  if (form.is_nxtwave_student !== 'yes' && form.is_nxtwave_student !== 'no') {
    errors.is_nxtwave_student = 'Choose Yes or No'
  } else if (form.is_nxtwave_student === 'yes' && !required(form.product_id)) {
    errors.product_id = 'Select your product'
  }
  const strength = passwordStrength(form.password)
  if (!strength.ok) {
    errors.password = 'Password must be at least 8 characters with a letter and a number'
  }
  if (form.password !== form.confirm_password) errors.confirm_password = 'Passwords do not match'
  return errors
}

/**
 * Validate the student first-login profile. Every product needs the mobile;
 * a NIAT product also needs campus, batch and NIAT ID.
 * @returns {Record<string,string>} field -> error message (empty when valid)
 */
export function validateStudentProfileForm(form, { niat = false, tenDigits = false } = {}) {
  const errors = {}
  if (tenDigits) {
    // The new auth service takes Indian numbers only, as exactly 10 digits.
    if (!/^\d{10}$/.test(String(form.mobile_national || '').replace(/\s/g, ''))) {
      errors.mobile_national = 'Enter a 10-digit mobile number'
    }
  } else if (!isE164(toE164(form.country_code, form.mobile_national))) {
    errors.mobile_national = 'Enter a valid mobile number'
  }
  if (niat) {
    if (!required(form.university_id)) errors.university_id = 'Select your campus'
    else if (!required(form.batch_id)) errors.batch_id = 'Select your batch'
    if (!required(form.niat_id)) errors.niat_id = 'NIAT ID is required'
  }
  return errors
}

/**
 * Validate the evaluator registration form. Same verified-contact shape as the
 * student form, plus the employee ID and the corporate email domain.
 * @returns {Record<string,string>} field -> error message (empty when valid)
 */
export function validateEvaluatorForm(form) {
  const errors = {}
  if (!required(form.first_name)) errors.first_name = 'First name is required'
  if (!required(form.last_name)) errors.last_name = 'Last name is required'
  if (!required(form.employee_id)) errors.employee_id = 'Employee ID is required'
  else if (!isEmployeeId(form.employee_id)) {
    errors.employee_id = 'An employee ID is 9 characters starting with NW, like NW0003800'
  }
  if (!isNxtwaveEmail(form.email)) errors.email = 'Use your @nxtwave.co.in email address'
  const phone = toE164(form.country_code, form.mobile_national)
  if (!isE164(phone)) errors.mobile_national = 'Enter a valid mobile number'
  const strength = passwordStrength(form.password)
  if (!strength.ok) {
    errors.password = 'Password must be at least 8 characters with a letter and a number'
  }
  if (form.password !== form.confirm_password) errors.confirm_password = 'Passwords do not match'
  return errors
}

/**
 * Validate step one of the password reset.
 *
 * Email alone: /auth/forgot-password/start looks the account up by it, emails
 * the code itself, and hands back the mobile number already on the account, so
 * there is nothing for the user to type about their phone.
 * @returns {Record<string,string>} field -> error message (empty when valid)
 */
export function validateForgotPasswordForm(form) {
  const errors = {}
  if (!isEmail(form.email)) errors.email = 'Enter a valid email address'
  return errors
}

/**
 * Validate a new-password pair against the same rule registration uses:
 * 8+ characters with at least one letter and one number.
 * @returns {Record<string,string>} field -> error message (empty when valid)
 */
export function validateNewPasswordForm(form) {
  const errors = {}
  if (!passwordStrength(form.password).ok) errors.password = PASSWORD_RULE_ERROR
  if (form.password !== form.confirm_password) errors.confirm_password = 'Passwords do not match'
  return errors
}

/** Validate the login form. */
export function validateLoginForm(form) {
  const errors = {}
  if (!isEmail(form.email)) errors.email = 'Enter a valid email address'
  if (!minLength(form.password, 6)) errors.password = 'Password must be at least 6 characters'
  return errors
}

/**
 * Student headcount on a university (NIAT only) or a batch: a whole number
 * from 1 to 1,000,000, matching the API. Returns the number, or null when the
 * input is not a valid count.
 */
export const MAX_STUDENT_COUNT = 1_000_000

export function parseStudentCount(value) {
  const text = String(value ?? '').trim()
  if (!/^\d+$/.test(text)) return null
  const count = Number(text)
  return count >= 1 && count <= MAX_STUDENT_COUNT ? count : null
}
