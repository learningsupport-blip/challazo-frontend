/**
 * Backend registration error codes → what the UI should say and do.
 *
 * Errors arrive as { detail: { code, message } }; ApiError parses the code onto
 * `.code` and keeps the raw body on `.data`, so the code is read from there
 * rather than the message, which is free text and may change.
 */

import { PASSWORD_RULE_ERROR } from '../utils/validators'

export const AUTH_ERROR = {
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  PHONE_TAKEN: 'PHONE_TAKEN',
  EMPLOYEE_ID_TAKEN: 'EMPLOYEE_ID_TAKEN',
  EMAIL_MISMATCH: 'EMAIL_MISMATCH',
  PHONE_MISMATCH: 'PHONE_MISMATCH',
  INVALID_CODE: 'INVALID_CODE',
  EXPIRED: 'EXPIRED',
  // verify-otp before any code was sent (or after it was used up).
  NO_CODE: 'NO_CODE',
  RESEND_COOLDOWN: 'RESEND_COOLDOWN',
  TOO_MANY_ATTEMPTS: 'TOO_MANY_ATTEMPTS',
  NOT_VERIFIED: 'NOT_VERIFIED',
  RATE_LIMITED: 'RATE_LIMITED',
  SESSION_NOT_FOUND: 'SESSION_NOT_FOUND',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  // The campus was deleted between loading the register form and submitting it.
  UNKNOWN_UNIVERSITY: 'UNKNOWN_UNIVERSITY',
  // The id the selected university's college type asks for.
  NIAT_ID_REQUIRED: 'NIAT_ID_REQUIRED',
  NIAT_ID_TAKEN: 'NIAT_ID_TAKEN',
  COLLEGE_ID_REQUIRED: 'COLLEGE_ID_REQUIRED',
  COLLEGE_ID_TAKEN: 'COLLEGE_ID_TAKEN',
  // The batch was deleted, or never existed.
  UNKNOWN_BATCH: 'UNKNOWN_BATCH',
  // The batch exists but belongs to another university. No account is created.
  BATCH_UNIVERSITY_MISMATCH: 'BATCH_UNIVERSITY_MISMATCH',
  // Signed in, but the first-login profile is not finished yet.
  PROFILE_INCOMPLETE: 'PROFILE_INCOMPLETE',
  // Post-login verification popup.
  VERIFICATION_NOT_REQUIRED: 'VERIFICATION_NOT_REQUIRED',
  ALREADY_VERIFIED: 'ALREADY_VERIFIED',
  // Password reset and login.
  ACCOUNT_NOT_FOUND: 'ACCOUNT_NOT_FOUND',
  ACCOUNT_DISABLED: 'ACCOUNT_DISABLED',
  // A new password that breaks the rule (staff create, change password, reset).
  WEAK_PASSWORD: 'WEAK_PASSWORD',
  IDENTIFIER_MISMATCH: 'IDENTIFIER_MISMATCH',
  PURPOSE_MISMATCH: 'PURPOSE_MISMATCH',
  // Sign-up V2: the product dropdown.
  PRODUCT_ID_REQUIRED: 'PRODUCT_ID_REQUIRED',
  PRODUCT_INACTIVE: 'PRODUCT_INACTIVE',
  PRODUCT_NOT_SELECTABLE: 'PRODUCT_NOT_SELECTABLE',
  PRODUCT_NOT_FOUND: 'PRODUCT_NOT_FOUND',
  GENERAL_PRODUCT_MISSING: 'GENERAL_PRODUCT_MISSING',
  // Student first-login profile.
  MOBILE_TAKEN: 'MOBILE_TAKEN',
  CAMPUS_REQUIRED: 'CAMPUS_REQUIRED',
  CAMPUS_NOT_NIAT: 'CAMPUS_NOT_NIAT',
  BATCH_REQUIRED: 'BATCH_REQUIRED',
  PROFILE_ALREADY_COMPLETE: 'PROFILE_ALREADY_COMPLETE',
  // Evaluator sign-up: the auth service made the account, the backend could
  // not save it for admins. Try again.
  EVALUATOR_NOT_SAVED: 'EVALUATOR_NOT_SAVED',
  // Product Management (admin).
  PRODUCT_EXISTS: 'PRODUCT_EXISTS',
  GENERAL_PRODUCT_EXISTS: 'GENERAL_PRODUCT_EXISTS',
  GENERAL_PRODUCT_LOCKED: 'GENERAL_PRODUCT_LOCKED',
  PRODUCT_HAS_USERS: 'PRODUCT_HAS_USERS',
  ASSOCIATE_ALL_NIAT_ONLY: 'ASSOCIATE_ALL_NIAT_ONLY',
}

/**
 * Codes meaning the session no longer agrees with the value on screen. The
 * channel has to be re-bound and re-sent from scratch, not merely retried.
 */
export const SESSION_MISMATCH_CODES = [AUTH_ERROR.EMAIL_MISMATCH, AUTH_ERROR.PHONE_MISMATCH]

/** Machine-readable failure code, or '' when the backend did not send one. */
export function authErrorCode(err) {
  if (err?.code) return err.code
  const detail = err?.data?.detail
  return detail && typeof detail === 'object' && !Array.isArray(detail) ? detail.code || '' : ''
}

const MESSAGES = {
  [AUTH_ERROR.EMAIL_TAKEN]: 'That email is already registered. Sign in instead.',
  [AUTH_ERROR.PHONE_TAKEN]: 'That mobile number is already registered.',
  [AUTH_ERROR.EMPLOYEE_ID_TAKEN]: 'That employee ID is already registered.',
  [AUTH_ERROR.EMAIL_MISMATCH]:
    'This email no longer matches your registration session. Verify it again.',
  [AUTH_ERROR.PHONE_MISMATCH]:
    'This mobile number no longer matches your registration session. Verify it again.',
  [AUTH_ERROR.TOO_MANY_ATTEMPTS]:
    'Too many incorrect attempts. Request a new code to continue.',
  [AUTH_ERROR.INVALID_CODE]: 'That code is not correct. Check it and try again, or resend.',
  [AUTH_ERROR.EXPIRED]: 'That code has expired. Resend to get a new one.',
  [AUTH_ERROR.NO_CODE]: 'No code is waiting. Resend to get a new one.',
  [AUTH_ERROR.ALREADY_VERIFIED]: 'This is already verified.',
  [AUTH_ERROR.RESEND_COOLDOWN]:
    'A code was sent a moment ago. Wait for the timer before requesting another.',
  [AUTH_ERROR.NOT_VERIFIED]:
    'Verify your email and mobile number before creating your account.',
  [AUTH_ERROR.RATE_LIMITED]: 'Too many requests. Wait a few minutes and try again.',
  [AUTH_ERROR.SESSION_NOT_FOUND]: 'That session is no longer available. Start again.',
  [AUTH_ERROR.SESSION_EXPIRED]: 'That session has expired. Start again.',
  [AUTH_ERROR.UNKNOWN_UNIVERSITY]:
    'That campus is no longer available. Choose your university again.',
  [AUTH_ERROR.PROFILE_INCOMPLETE]: 'Finish setting up your profile to continue.',
  [AUTH_ERROR.NIAT_ID_REQUIRED]: 'Enter your NIAT ID.',
  [AUTH_ERROR.NIAT_ID_TAKEN]: 'That NIAT ID is already registered.',
  [AUTH_ERROR.COLLEGE_ID_REQUIRED]: 'Enter your College ID.',
  [AUTH_ERROR.COLLEGE_ID_TAKEN]: 'That College ID is already registered at this university.',
  [AUTH_ERROR.UNKNOWN_BATCH]: 'That batch is no longer available. Choose your batch again.',
  [AUTH_ERROR.BATCH_UNIVERSITY_MISMATCH]: 'Select a batch for this university.',
  [AUTH_ERROR.PRODUCT_ID_REQUIRED]: 'Select your product.',
  [AUTH_ERROR.PRODUCT_INACTIVE]: 'This product is not open for sign-up. Choose another.',
  [AUTH_ERROR.PRODUCT_NOT_SELECTABLE]: 'This product cannot be chosen. Choose another.',
  [AUTH_ERROR.PRODUCT_NOT_FOUND]: 'That product is no longer available. Choose again.',
  [AUTH_ERROR.GENERAL_PRODUCT_MISSING]:
    'Sign-up is not set up yet. Please try again later or contact support.',
  [AUTH_ERROR.MOBILE_TAKEN]: 'That mobile number is already used by another account.',
  [AUTH_ERROR.CAMPUS_REQUIRED]: 'Select your campus.',
  [AUTH_ERROR.CAMPUS_NOT_NIAT]: 'Select a NIAT campus.',
  [AUTH_ERROR.BATCH_REQUIRED]: 'Select your batch.',
  [AUTH_ERROR.PROFILE_ALREADY_COMPLETE]: 'Your profile is already complete.',
  [AUTH_ERROR.EVALUATOR_NOT_SAVED]: 'Your registration could not be saved. Please try again.',
  [AUTH_ERROR.PRODUCT_EXISTS]: 'A product with this name already exists.',
  [AUTH_ERROR.GENERAL_PRODUCT_EXISTS]: 'There is already a General product. Only one is allowed.',
  [AUTH_ERROR.GENERAL_PRODUCT_LOCKED]:
    'The General product must stay General and active, and cannot be deleted.',
  [AUTH_ERROR.PRODUCT_HAS_USERS]: 'This product has students. Turn it off instead of deleting.',
  [AUTH_ERROR.ASSOCIATE_ALL_NIAT_ONLY]: '"Associate all NIAT campuses" is only for NIAT products.',
}

/** Human-readable text for a registration failure. */
export function authErrorMessage(err, fallback = 'Something went wrong. Try again.') {
  return MESSAGES[authErrorCode(err)] || err?.message || fallback
}

/**
 * Codes that belong under a specific input rather than in the form-level alert.
 * Keys match the field names used by both registration forms.
 */
const FIELD_BY_CODE = {
  [AUTH_ERROR.EMAIL_TAKEN]: 'email',
  [AUTH_ERROR.PHONE_TAKEN]: 'mobile_national',
  [AUTH_ERROR.EMPLOYEE_ID_TAKEN]: 'employee_id',
  [AUTH_ERROR.EMAIL_MISMATCH]: 'email',
  [AUTH_ERROR.PHONE_MISMATCH]: 'mobile_national',
  [AUTH_ERROR.UNKNOWN_UNIVERSITY]: 'university_id',
  [AUTH_ERROR.UNKNOWN_BATCH]: 'batch_id',
  [AUTH_ERROR.NIAT_ID_REQUIRED]: 'niat_id',
  [AUTH_ERROR.NIAT_ID_TAKEN]: 'niat_id',
  [AUTH_ERROR.COLLEGE_ID_REQUIRED]: 'college_id',
  [AUTH_ERROR.COLLEGE_ID_TAKEN]: 'college_id',
  [AUTH_ERROR.BATCH_UNIVERSITY_MISMATCH]: 'batch_id',
  [AUTH_ERROR.PRODUCT_ID_REQUIRED]: 'product_id',
  [AUTH_ERROR.PRODUCT_INACTIVE]: 'product_id',
  [AUTH_ERROR.PRODUCT_NOT_SELECTABLE]: 'product_id',
  [AUTH_ERROR.PRODUCT_NOT_FOUND]: 'product_id',
  [AUTH_ERROR.MOBILE_TAKEN]: 'mobile_national',
  [AUTH_ERROR.CAMPUS_REQUIRED]: 'university_id',
  [AUTH_ERROR.CAMPUS_NOT_NIAT]: 'university_id',
  [AUTH_ERROR.BATCH_REQUIRED]: 'batch_id',
}

/**
 * The backend's reason for refusing a new password (400 WEAK_PASSWORD, e.g.
 * "Password must contain at least 1 letter and 1 number"), or '' for any other
 * error. Shown under the password field.
 */
export function weakPasswordMessage(err) {
  if (authErrorCode(err) !== AUTH_ERROR.WEAK_PASSWORD) return ''
  return err?.data?.detail?.message || err?.message || PASSWORD_RULE_ERROR
}

/**
 * The auth service's password fields, by the name its 422 VALIDATION_ERROR
 * uses, → the form field the message goes under. The `*_matching` names are
 * its "do not match" checks.
 */
const PASSWORD_FIELDS = {
  password: 'password',
  new_password: 'password',
  confirm_password: 'confirm_password',
  confirm_new_password: 'confirm_password',
  confirm_password_matching: 'confirm_password',
  confirm_new_password_matching: 'confirm_password',
  current_password: 'current_password',
}

/**
 * Messages for the password fields, as `{ password, confirm_password,
 * current_password }` (only the ones that apply), or null when the error is
 * not about a password.
 *
 * WEAK_PASSWORD goes under `password`. A 422 VALIDATION_ERROR from the auth
 * service reads "field: message; field: message"; each part about a password
 * field goes under that field, without the field name.
 */
export function passwordFieldErrors(err) {
  const weak = weakPasswordMessage(err)
  if (weak) return { password: weak }
  if (authErrorCode(err) !== 'VALIDATION_ERROR') return null
  const message = String(err?.data?.detail?.message || err?.message || '')
  const errors = {}
  for (const part of message.split(';')) {
    const match = part.trim().match(/^([a-z_]+):\s*(.+)$/)
    const field = match && PASSWORD_FIELDS[match[1]]
    if (field && !errors[field]) errors[field] = match[2].trim()
  }
  return Object.keys(errors).length ? errors : null
}

/** Form field a failure should be reported against, or '' for form-level. */
export function authErrorField(err) {
  return FIELD_BY_CODE[authErrorCode(err)] || ''
}

/**
 * Password reset (the auth service, email code only) says some of these
 * differently.
 *
 * The shared copy talks about "your registration session" and "creating your
 * account", which is wrong for someone who already has one. Only the codes
 * that need different words appear here; everything else falls through to the
 * shared map. Start and send-otp allow one code a minute and five an hour per
 * email (429 RESEND_COOLDOWN / RATE_LIMITED).
 */
const RESET_MESSAGES = {
  [AUTH_ERROR.ACCOUNT_NOT_FOUND]: 'No account found with this email address.',
  [AUTH_ERROR.ACCOUNT_DISABLED]:
    'This account is disabled, so its password cannot be reset. Contact support.',
  [AUTH_ERROR.RATE_LIMITED]:
    'Too many codes for this email. You can ask for 5 codes an hour, so try again later.',
  [AUTH_ERROR.NOT_VERIFIED]: 'Verify your email before setting a new password.',
  [AUTH_ERROR.PURPOSE_MISMATCH]: 'That link is for a different flow. Start again.',
  [AUTH_ERROR.EMAIL_MISMATCH]:
    'This email no longer matches your reset session. Start again.',
  [AUTH_ERROR.SESSION_NOT_FOUND]: 'Your reset session is no longer available. Start again.',
  [AUTH_ERROR.SESSION_EXPIRED]:
    'Your reset session has expired. Reset sessions last 30 minutes — start again.',
}

/** Human-readable text for a password-reset failure. */
export function passwordResetErrorMessage(err, fallback = 'Something went wrong. Try again.') {
  if (authErrorCode(err) === AUTH_ERROR.RESEND_COOLDOWN) {
    return `A code was sent to this email less than a minute ago. Wait ${resendCooldownSeconds(err)} seconds and try again.`
  }
  return RESET_MESSAGES[authErrorCode(err)] || authErrorMessage(err, fallback)
}

/**
 * Codes meaning the reset session itself is gone or was never the right kind.
 * Nothing can be retried against it, so the flow has to go back to step one.
 */
const DEAD_SESSION_CODES = [
  AUTH_ERROR.SESSION_EXPIRED,
  AUTH_ERROR.SESSION_NOT_FOUND,
  AUTH_ERROR.PURPOSE_MISMATCH,
]

/** Should the reset flow throw this session away and restart from step one? */
export function isDeadSessionError(err) {
  return DEAD_SESSION_CODES.includes(authErrorCode(err))
}

/**
 * Seconds left on a RESEND_COOLDOWN. The backend may name the window several
 * ways; fall back to the standard 60s window when it sends none.
 */
export function resendCooldownSeconds(err, fallback = 60) {
  const detail = err?.data?.detail
  const source = detail && typeof detail === 'object' && !Array.isArray(detail) ? detail : {}
  const raw =
    source.retry_after ??
    source.retry_after_seconds ??
    source.cooldown_seconds ??
    source.seconds ??
    err?.data?.retry_after
  const seconds = Number(raw)
  if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds)
  // The email OTP cooldown only says it in words: "Wait 42 seconds before ...".
  const text = String(source.message || err?.message || '')
  const match = text.match(/wait (\d+) seconds?/i)
  return match ? Number(match[1]) : fallback
}
