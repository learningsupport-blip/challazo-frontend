import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import MobileField from './MobileField'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Input, { Select } from '../ui/Input'
import { MONO } from '../drop/theme'
import { useDropSurface } from '../drop/useDropSurface'
import { authV2Api } from '../../api/authV2'
import { AUTH_ERROR, authErrorCode, authErrorField, authErrorMessage } from '../../api/authErrors'
import { PRODUCT_CATEGORIES } from '../../api/products'
import { batchesApi, universitiesApi } from '../../api/universities'
import { useAsync } from '../../hooks/useAsync'
import { useAuth } from '../../hooks/useAuth'
import { useRegistrationVerification } from '../../hooks/useRegistrationVerification'
import { queryKeys } from '../../lib/queryKeys'
import { trackEvent } from '../../lib/logrocket'
import { homePath } from '../../utils/access'
import { COLLEGE_TYPES } from '../../utils/constants'
import { validateStudentProfileForm } from '../../utils/validators'

/** Shown as the placeholder and an example under the field — not a rule. */
const NIAT_ID_SAMPLE = 'N25H05F9974'

const NO_BATCHES_MESSAGE = 'No batches are available for this campus.'

/** Codes meaning the profile session is gone: the next save opens a new one. */
const DEAD_SESSION_CODES = [
  AUTH_ERROR.SESSION_EXPIRED,
  AUTH_ERROR.SESSION_NOT_FOUND,
  AUTH_ERROR.IDENTIFIER_MISMATCH,
]

const SESSION_GONE_MESSAGE = 'Your session expired. Select Complete profile again.'

const profileMessage = (err, fallback) =>
  DEAD_SESSION_CODES.includes(authErrorCode(err))
    ? SESSION_GONE_MESSAGE
    : authErrorMessage(err, fallback)

/** Field for a failure, or '' for the form-level alert. */
function profileErrorField(err) {
  if (authErrorCode(err) === AUTH_ERROR.MOBILE_TAKEN) return 'mobile_national'
  if (DEAD_SESSION_CODES.includes(authErrorCode(err))) return ''
  return authErrorField(err)
}

/** A campus with no college type is NIAT, as everywhere else. */
const isNiatCampus = (campus) => (campus?.college_type || COLLEGE_TYPES.NIAT) === COLLEGE_TYPES.NIAT

/** The auth service takes the 10 digits only, without +91. */
const tenDigits = (e164) => e164.replace(/^\+91/, '')

/**
 * First login after the short (V2) sign-up: a popup that cannot be closed
 * until the profile is saved; the only other way out is Log out.
 *
 * Every product: the portal linked mobile number (Indian, 10 digits; no
 * code is sent to it). NIAT product: also campus, batch and NIAT ID. Saved
 * on the auth service through /auth-v2/student-profile/start and complete.
 */
export default function StudentProfileForm() {
  return (
    <ProfileDialog>
      <StudentProfileFields />
    </ProfileDialog>
  )
}

function ProfileDialog({ children }) {
  useDropSurface()
  const { user, logout } = useAuth()
  return (
    <div
      className="drop fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-canvas p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-profile-title"
    >
      <div className="w-full max-w-lg rounded-drop border border-hairline bg-surface shadow-2xl">
        <div className="border-b border-hairline px-4 py-5 sm:px-6">
          {user?.product_name && (
            <p className="mb-2 inline-flex items-center rounded-full border border-volt-edge bg-volt-tint px-3 py-1 text-[12.5px] font-semibold text-volt-ink">
              {user.product_name}
            </p>
          )}
          <h1 id="student-profile-title" className="text-[20px] font-semibold text-ink">
            Complete your profile
          </h1>
          <p className="mt-1 text-[13.5px] text-muted">
            Add a few details before you start. You only need to do this once.
          </p>
        </div>
        <div className="px-4 py-5 sm:px-6">{children}</div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline px-4 py-4 text-sm text-muted sm:px-6">
          <span className="min-w-0 truncate">Signed in as {user?.email}</span>
          <button type="button" className="link-btn" onClick={logout}>
            Log out
          </button>
        </div>
      </div>
    </div>
  )
}

function StudentProfileFields() {
  const navigate = useNavigate()
  const { user, refresh, continueAuthV2Session } = useAuth()
  const [form, setForm] = useState({
    country_code: '+91',
    mobile_national: '',
    university_id: '',
    batch_id: '',
    niat_id: '',
  })
  const [errors, setErrors] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [saving, setSaving] = useState(false)
  const [startCategory, setStartCategory] = useState('')

  const isNiat = (startCategory || user?.product_category) === PRODUCT_CATEGORIES.NIAT

  // No code to confirm: the session is opened at save, with the number on screen.
  const verification = useRegistrationVerification({
    emailRequired: false,
    phoneRequired: false,
    startSession: async ({ mobile }) => {
      const data = await authV2Api.studentProfileStart({ mobile_number: tenDigits(mobile) })
      if (data?.product_category) setStartCategory(data.product_category)
      return data?.session_id
    },
    // The sign-in email: the session only checks the mobile, but the hook keys on both.
    email: user?.email || '',
    countryCode: form.country_code,
    mobileNational: form.mobile_national,
    onFieldError: (field, message) => setErrors((prev) => ({ ...prev, [field]: message })),
  })

  // NIAT campuses only (public list).
  const {
    data: campusData,
    loading: campusesLoading,
    error: campusesError,
    reload: reloadCampuses,
  } = useAsync((options) => universitiesApi.list(options), {
    key: queryKeys.universities,
    staleTime: 60_000,
    enabled: isNiat,
  })
  const campuses = (Array.isArray(campusData) ? campusData : []).filter(isNiatCampus)
  const noCampuses = isNiat && !campusesLoading && !campusesError && Boolean(campusData) && campuses.length === 0

  // Batches of the chosen campus only, tagged with the campus they were
  // fetched for so a previous campus's list is never offered after a switch.
  const universityId = form.university_id
  const {
    data: batchData,
    loading: batchesFetching,
    error: batchesFetchError,
    reload: reloadBatches,
  } = useAsync(
    (options) =>
      batchesApi.list(universityId, options).then((batches) => ({ universityId, batches })),
    {
      key: universityId ? queryKeys.universityBatches(universityId) : null,
      enabled: isNiat && !!universityId,
      staleTime: 30_000,
    },
  )
  const batchesCurrent = !!universityId && batchData?.universityId === universityId
  const batches = batchesCurrent && Array.isArray(batchData.batches) ? batchData.batches : []
  const batchesError =
    universityId && (batchesCurrent || !batchesFetching) ? batchesFetchError : null
  const batchesLoading =
    !!universityId && !batchesError && (!batchesCurrent || (batchesFetching && !batchData))
  const noBatches = batchesCurrent && !batchesLoading && !batchesError && batches.length === 0

  const fieldErrors = validateStudentProfileForm(form, { niat: isNiat })
  const canSubmit = !noBatches && Object.keys(fieldErrors).length === 0 && !saving

  const clearError = (...keys) => {
    setErrors((prev) => {
      const next = { ...prev }
      keys.forEach((key) => {
        next[key] = undefined
      })
      return next
    })
    setSubmitError('')
  }

  const update = (key) => (event) => {
    const value = key === 'niat_id' ? event.target.value.toUpperCase() : event.target.value
    setForm((current) => ({ ...current, [key]: value }))
    clearError(key)
  }

  // Batches belong to one campus: a new campus clears the batch.
  const updateCampus = (event) => {
    const value = event.target.value
    setForm((current) => ({ ...current, university_id: value, batch_id: '' }))
    clearError('university_id', 'batch_id')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const validation = validateStudentProfileForm(form, { niat: isNiat })
    setErrors(validation)
    if (Object.keys(validation).length) return

    setSaving(true)
    setSubmitError('')
    try {
      // Reuses the session while it still has this number, else opens one.
      const sessionId = await verification.ensureFullSession()
      const saved = await authV2Api.studentProfileComplete({
        session_id: sessionId,
        mobile_number: tenDigits(verification.phoneE164),
        ...(isNiat
          ? {
              university_id: form.university_id,
              batch_id: form.batch_id,
              niat_id: form.niat_id.trim(),
            }
          : {}),
      })
      // profile_completed is now true, so homePath() is the student dashboard.
      // The save answered with new tokens and the updated user.
      const me = await continueAuthV2Session(saved)
      trackEvent('Student Profile Completed', { productCategory: me?.product_category || '' })
      navigate(homePath(me), { replace: true })
    } catch (err) {
      const code = authErrorCode(err)
      if (code === AUTH_ERROR.PROFILE_ALREADY_COMPLETE) {
        const me = await refresh()
        navigate(homePath(me), { replace: true })
        return
      }
      if (DEAD_SESSION_CODES.includes(code)) verification.forgetSession()
      if (code === AUTH_ERROR.UNKNOWN_UNIVERSITY || code === AUTH_ERROR.CAMPUS_NOT_NIAT) {
        setForm((current) => ({ ...current, university_id: '', batch_id: '' }))
        reloadCampuses({ force: true })
      }
      if (code === AUTH_ERROR.UNKNOWN_BATCH || code === AUTH_ERROR.BATCH_UNIVERSITY_MISMATCH) {
        setForm((current) => ({ ...current, batch_id: '' }))
        reloadBatches({ force: true })
      }
      const field = profileErrorField(err)
      if (field) setErrors((prev) => ({ ...prev, [field]: profileMessage(err) }))
      else setSubmitError(profileMessage(err, 'Could not save your profile. Try again.'))
      setSaving(false)
    }
  }

  const disabledReason = !verification.phoneReady
    ? 'Enter your portal linked mobile number.'
    : fieldErrors.mobile_national
      ? 'Enter your 10-digit mobile number.'
      : noBatches
        ? NO_BATCHES_MESSAGE
        : Object.keys(fieldErrors).length
          ? 'Fill every required field to continue.'
          : ''

  return (
    <form className="stack-md" onSubmit={handleSubmit} noValidate>
      {submitError && <Alert variant="danger">{submitError}</Alert>}

      <MobileField
        id="portal-mobile"
        label="Portal linked mobile number"
        countryCode={form.country_code}
        mobileNational={form.mobile_national}
        onChange={update}
        error={errors.mobile_national}
        countryFixed
      />

      {isNiat && (
        <>
          <Select
            label="NIAT campus"
            required
            value={form.university_id}
            onChange={updateCampus}
            error={errors.university_id}
            disabled={campusesLoading || noCampuses}
            hint={noCampuses ? 'No NIAT campuses are available yet.' : undefined}
          >
            <option value="" disabled>
              {campusesLoading ? 'Loading campuses…' : 'Select your campus'}
            </option>
            {campuses.map((campus) => (
              <option key={campus.id} value={campus.id}>
                {campus.display_label || campus.name}
              </option>
            ))}
          </Select>
          {campusesError && (
            <Alert variant="warning">
              The campus list could not be loaded.{' '}
              <button type="button" className="link-btn" onClick={() => reloadCampuses({ force: true })}>
                Try again
              </button>
            </Alert>
          )}

          <Select
            label="Batch"
            required
            value={form.batch_id}
            onChange={update('batch_id')}
            error={errors.batch_id || (noBatches ? NO_BATCHES_MESSAGE : undefined)}
            disabled={!universityId || batchesLoading || !!batchesError || noBatches}
          >
            <option value="" disabled>
              {!universityId
                ? 'Select a campus first'
                : batchesLoading
                  ? 'Loading batches…'
                  : noBatches
                    ? 'No batches available'
                    : 'Select your batch'}
            </option>
            {batches.map((batch) => (
              <option key={batch.id} value={batch.id}>
                {batch.name}
              </option>
            ))}
          </Select>
          {batchesError && (
            <Alert variant="warning">
              The batch list could not be loaded.{' '}
              <button type="button" className="link-btn" onClick={() => reloadBatches({ force: true })}>
                Try again
              </button>
            </Alert>
          )}

          <div>
            <Input
              id="niat-id"
              label="NIAT ID"
              required
              value={form.niat_id}
              onChange={update('niat_id')}
              error={errors.niat_id}
              autoComplete="off"
              spellCheck={false}
              placeholder={NIAT_ID_SAMPLE}
              aria-describedby="niat-id-format"
            />
            <p id="niat-id-format" className="mt-1 text-[12.5px] text-muted">
              For example: <span className={MONO}>{NIAT_ID_SAMPLE}</span>
            </p>
          </div>
        </>
      )}

      <Button type="submit" variant="accent" block loading={saving} disabled={!canSubmit}>
        Complete profile
      </Button>
      {disabledReason && <p className="text-center text-sm text-muted">{disabledReason}</p>}
    </form>
  )
}
