import { describe, expect, it } from 'vitest'
import { passwordFieldErrors } from '../authErrors'

/** A rejected API call shaped like ApiError: `{ code, data: { detail } }`. */
function apiError(code, message) {
  return Object.assign(new Error(message), { code, data: { detail: { code, message } } })
}

describe('passwordFieldErrors', () => {
  it('puts WEAK_PASSWORD under the password', () => {
    expect(passwordFieldErrors(apiError('WEAK_PASSWORD', 'Too short'))).toEqual({
      password: 'Too short',
    })
  })

  it('splits a 422 VALIDATION_ERROR into its password fields', () => {
    const err = apiError(
      'VALIDATION_ERROR',
      'new_password: Password must be at least 8 characters; confirm_new_password_matching: New password and confirm new password do not match; current_password: Current Password is required',
    )
    expect(passwordFieldErrors(err)).toEqual({
      password: 'Password must be at least 8 characters',
      confirm_password: 'New password and confirm new password do not match',
      current_password: 'Current Password is required',
    })
  })

  it('leaves a VALIDATION_ERROR about other fields alone', () => {
    expect(passwordFieldErrors(apiError('VALIDATION_ERROR', 'email: Email is required'))).toBeNull()
    expect(passwordFieldErrors(apiError('EMAIL_TAKEN', 'taken'))).toBeNull()
  })
})
