import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import MobileField from './MobileField'
import OtpRow from './OtpRow'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Input, { Select } from '../ui/Input'
import { LoadingBlock } from '../ui/Spinner'
import { MONO } from '../drop/theme'
import { useDropSurface } from '../drop/useDropSurface'
import { authApi } from '../../api/auth'
import { authV2Api } from '../../api/authV2'
import { hasAuthV2Session } from '../../api/client'
import { AUTH_ERROR, authErrorCode, authErrorField, authErrorMessage } from '../../api/authErrors'
import { PRODUCT_CATEGORIES } from '../../api/products'
import { batchesApi, universitiesApi } from '../../api/universities'
import { useAsync } from '../../hooks/useAsync'
import { useAuth } from '../../hooks/useAuth'
import { useRegistrationConfig } from '../../hooks/useRegistrationConfig'
import { VERIFY, useRegistrationVerification } from '../../hooks/useRegistrationVerification'
import { queryKeys } from '../../lib/queryKeys'
import { RECAPTCHA_CONTAINER_ID } from '../../lib/firebasePhone'
import { trackEvent } from '../../lib/logrocket'
import { homePath } from '../../utils/access'
import { COLLEGE_TYPES, VERIFICATION_GROUPS } from '../../utils/constants'
import { validateStudentProfileForm } from '../../utils/validators'

/** Shown as the placeholder and an example under the field — not a rule. */
const NIAT_ID_SAMPLE = 'N25H05F9974'

const NO_BATCHES_MESSAGE = 'No batches are available for this campus.'

/** Codes that belong under the mobile field on this page. */
const MOBILE_CODES = [
  AUTH_ERROR.MOBILE_TAKEN,
  AUTH_ERROR.NOT_VERIFIED,
  AUTH_ERROR.IDENTIFIER_MISMATCH,
]

/** Codes meaning the verification session is gone: verify the mobile again. */
const DEAD_SESSION_CODES = [
  AUTH_ERROR.SESSION_EXPIRED,
  AUTH_ERROR.SESSION_NOT_FOUND,
  AUTH_ERROR.NOT_VERIFIED,
  AUTH_ERROR.IDENTIFIER_MISMATCH,
]

const PROFILE_MESSAGES = {
  [AUTH_ERROR.NOT_VERIFIED]: 'Verify your mobile number before saving your profile.',
  [AUTH_ERROR.IDENTIFIER_MISMATCH]: 'This is not the number you verified. Verify it again.',
  [AUTH_ERROR.SESSION_EXPIRED]: 'Your verification expired. Verify your mobile number again.',
  [AUTH_ERROR.SESSION_NOT_FOUND]: 'Your verification expired. Verify your mobile number again.',
}

const profileMessage = (err, fallback) =>
  PROFILE_MESSAGES[authErrorCode(err)] || authErrorMessage(err, fallback)

function profileErrorField(err) {
  if (MOBILE_CODES.includes(authErrorCode(err))) return 'mobile_national'
  return authErrorField(err)
}

/** A campus with no college type is NIAT, as everywhere else. */
const isNiatCampus = (campus) => (campus?.college_type || COLLEGE_TYPES.NIAT) === COLLEGE_TYPES.NIAT

/**
 * First login after the short (V2) sign-up: a popup that cannot be closed
 * until the profile is saved; the only other way out is Log out.
 *
 * Every product: the portal linked mobile number, verified with Firebase Phone
 * Auth on a session from /auth/student-profile/start (skipped while the
 * student mobile OTP is switched off). NIAT product: also campus, batch and
 * NIAT ID.
 */
export default function StudentProfileForm() {
  const { ready, phoneRequired } = useRegistrationConfig(VERIFICATION_GROUPS.STUDENT)
  // Someone who signed up through the new auth service saves the profile
  // there too. It has no mobile OTP, so that step is off for them.
  const isNewService = hasAuthV2Session()
  return (
    <ProfileDialog>
      {ready ? (
        <StudentProfileFields
          api={isNewService ? authV2Api : authApi}
          configPhoneRequired={isNewService ? false : phoneRequired}
          indiaOnly={isNewService}
        />
      ) : (
        <LoadingBlock label="Loading…" />
      )}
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

/**
 * The new auth service takes Indian numbers only, as the 10 digits without +91.
 * With `indiaOnly` the dialling code is fixed to +91 and the number is sent bare.
 */
function StudentProfileFields({ api: authClient = authApi, configPhoneRequired, indiaOnly = false }) {
  const mobileToSend = (e164) => (indiaOnly ? e164.replace(/^\+91/, '') : e164)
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
  // What /student-profile/start last said about the OTP (null until it is called).
  // It wins over the config, which may have changed since the page loaded.
  const [serverOtp, setServerOtp] = useState(null)
  const [startCategory, setStartCategory] = useState('')

  const phoneRequired = serverOtp ?? configPhoneRequired
  const isNiat = (startCategory || user?.product_category) === PRODUCT_CATEGORIES.NIAT

  const verification = useRegistrationVerification({
    emailRequired: false,
    phoneRequired,
    startSession: async ({ mobile }) => {
      const data = await authClient.studentProfileStart({ mobile_number: mobileToSend(mobile) })
      if (typeof data?.mobile_verification_required === 'boolean') {
        setServerOtp(data.mobile_verification_required)
      }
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

  const fieldErrors = validateStudentProfileForm(form, { niat: isNiat, tenDigits: indiaOnly })
  const canSubmit =
    verification.bothVerified && !noBatches && Object.keys(fieldErrors).length === 0 && !saving

  const startedCheck = verification.phoneState !== VERIFY.IDLE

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
    // A new number needs a new session and a new code.
    if ((key === 'mobile_national' || key === 'country_code') && startedCheck) {
      verification.restartPhoneVerification()
    }
  }

  // Batches belong to one campus: a new campus clears the batch.
  const updateCampus = (event) => {
    const value = event.target.value
    setForm((current) => ({ ...current, university_id: value, batch_id: '' }))
    clearError('university_id', 'batch_id')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const validation = validateStudentProfileForm(form, { niat: isNiat, tenDigits: indiaOnly })
    setErrors(validation)
    if (Object.keys(validation).length) return
    if (!verification.bothVerified) {
      setErrors((prev) => ({ ...prev, mobile_national: 'Verify your mobile number first' }))
      return
    }

    setSaving(true)
    setSubmitError('')
    try {
      const sessionId = await verification.ensureFullSession()
      const saved = await authClient.studentProfileComplete({
        session_id: sessionId,
        mobile_number: mobileToSend(verification.phoneE164),
        ...(isNiat
          ? {
              university_id: form.university_id,
              batch_id: form.batch_id,
              niat_id: form.niat_id.trim(),
            }
          : {}),
      })
      // profile_completed is now true, so homePath() is the student dashboard.
      // New service: the save answered with new tokens and the updated user.
      const me =
        authClient === authV2Api ? await continueAuthV2Session(saved) : await refresh()
      trackEvent('Student Profile Completed', { productCategory: me?.product_category || '' })
      navigate(homePath(me), { replace: true })
    } catch (err) {
      const code = authErrorCode(err)
      if (code === AUTH_ERROR.PROFILE_ALREADY_COMPLETE) {
        const me = await refresh()
        navigate(homePath(me), { replace: true })
        return
      }
      // The OTP turned out to be required after all (setting changed since load).
      if (code === AUTH_ERROR.NOT_VERIFIED) setServerOtp(true)
      if (DEAD_SESSION_CODES.includes(code)) verification.restartPhoneVerification()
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
    : indiaOnly && fieldErrors.mobile_national
      ? 'Enter your 10-digit mobile number.'
      : !verification.bothVerified
      ? 'Verify your mobile number to continue.'
      : noBatches
        ? NO_BATCHES_MESSAGE
        : Object.keys(fieldErrors).length
          ? 'Fill every required field to continue.'
          : ''

  const mobileField = (
    <MobileField
      id="portal-mobile"
      label="Portal linked mobile number"
      countryCode={form.country_code}
      mobileNational={form.mobile_national}
      onChange={update}
      error={errors.mobile_national}
      locked={verification.phoneState === VERIFY.VERIFIED}
      countryFixed={indiaOnly}
    />
  )

  return (
    <form className="stack-md" onSubmit={handleSubmit} noValidate>
      {submitError && <Alert variant="danger">{submitError}</Alert>}

      {phoneRequired ? (
        <OtpRow
          label="Mobile"
          verifyLabel="Send OTP"
          state={verification.phoneState}
          code={verification.phoneCode}
          error={verification.phoneError}
          cooldown={verification.phoneCooldown}
          canStart={verification.phoneReady}
          onCodeChange={verification.setPhoneCode}
          sentTo={verification.phoneE164}
          onVerify={verification.sendPhoneOtp}
          onConfirm={verification.confirmPhoneOtp}
          onResend={verification.sendPhoneOtp}
          extra={mobileField}
        />
      ) : (
        mobileField
      )}
      <div id={RECAPTCHA_CONTAINER_ID} />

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
