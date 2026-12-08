import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { evaluationRequirementsApi } from '../../api/evaluationRequirements'
import { productsApi } from '../../api/products'
import { batchesApi, universitiesApi } from '../../api/universities'
import { useAdminPath } from '../../hooks/useAdminPath'
import RegistrationEligibilityFields from './RegistrationEligibilityFields'
import {
  maxRegistrationsError,
  registrationBlocker,
  registrationFormFrom,
  registrationPayload,
} from './registrationRules'
import { themesApi } from '../../api/themes'
import { useAsync } from '../../hooks/useAsync'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Card, { CardBody, CardHeader } from '../ui/Card'
import Icon from '../ui/Icon'
import Input, { Select, Textarea } from '../ui/Input'
import RichTextEditor from '../ui/RichTextEditor'
import { isRichTextEmpty } from '../../lib/richText'
import { hackathonsApi } from '../../api/hackathons'
import { draftErrorStep, participationErrorCode, participationErrorMessage } from './errorCodes'
import {
  DRAFT_STEPS,
  draftStepFields,
  draftStepIndex,
  withStepCompleted,
} from './draftSteps'
import { roundStatusBadge } from './roundStatus'
import { BADGE } from '../drop/theme'
import {
  DEFAULT_MULTI,
  roundTeamSizeErrors,
  TEAM_MIN,
  TEAM_SIZE_MODES,
  TEAM_SIZES,
  teamSizeError,
  teamSizeFromRound,
  teamSizeHint,
  teamSizePayload,
} from '../../utils/teamSize'
import {
  DEFAULT_END_TIME,
  DEFAULT_START_TIME,
  formatTime12,
  normalizeTime,
} from '../../utils/schedule'

const EMPTY_PRIZES = {
  winner: '',
  first_runner_up: '',
  second_runner_up: '',
}

/**
 * A date with its IST clock beside it. The time input keeps 24-hour HH:MM (what
 * the API takes); the 12-hour reading sits underneath ("9:30 AM IST") because
 * the native control's display depends on the browser's locale.
 */
function DateTimeInputs({
  dateLabel,
  timeLabel,
  date,
  time,
  onDate,
  onTime,
  dateError,
  timeError,
  min,
  max,
  dateHint,
  disabled = false,
  required = false,
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,9.5rem)] items-start gap-2">
      <Input
        label={dateLabel}
        type="date"
        required={required}
        min={min}
        max={max}
        value={date}
        onChange={onDate}
        error={dateError}
        hint={dateHint}
        disabled={disabled}
      />
      <Input
        label={timeLabel}
        type="time"
        step={60}
        required={required}
        value={time}
        onChange={onTime}
        error={timeError}
        hint={time ? `${formatTime12(time)} IST` : undefined}
        disabled={disabled}
      />
    </div>
  )
}

/** A schedule edge's time as 24-hour HH:MM, defaulting to the whole day. */
function timeOf(item, edge) {
  return edge === 'start'
    ? normalizeTime(item?.start_time, DEFAULT_START_TIME)
    : normalizeTime(item?.end_time, DEFAULT_END_TIME)
}

const EMPTY_FORM = {
  name: '',
  description: '',
  start_date: '',
  end_date: '',
  // IST clock, 24-hour HH:MM. A new event runs the whole day by default.
  start_time: DEFAULT_START_TIME,
  end_time: DEFAULT_END_TIME,
  hackathon_url: '',
  documents_url: '',
  guidelines: '',
  evaluator_guidelines: '',
  working_demo_video_required: true,
  auto_ai_evaluation: false,
  prizes: EMPTY_PRIZES,
  theme_ids: [],
  timeline: [],
}

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const SCALAR_FIELDS = ['name', 'description', 'start_date', 'end_date', 'guidelines']
const PATCH_SCALAR_FIELDS = [...SCALAR_FIELDS, 'evaluator_guidelines', 'start_time', 'end_time']
const FORM_STEPS = DRAFT_STEPS
const REVIEW_INDEX = FORM_STEPS.length - 1
const ELIGIBILITY_INDEX = draftStepIndex('who_can_join')
const NO_JOIN_OPTIONS = { products: [], campuses: [] }

/**
 * Options for "Who can join" before the hackathon exists (registration-settings
 * needs a hackathon id): every product, and NIAT campuses with their batches.
 * Custom roles without Product Management fall back to the public product list.
 */
async function loadJoinOptions() {
  const products = await productsApi.adminList().catch(() => productsApi.list())
  const universities = await universitiesApi.list()
  const niat = (Array.isArray(universities) ? universities : []).filter(
    (university) => (university.college_type || 'NIAT') === 'NIAT',
  )
  const campuses = await Promise.all(
    niat.map(async (university) => {
      const batches = await batchesApi.list(university.id).catch(() => [])
      return {
        id: university.id,
        name: university.name,
        location: university.location,
        display_label: university.display_label,
        batches: (Array.isArray(batches) ? batches : []).map((batch) => ({
          id: batch.id,
          name: batch.name,
        })),
      }
    }),
  )
  return { products: Array.isArray(products) ? products : [], campuses }
}

/** The draft's "Who can join" values; a new draft starts open, with registration on. */
function initialJoinForm(initialValue) {
  return registrationFormFrom({
    all_products: initialValue?.all_products,
    product_ids: initialValue?.product_ids,
    registration_required: initialValue?.registration_required,
    eligible_university_ids: initialValue?.eligible_university_ids,
    eligible_batch_ids: initialValue?.eligible_batch_ids,
    max_registrations: initialValue?.max_registrations,
  })
}

/** 422 codes about products, campuses or batches: the "Who can join" step's. */
const JOIN_ERROR_CODES = ['CAMPUS_NOT_NIAT', 'UNKNOWN_BATCH', 'BATCH_NOT_IN_CAMPUSES', 'INVALID_PRODUCTS']
const BASICS_FIELDS = [
  'name',
  'description',
  'start_date',
  'start_time',
  'end_date',
  'end_time',
  'hackathon_url',
  'documents_url',
]
const GUIDELINE_FIELDS = ['guidelines', 'evaluator_guidelines']
/** Fields written in the rich-text editor: blank means no words, and the
 *  length limit counts the formatting too. */
const RICH_TEXT_FIELDS = ['description', ...GUIDELINE_FIELDS]
// Both guideline fields are rich text, so what is stored is HTML and the cap
// has to count the markup the toolbar adds, not just the words on screen.
const GUIDELINE_MAX_LENGTH = 10000

/** Blank for a guideline field: no words, whatever tags are wrapped round them. */
function guidelineBlank(value) {
  return isRichTextEmpty(value)
}
// Round 1 is the hackathon itself, so it is always present and cannot be
// removed. Everything from round 2 onwards is optional and deletable.
const REQUIRED_ROUNDS = 1

function emptyRound() {
  return {
    title: '',
    description: '',
    start_date: '',
    end_date: '',
    start_time: DEFAULT_START_TIME,
    end_time: DEFAULT_END_TIME,
    evaluation_requirement_id: '',
    team_size_mode: 'single', // 'single' | 'multi' | 'open'
    min_team_size: '1',
    max_team_size: '1',
    working_demo_video_required: true,
    auto_ai_evaluation: false,
    github_ai_evaluation: false,
    published: false,
    round_status: '',
  }
}

function createInitialForm(initialValue) {
  if (!initialValue) {
    return {
      ...EMPTY_FORM,
      prizes: { ...EMPTY_PRIZES },
      timeline: [emptyRound()],
    }
  }
  return {
    name: initialValue.name || '',
    description: initialValue.description || '',
    start_date: initialValue.start_date || '',
    end_date: initialValue.end_date || '',
    // The API fills 00:00 / 23:59 for events saved before times existed.
    start_time: normalizeTime(initialValue.start_time, DEFAULT_START_TIME),
    end_time: normalizeTime(initialValue.end_time, DEFAULT_END_TIME),
    hackathon_url: initialValue.hackathon_url || '',
    documents_url: initialValue.documents_url || '',
    guidelines: initialValue.guidelines || '',
    evaluator_guidelines: initialValue.evaluator_guidelines || '',
    working_demo_video_required: initialValue.working_demo_video_required !== false,
    auto_ai_evaluation: initialValue.auto_ai_evaluation === true,
    prizes: { ...EMPTY_PRIZES, ...(initialValue.prizes || {}) },
    theme_ids: initialValue.theme_ids || initialValue.themes?.map((theme) => theme.id) || [],
    timeline: clampTimelineDates(
      (initialValue.timeline?.length ? initialValue.timeline : [emptyRound()]).map((round) => ({
        title: round.title || '',
        description: round.description || '',
        start_date: round.start_date || '',
        end_date: round.end_date || '',
        start_time: normalizeTime(round.start_time, DEFAULT_START_TIME),
        end_time: normalizeTime(round.end_time, DEFAULT_END_TIME),
        evaluation_requirement_id: round.evaluation_requirement_id || '',
        // Backward compatibility: rounds saved before per-round settings
        // existed inherit the hackathon-level size.
        ...teamSizeFromRound({
          ...round,
          max_team_size:
            round.max_team_size !== undefined ? round.max_team_size : initialValue.max_team_size,
        }),
        published: round.published === true,
        round_status: round.round_status || '',
        working_demo_video_required:
          round.working_demo_video_required ?? initialValue.working_demo_video_required !== false,
        auto_ai_evaluation: round.auto_ai_evaluation ?? initialValue.auto_ai_evaluation === true,
        github_ai_evaluation:
          round.github_ai_evaluation ?? initialValue.github_ai_evaluation === true,
      })),
      initialValue.start_date || '',
      initialValue.end_date || '',
    ),
  }
}

function clampDate(value, min, max) {
  if (!value) return value
  if (min && value < min) return min
  if (max && value > max) return max
  return value
}

function normalizeRoundDates(round, hackathonStart, hackathonEnd) {
  if (!hackathonStart || !hackathonEnd) return round
  let start_date = round.start_date
  let end_date = round.end_date
  if (start_date) start_date = clampDate(start_date, hackathonStart, hackathonEnd)
  if (end_date) end_date = clampDate(end_date, hackathonStart, hackathonEnd)
  if (start_date && end_date && end_date < start_date) end_date = start_date
  return { ...round, start_date, end_date }
}

function clampTimelineDates(timeline, hackathonStart, hackathonEnd) {
  return timeline.map((round) => normalizeRoundDates(round, hackathonStart, hackathonEnd))
}

function validate(
  form,
  banner,
  { editing = false, initialForm = null, join = null, joinOptions = NO_JOIN_OPTIONS } = {},
) {
  const errors = {}
  SCALAR_FIELDS.forEach((field) => {
    const blank = RICH_TEXT_FIELDS.includes(field)
      ? guidelineBlank(form[field])
      : !String(form[field] || '').trim()
    if (blank) errors[field] = 'This field is required'
  })
  const needsEvaluatorGuidelines = !editing || guidelineBlank(initialForm?.evaluator_guidelines)
  if (needsEvaluatorGuidelines && guidelineBlank(form.evaluator_guidelines)) {
    errors.evaluator_guidelines = 'This field is required'
  }
  RICH_TEXT_FIELDS.forEach((field) => {
    const length = String(form[field] || '').length
    if (!errors[field] && length > GUIDELINE_MAX_LENGTH) {
      errors[field] = `Too long — ${length.toLocaleString()} characters including formatting. Trim it to ${GUIDELINE_MAX_LENGTH.toLocaleString()}.`
    }
  })
  if (form.start_date && form.end_date && form.end_date < form.start_date) {
    errors.end_date = 'End date must be on or after the start date'
  } else if (form.start_date && form.start_date === form.end_date && timeOf(form, 'end') < timeOf(form, 'start')) {
    // Same day: the end may be the same minute, never earlier.
    errors.end_time = 'End time must be at or after the start time'
  }
  for (const field of ['hackathon_url', 'documents_url']) {
    if (!form[field].trim()) continue
    try {
      const url = new URL(form[field].trim())
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Unsupported URL')
    } catch {
      errors[field] = 'Enter a complete URL beginning with http:// or https://'
    }
  }

  Object.entries(form.prizes).forEach(([key, value]) => {
    if (!String(value || '').trim()) errors[`prizes.${key}`] = 'Prize details are required'
  })
  if (!form.theme_ids.length) errors.theme_ids = 'Select at least one released theme'

  form.timeline.forEach((round, index) => {
    if (!round.title.trim()) errors[`timeline.${index}.title`] = 'Round title is required'
    if (round.start_date && round.end_date && round.end_date < round.start_date) {
      errors[`timeline.${index}.end_date`] = 'Round end date must be on or after its start date'
    } else if (
      round.start_date &&
      round.start_date === round.end_date &&
      timeOf(round, 'end') < timeOf(round, 'start')
    ) {
      errors[`timeline.${index}.end_time`] = 'Round end time must be at or after its start time'
    }
    const sizeError = teamSizeError(round)
    if (sizeError) errors[`timeline.${index}.team_size`] = sizeError
    if (form.start_date && form.end_date) {
      if (round.start_date && round.start_date < form.start_date) {
        errors[`timeline.${index}.start_date`] =
          'Round start must be on or after the hackathon start date'
      }
      if (round.start_date && round.start_date > form.end_date) {
        errors[`timeline.${index}.start_date`] =
          'Round start must be on or before the hackathon end date'
      }
      if (round.end_date && round.end_date > form.end_date) {
        errors[`timeline.${index}.end_date`] =
          'Round end must be on or before the hackathon end date'
      }
      if (round.end_date && round.end_date < form.start_date) {
        errors[`timeline.${index}.end_date`] =
          'Round end must be on or after the hackathon start date'
      }
      // On a day the round shares with the hackathon's first or last day, the
      // round's clock must sit inside the hackathon's clock too.
      if (round.start_date === form.start_date && timeOf(round, 'start') < timeOf(form, 'start')) {
        errors[`timeline.${index}.start_time`] = `Round cannot start before the hackathon (${formatTime12(timeOf(form, 'start'))})`
      }
      if (round.start_date === form.end_date && timeOf(round, 'start') > timeOf(form, 'end')) {
        errors[`timeline.${index}.start_time`] = `Round cannot start after the hackathon ends (${formatTime12(timeOf(form, 'end'))})`
      }
      if (round.end_date === form.end_date && timeOf(round, 'end') > timeOf(form, 'end')) {
        errors[`timeline.${index}.end_time`] = `Round cannot end after the hackathon (${formatTime12(timeOf(form, 'end'))})`
      }
      if (round.end_date === form.start_date && timeOf(round, 'end') < timeOf(form, 'start')) {
        errors[`timeline.${index}.end_time`] = `Round cannot end before the hackathon starts (${formatTime12(timeOf(form, 'start'))})`
      }
    }
  })

  if (banner && !IMAGE_TYPES.includes(banner.type)) {
    errors.banner = 'Choose a JPEG, PNG, WebP, or GIF image'
  }
  // "Who can join" is edited in the wizard only when creating.
  if (!editing && join) {
    const blocker = registrationBlocker(join, joinOptions.products, joinOptions.campuses)
    if (blocker) errors.eligibility = blocker
    // Shown on the field itself; listed here so the step cannot be passed.
    const maxError = maxRegistrationsError(join)
    if (maxError) errors.max_registrations = maxError
  }
  return errors
}

/**
 * Every required input on the form, as filled / not-filled booleans.
 *
 * Deliberately ignores the optional fields (banner, hackathon URL): counting
 * them would let an untouched form claim progress for work nobody has to do.
 */
function completionChecks(form, { editing = false, initialForm = null } = {}) {
  const checks = SCALAR_FIELDS.map((field) =>
    RICH_TEXT_FIELDS.includes(field)
      ? !guidelineBlank(form[field])
      : Boolean(String(form[field] || '').trim()),
  )

  const needsEvaluatorGuidelines = !editing || guidelineBlank(initialForm?.evaluator_guidelines)
  if (needsEvaluatorGuidelines) {
    checks.push(!guidelineBlank(form.evaluator_guidelines))
  }

  Object.values(form.prizes).forEach((value) => checks.push(Boolean(String(value || '').trim())))
  checks.push(form.theme_ids.length > 0)
  form.timeline.forEach((round) => checks.push(Boolean(String(round.title || '').trim())))

  return checks
}

/**
 * Share of the required form that is actually filled in.
 *
 * This used to be (step + 1) / stepCount, which measured where the user was
 * standing rather than what they had done — a brand-new form opened claiming
 * "20% complete" before a single character was typed.
 */
function completionPercent(form, options) {
  const checks = completionChecks(form, options)
  if (!checks.length) return 0
  return Math.round((checks.filter(Boolean).length / checks.length) * 100)
}

/** Trim and normalise every field to the shape the API expects. */
function cleanForm(form) {
  return {
    ...form,
    name: form.name.trim(),
    description: form.description.trim(),
    hackathon_url: form.hackathon_url.trim(),
    documents_url: form.documents_url.trim(),
    start_time: timeOf(form, 'start'),
    end_time: timeOf(form, 'end'),
    guidelines: form.guidelines.trim(),
    evaluator_guidelines: form.evaluator_guidelines.trim(),

    prizes: Object.fromEntries(
      Object.entries(form.prizes).map(([key, value]) => [key, value.trim()]),
    ),
    timeline: form.timeline.map((round) => ({
      title: round.title.trim(),
      description: round.description.trim() || null,
      start_date: round.start_date || null,
      end_date: round.end_date || null,
      // Always sent: a round without times is stored as the full day.
      start_time: timeOf(round, 'start'),
      end_time: timeOf(round, 'end'),
      evaluation_requirement_id: round.evaluation_requirement_id || null,
      ...teamSizePayload(round),
      working_demo_video_required: round.working_demo_video_required !== false,
      auto_ai_evaluation: round.auto_ai_evaluation === true,
      github_ai_evaluation: round.github_ai_evaluation === true,
    })),
  }
}

/** Body for PATCH /hackathons/drafts/{id} — only this section's own fields. */
function draftPatch(stepKey, form) {
  const cleaned = cleanForm(form)
  return Object.fromEntries(draftStepFields(stepKey).map((field) => [field, cleaned[field]]))
}

/** Which section an error belongs to, by wizard index. */
function errorBelongsToStep(key, step) {
  if (step === 0) return BASICS_FIELDS.includes(key)
  if (step === 1) return GUIDELINE_FIELDS.includes(key)
  if (step === 2) return key === 'theme_ids'
  if (step === 3) return key.startsWith('timeline.')
  if (step === 4) return key.startsWith('prizes.')
  if (step === 5) return key === 'banner'
  if (step === ELIGIBILITY_INDEX) return key === 'eligibility' || key === 'max_registrations'
  return true
}

function validateStep(form, banner, step, options = {}) {
  const allErrors = validate(form, banner, options)
  return Object.fromEntries(
    Object.entries(allErrors).filter(([key]) => errorBelongsToStep(key, step)),
  )
}

/** Error keys about the schedule: date/time order and rounds inside the hackathon. */
function isScheduleErrorKey(key) {
  return /(^|\.)(start_date|end_date|start_time|end_time)$/.test(key)
}

/** First section holding an outstanding error — where publish should land. */
function firstStepWithError(errors) {
  const keys = Object.keys(errors || {})
  if (!keys.length) return -1
  for (let index = 0; index < FORM_STEPS.length; index += 1) {
    if (keys.some((key) => errorBelongsToStep(key, index) && index !== REVIEW_INDEX)) return index
  }
  return -1
}

export default function HackathonForm({
  initialValue,
  onSubmit,
  submitting,
  submitError,
  /** The failed save request, when the parent has it; round errors are read from it. */
  submitErrorCause = null,
  /* Draft mode: the wizard persists each section as it goes and finishes with
     publish, instead of holding everything in memory until one final POST. */
  draftId = '',
  initialStep = '',
  initialCompletedSteps,
  onSaveStep,
  onPublish,
  onDiscard,
}) {
  // Opt out of the React Compiler for this component. The footer's
  // "Save and continue" / "Create hackathon" button occupies the same JSX
  // position across a step change, and this component has enough
  // conditional state (5 steps, dynamic validation) that a memoization
  // mismatch here would let a stale render of that button survive into the
  // next step — silently submitting the form instead of just advancing.
  'use no memo'
  const draftMode = Boolean(draftId)
  const editing = !!initialValue && !draftMode
  const toAdminPath = useAdminPath()
  const initialForm = useMemo(() => createInitialForm(initialValue), [initialValue])
  const [joinForm, setJoinForm] = useState(() => initialJoinForm(initialValue))
  const {
    data: joinOptionsData,
    loading: joinOptionsLoading,
    error: joinOptionsError,
  } = useAsync(() => loadJoinOptions(), { enabled: !editing })
  const joinOptions = joinOptionsData || NO_JOIN_OPTIONS
  const validationOptions = useMemo(
    () => ({ editing, initialForm, join: joinForm, joinOptions }),
    [editing, initialForm, joinForm, joinOptions],
  )
  const missingEvaluatorGuidelines = editing && guidelineBlank(initialForm.evaluator_guidelines)
  const [form, setForm] = useState(initialForm)
  const [banner, setBanner] = useState(null)
  const [errors, setErrors] = useState({})
  const [step, setStep] = useState(() => draftStepIndex(initialStep))
  /** Always-current step for form onSubmit — avoids a race where Enter/submit
   *  fires after a "Save and continue" click has already advanced the step. */
  const stepRef = useRef(draftStepIndex(initialStep))
  const [completedSteps, setCompletedSteps] = useState(() => initialCompletedSteps || [])
  const [savingStep, setSavingStep] = useState(false)
  const [stepError, setStepError] = useState('')
  const [discarding, setDiscarding] = useState(false)
  const {
    data: requirements,
    loading: requirementsLoading,
    error: requirementsError,
  } = useAsync(() => evaluationRequirementsApi.list())
  const {
    data: themes,
    loading: themesLoading,
    error: themesError,
  } = useAsync(() => themesApi.list())

  const setField = (key, value) => {
    setForm((current) => {
      const next = { ...current, [key]: value }
      if (key === 'start_date' || key === 'end_date') {
        next.timeline = clampTimelineDates(next.timeline, next.start_date, next.end_date)
      }
      return next
    })
    setErrors((current) => ({ ...current, [key]: undefined, form: undefined }))
  }

  const update = (key) => (event) => setField(key, event.target.value)

  /** RichTextEditor hands back HTML, not a change event. */
  const updateRichText = (key) => (html) => setField(key, html)

  const updatePrize = (key) => (event) => {
    setForm((current) => ({
      ...current,
      prizes: { ...current.prizes, [key]: event.target.value },
    }))
    setErrors((current) => ({ ...current, [`prizes.${key}`]: undefined, form: undefined }))
  }

  /**
   * Append a round. The button sits below a long list of fields, so adding one
   * silently appended a row far off screen with no sign anything happened —
   * hence the confirmation and the jump to the new row's first field.
   */
  const addRound = () => {
    const nextIndex = form.timeline.length
    pendingRoundFocus.current = nextIndex
    setRoundNotice(`Round ${nextIndex + 1} added.`)
    setForm((current) => ({
      ...current,
      timeline: [...current.timeline, emptyRound()],
    }))
  }

  const [publishing, setPublishing] = useState('')
  const [publishError, setPublishError] = useState('')
  const [roundNotice, setRoundNotice] = useState('')
  /** Index of a just-added round awaiting focus; -1 when there is none. */
  const pendingRoundFocus = useRef(-1)

  // Focus and reveal the round that was just appended, once it is in the DOM.
  // Removing a round also changes the length, but leaves the ref at -1.
  useEffect(() => {
    const index = pendingRoundFocus.current
    if (index < 0) return
    pendingRoundFocus.current = -1
    const field = document.getElementById(`round-title-${index}`)
    if (!field) return
    field.focus({ preventScroll: true })
    field.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [form.timeline.length])

  useEffect(() => {
    if (!roundNotice) return undefined
    const id = setTimeout(() => setRoundNotice(''), 4000)
    return () => clearTimeout(id)
  }, [roundNotice])

  const publishRound = async (index) => {
    if (!initialValue?.id) return
    setPublishing(String(index))
    setPublishError('')
    try {
      const updated = await hackathonsApi.publishRound(initialValue.id, index)
      setForm((current) => ({
        ...current,
        timeline: current.timeline.map((round, roundIndex) =>
          roundIndex === index
            ? {
                ...round,
                published: true,
                round_status: updated?.round_status || round.round_status || 'scheduled',
              }
            : round,
        ),
      }))
    } catch (err) {
      // ALREADY_PUBLISHED / ROUND_ENDED both land here.
      setPublishError(participationErrorMessage(err, 'Could not publish this round.'))
    } finally {
      setPublishing('')
    }
  }

  // Round errors the API returned on the last create/update, by round.
  const serverRoundErrors = roundTeamSizeErrors(submitErrorCause)

  const updateRoundFlag = (index, key) => (event) => {
    const { checked } = event.target
    setForm((current) => ({
      ...current,
      timeline: current.timeline.map((round, roundIndex) =>
        roundIndex === index ? { ...round, [key]: checked } : round,
      ),
    }))
  }

  const updateRound = (index, key) => (event) => {
    setForm((current) => ({
      ...current,
      timeline: current.timeline.map((round, roundIndex) => {
        if (roundIndex !== index) return round
        return normalizeRoundDates(
          { ...round, [key]: event.target.value },
          current.start_date,
          current.end_date,
        )
      }),
    }))
    setErrors((current) => ({
      ...current,
      [`timeline.${index}.${key}`]: undefined,
      form: undefined,
    }))
  }

  /** Apply a change to one round's team-size fields and clear its error. */
  const changeTeamSize = (index, changes) => {
    setForm((current) => ({
      ...current,
      timeline: current.timeline.map((round, roundIndex) =>
        roundIndex === index ? { ...round, ...changes(round) } : round,
      ),
    }))
    setErrors((current) => ({ ...current, [`timeline.${index}.team_size`]: undefined, form: undefined }))
  }

  const updateTeamMode = (index) => (event) => {
    const mode = event.target.value
    changeTeamSize(index, (round) => {
      if (mode === 'single') return { team_size_mode: 'single', min_team_size: '1', max_team_size: '1' }
      if (mode === 'open') return { team_size_mode: 'open', min_team_size: '1', max_team_size: '' }
      // Back into multi: keep a valid range the round already had.
      const kept = round.team_size_mode === 'multi' && !teamSizeError(round)
      return { team_size_mode: 'multi', ...(kept ? {} : DEFAULT_MULTI) }
    })
  }

  /** Raising the minimum past the maximum pulls the maximum up to it. */
  const updateTeamMin = (index) => (event) => {
    const min = event.target.value
    changeTeamSize(index, (round) => ({
      min_team_size: min,
      max_team_size: Number(round.max_team_size) < Number(min) ? min : round.max_team_size,
    }))
  }

  const updateTeamMax = (index) => (event) => {
    const max = event.target.value
    changeTeamSize(index, () => ({ max_team_size: max }))
  }

  const removeRound = (index) => {
    if (!editing && index < REQUIRED_ROUNDS) return
    setForm((current) => ({
      ...current,
      timeline: current.timeline.filter((_, roundIndex) => roundIndex !== index),
    }))
  }

  const canRemoveRound = (index) => editing || index >= REQUIRED_ROUNDS

  const toggleTheme = (themeId) => {
    setForm((current) => ({
      ...current,
      theme_ids: current.theme_ids.includes(themeId)
        ? current.theme_ids.filter((id) => id !== themeId)
        : [...current.theme_ids, themeId],
    }))
    setErrors((current) => ({ ...current, theme_ids: undefined, form: undefined }))
  }

  const moveToStep = (nextStep) => {
    stepRef.current = nextStep
    setStep(nextStep)
    setErrors({})
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const continueToNextStep = async (event) => {
    event?.preventDefault?.()
    event?.stopPropagation?.()
    const current = stepRef.current
    const nextIndex = Math.min(current + 1, REVIEW_INDEX)

    // Editing a live hackathon still gates every section. A draft is allowed to
    // be half-written — it saves whatever is there and lets publish run the
    // strict pass — so blocking here would contradict the whole point of it.
    if (!draftMode) {
      const validation = validateStep(form, banner, current, validationOptions)
      setErrors(validation)
      if (Object.keys(validation).length) return
      moveToStep(nextIndex)
      return
    }

    // A draft may be incomplete, but not contradictory: a schedule that ends
    // before it starts (by date or IST clock) or a round outside the
    // hackathon's window is caught here rather than saved and found at publish.
    const scheduleErrors = Object.fromEntries(
      Object.entries(validateStep(form, banner, current, validationOptions)).filter(([key]) =>
        isScheduleErrorKey(key),
      ),
    )
    if (Object.keys(scheduleErrors).length) {
      setErrors(scheduleErrors)
      return
    }

    const stepKey = FORM_STEPS[current].key
    // The API refuses a limit below 1; the field already says why.
    if (stepKey === 'who_can_join' && maxRegistrationsError(joinForm)) return
    const nextCompleted = withStepCompleted(completedSteps, stepKey)
    setSavingStep(true)
    setStepError('')
    try {
      // "Who can join" keeps its own form state; it is saved like any step.
      await onSaveStep?.({
        stepKey,
        patch:
          stepKey === 'who_can_join'
            ? registrationPayload(joinForm, joinOptions.products, joinOptions.campuses)
            : draftPatch(stepKey, form),
        currentStep: FORM_STEPS[nextIndex].key,
        completedSteps: nextCompleted,
        banner,
      })
      setCompletedSteps(nextCompleted)
      moveToStep(nextIndex)
    } catch (err) {
      setStepError(participationErrorMessage(err, 'Could not save this section. Try again.'))
      setErrors((current) => ({ ...current, ...roundTeamSizeErrors(err) }))
    } finally {
      setSavingStep(false)
    }
  }

  const publishDraft = async (event) => {
    event?.preventDefault?.()
    event?.stopPropagation?.()
    // Check locally first so gaps land as inline field errors on the section
    // that owns them, rather than as one opaque message from the server.
    const validation = validate(form, banner, validationOptions)
    setErrors(validation)
    const incompleteStep = firstStepWithError(validation)
    if (incompleteStep !== -1) {
      setStepError(
        `${FORM_STEPS[incompleteStep].label} is incomplete. Finish it before publishing.`,
      )
      moveToStep(incompleteStep)
      return
    }

    setSavingStep(true)
    setStepError('')
    try {
      await onPublish?.()
    } catch (err) {
      // A campus or batch may have changed since the step was saved.
      const blamed =
        draftErrorStep(err) ||
        (JOIN_ERROR_CODES.includes(participationErrorCode(err)) ? 'who_can_join' : '')
      if (blamed) moveToStep(draftStepIndex(blamed))
      setStepError(participationErrorMessage(err, 'The draft could not be published.'))
      setErrors((current) => ({ ...current, ...roundTeamSizeErrors(err) }))
    } finally {
      setSavingStep(false)
    }
  }

  const discardDraft = async () => {
    setStepError('')
    setDiscarding(true)
    try {
      await onDiscard?.()
    } catch (err) {
      setStepError(err.message || 'Could not discard this draft.')
      setDiscarding(false)
    }
  }

  const submitForm = (event) => {
    event?.preventDefault?.()
    event?.stopPropagation?.()
    if (stepRef.current < FORM_STEPS.length - 1) return
    const validation = validate(form, banner, validationOptions)
    setErrors(validation)
    if (Object.keys(validation).length) return

    const cleaned = cleanForm(form)

    if (!editing) {
      onSubmit({
        ...cleaned,
        hackathon_url: cleaned.hackathon_url || undefined,
        documents_url: cleaned.documents_url || undefined,
        timeline: cleaned.timeline.length ? cleaned.timeline : undefined,
        banner: banner || undefined,
      })
      return
    }

    const changes = {}
    PATCH_SCALAR_FIELDS.forEach((field) => {
      if (cleaned[field] !== initialForm[field]) changes[field] = cleaned[field]
    })
    if (JSON.stringify(cleaned.prizes) !== JSON.stringify(initialForm.prizes)) {
      changes.prizes = cleaned.prizes
    }
    if (JSON.stringify(cleaned.theme_ids) !== JSON.stringify(initialForm.theme_ids)) {
      changes.theme_ids = cleaned.theme_ids
    }
    if (cleaned.hackathon_url !== initialForm.hackathon_url.trim()) {
      changes.hackathon_url = cleaned.hackathon_url
    }
    if (cleaned.documents_url !== initialForm.documents_url.trim()) {
      changes.documents_url = cleaned.documents_url
    }
    const normalizedInitialTimeline = initialForm.timeline.map((round) => ({
      title: round.title.trim(),
      description: round.description.trim() || null,
      start_date: round.start_date || null,
      end_date: round.end_date || null,
      evaluation_requirement_id: round.evaluation_requirement_id || null,
    }))
    if (JSON.stringify(cleaned.timeline) !== JSON.stringify(normalizedInitialTimeline)) {
      changes.timeline = cleaned.timeline
    }
    if (banner) changes.banner = banner

    if (!Object.keys(changes).length) {
      setErrors({ form: 'Make at least one change before saving.' })
      return
    }
    onSubmit(changes)
  }

  /* Enter in a field may submit the form — only advance steps, never create. */
  const handleSubmit = (event) => {
    event.preventDefault()
    if (stepRef.current < FORM_STEPS.length - 1) {
      continueToNextStep(event)
    }
  }

  return (
    <form className="stack-lg" onSubmit={handleSubmit} noValidate>
      {(submitError || errors.form || stepError) && (
        <Alert variant="danger">{submitError || errors.form || stepError}</Alert>
      )}

      <ol className="hackathon-form-stepper" aria-label="Hackathon creation progress">
        {FORM_STEPS.map((item, index) => {
          const completed =
            index < step && !Object.keys(validateStep(form, banner, index, validationOptions)).length
          return (
            <li
              className={`${index === step ? 'is-active' : ''} ${completed ? 'is-complete' : ''}`}
              key={item.label}
            >
              <button
                type="button"
                onClick={() => index <= step && moveToStep(index)}
                disabled={index > step}
                aria-current={index === step ? 'step' : undefined}
              >
                <span>{completed ? <Icon name="check" size={16} /> : <Icon name={item.icon} size={16} />}</span>
                <small>Step {index + 1}</small>
                <strong>{item.label}</strong>
              </button>
            </li>
          )
        })}
      </ol>

      <div className="hackathon-wizard-status">
        <span>{String(step + 1).padStart(2, '0')}</span>
        <div>
          <small>Current section</small>
          <strong>{FORM_STEPS[step].label}</strong>
        </div>
        <em>{completionPercent(form, validationOptions)}% complete</em>
      </div>

      <Card className={`hackathon-form-card ${step !== 0 ? 'wizard-step-hidden' : ''}`}>
        <CardHeader>
          <div className="hackathon-form-heading">
            <span className="hackathon-form-heading__number">01</span>
            <div><h3>Event information</h3><p>Define the hackathon identity and schedule.</p></div>
          </div>
          <span className="hackathon-form-heading__icon"><Icon name="calendar" size={20} /></span>
        </CardHeader>
        <CardBody className="stack-md">
          <Input
            label="Name"
            required
            maxLength={200}
            value={form.name}
            onChange={update('name')}
            error={errors.name}
          />
          <RichTextEditor
            label="Description"
            hint="Shown on the hackathon page. Use the toolbar for bold, colour, size, and bullet, numbered, lettered or Roman lists."
            placeholder="What this hackathon is about, who it is for, what teams will build…"
            required
            maxLength={GUIDELINE_MAX_LENGTH}
            value={form.description}
            onChange={updateRichText('description')}
            error={errors.description}
            minHeight={160}
          />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <DateTimeInputs
              dateLabel="Start date"
              timeLabel="Start time"
              required
              date={form.start_date}
              time={form.start_time}
              onDate={update('start_date')}
              onTime={update('start_time')}
              dateError={errors.start_date}
              timeError={errors.start_time}
            />
            <DateTimeInputs
              dateLabel="End date"
              timeLabel="End time"
              required
              min={form.start_date || undefined}
              date={form.end_date}
              time={form.end_time}
              onDate={update('end_date')}
              onTime={update('end_time')}
              dateError={errors.end_date}
              timeError={errors.end_time}
            />
          </div>
          <p className="text-[12.5px] text-muted">
            Times are IST. Submissions open at the start minute and stay open through the end
            minute.
          </p>
          <Input
            label="Hackathon URL"
            type="url"
            maxLength={2000}
            hint="Optional · Official website"
            placeholder="https://drop.example.com"
            value={form.hackathon_url}
            onChange={update('hackathon_url')}
            error={errors.hackathon_url}
          />
          <Input
            label="Documents link"
            type="url"
            maxLength={2000}
            hint="Optional · Google Docs or Drive link"
            placeholder="https://docs.google.com/..."
            value={form.documents_url}
            onChange={update('documents_url')}
            error={errors.documents_url}
          />
        </CardBody>
      </Card>

      <Card className={`hackathon-form-card ${step !== 1 ? 'wizard-step-hidden' : ''}`}>
        <CardHeader>
          <div className="hackathon-form-heading">
            <span className="hackathon-form-heading__number">02</span>
            <div><h3>Guidelines</h3><p>Tell students how to take part, and evaluators how to judge.</p></div>
          </div>
          <span className="hackathon-form-heading__icon"><Icon name="shield" size={20} /></span>
        </CardHeader>
        <CardBody className="stack-md">
          {missingEvaluatorGuidelines && (
            <Alert variant="warning" title="Evaluator guidelines missing">
              This hackathon was saved before evaluator guidelines existed. Add them below and
              save once so evaluators can review submissions with the right context.
            </Alert>
          )}
          <RichTextEditor
            label="Participation guidelines"
            hint="Shown to students. Use the toolbar for bold, colour, size, and bullet, numbered, lettered or Roman lists."
            placeholder="Round 1: how to take part, what to build, what to submit…"
            required
            maxLength={GUIDELINE_MAX_LENGTH}
            value={form.guidelines}
            onChange={updateRichText('guidelines')}
            error={errors.guidelines}
            minHeight={200}
          />
          <RichTextEditor
            label="Evaluator guidelines"
            hint="Shown to evaluators when they review submissions."
            placeholder="How to score fairly, what to weigh, what to declare…"
            required={!editing || missingEvaluatorGuidelines}
            maxLength={GUIDELINE_MAX_LENGTH}
            value={form.evaluator_guidelines}
            onChange={updateRichText('evaluator_guidelines')}
            error={errors.evaluator_guidelines}
            minHeight={200}
          />
        </CardBody>
      </Card>

      <Card className={`hackathon-form-card ${step !== 4 ? 'wizard-step-hidden' : ''}`}>
        <CardHeader>
          <div className="hackathon-form-heading">
            <span className="hackathon-form-heading__number">05</span>
            <div><h3>Prize structure</h3><p>Showcase the rewards available to the top three teams.</p></div>
          </div>
          <span className="hackathon-form-heading__icon"><Icon name="gift" size={20} /></span>
        </CardHeader>
        <CardBody className="grid grid-3">
          <Input
            label="Winner"
            placeholder="₹1,00,000"
            required
            maxLength={500}
            value={form.prizes.winner}
            onChange={updatePrize('winner')}
            error={errors['prizes.winner']}
          />
          <Input
            label="First runner-up"
            placeholder="₹50,000"
            required
            maxLength={500}
            value={form.prizes.first_runner_up}
            onChange={updatePrize('first_runner_up')}
            error={errors['prizes.first_runner_up']}
          />
          <Input
            label="Second runner-up"
            placeholder="₹25,000"
            required
            maxLength={500}
            value={form.prizes.second_runner_up}
            onChange={updatePrize('second_runner_up')}
            error={errors['prizes.second_runner_up']}
          />
        </CardBody>
      </Card>

      <Card className={`hackathon-form-card ${step !== 2 ? 'wizard-step-hidden' : ''}`}>
        <CardHeader>
          <div className="hackathon-form-heading">
            <span className="hackathon-form-heading__number">03</span>
            <div><h3>Released themes</h3><p>Select the themes students can choose for this hackathon.</p></div>
          </div>
          <span className="hackathon-form-heading__icon"><Icon name="sparkles" size={20} /></span>
        </CardHeader>
        <CardBody className="stack-md">
          {themesLoading ? (
            <p className="text-sm text-muted">Loading themes…</p>
          ) : themesError ? (
            <Alert variant="danger">Themes could not be loaded: {themesError.message}</Alert>
          ) : themes?.length ? (
            <div className="hackathon-theme-picker">
              {themes.map((theme) => {
                const selected = form.theme_ids.includes(theme.id)
                return (
                  <label className={`hackathon-theme-option ${selected ? 'is-selected' : ''}`} key={theme.id}>
                    <input type="checkbox" checked={selected} onChange={() => toggleTheme(theme.id)} />
                    <span><Icon name={selected ? 'checkCircle' : 'sparkles'} size={19} /></span>
                    <div><strong>{theme.name}</strong></div>
                  </label>
                )
              })}
            </div>
          ) : (
            <Alert variant="warning">Create themes from the Admin Themes screen before publishing this hackathon.</Alert>
          )}
          {errors.theme_ids && <span className="field__error">{errors.theme_ids}</span>}
        </CardBody>
      </Card>

      <Card className={`hackathon-form-card ${step !== 3 ? 'wizard-step-hidden' : ''}`}>
        <CardHeader>
          <div className="hackathon-form-heading">
            <span className="hackathon-form-heading__number">04</span>
            <div>
              <h3>Competition timeline</h3>
              <p>
                {editing
                  ? 'Add each round or milestone in chronological order.'
                  : 'Configure two competition rounds (required).'}
                {form.start_date && form.end_date
                  ? ` Round dates must fall between ${form.start_date} and ${form.end_date}.`
                  : ' Set hackathon dates in step 1 first.'}
              </p>
            </div>
          </div>
        </CardHeader>
        <CardBody className="stack-md">
          {publishError && <Alert variant="danger">{publishError}</Alert>}
          {form.timeline.length ? (
            form.timeline.map((round, index) => (
              <div className="timeline-round-editor" key={index}>
                <div className="row-between">
                  <span className="flex flex-wrap items-center gap-2">
                    <strong>Round {index + 1}</strong>
                    {/* Publish state only exists for a saved hackathon. */}
                    {editing && (
                      <span className={`${BADGE} ${roundStatusBadge(round).tone}`}>
                        {round.published ? roundStatusBadge(round).label : 'Draft'}
                      </span>
                    )}
                    {editing && !round.published && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={publishing === String(index)}
                        onClick={() => publishRound(index)}
                      >
                        Publish
                      </Button>
                    )}
                  </span>
                  {canRemoveRound(index) ? (
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => removeRound(index)}
                      aria-label={`Remove round ${index + 1}`}
                    >
                      <Icon name="trash" size={18} />
                    </button>
                  ) : null}
                </div>
                <Input
                  id={`round-title-${index}`}
                  label="Title"
                  required
                  maxLength={100}
                  value={round.title}
                  onChange={updateRound(index, 'title')}
                  error={errors[`timeline.${index}.title`]}
                />
                <Textarea
                  label="Description"
                  maxLength={2000}
                  value={round.description}
                  onChange={updateRound(index, 'description')}
                />
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <DateTimeInputs
                    dateLabel="Start date"
                    timeLabel="Start time"
                    min={form.start_date || undefined}
                    max={
                      round.end_date && form.end_date
                        ? round.end_date < form.end_date
                          ? round.end_date
                          : form.end_date
                        : form.end_date || undefined
                    }
                    date={round.start_date}
                    time={round.start_time}
                    onDate={updateRound(index, 'start_date')}
                    onTime={updateRound(index, 'start_time')}
                    dateError={errors[`timeline.${index}.start_date`]}
                    timeError={errors[`timeline.${index}.start_time`]}
                    disabled={!form.start_date || !form.end_date}
                    dateHint={
                      form.start_date && form.end_date
                        ? `Within ${form.start_date} – ${form.end_date}`
                        : 'Complete step 1 dates first'
                    }
                  />
                  <DateTimeInputs
                    dateLabel="End date"
                    timeLabel="End time"
                    min={round.start_date || form.start_date || undefined}
                    max={form.end_date || undefined}
                    date={round.end_date}
                    time={round.end_time}
                    onDate={updateRound(index, 'end_date')}
                    onTime={updateRound(index, 'end_time')}
                    dateError={errors[`timeline.${index}.end_date`]}
                    timeError={errors[`timeline.${index}.end_time`]}
                    disabled={!form.start_date || !form.end_date}
                    dateHint={
                      form.start_date && form.end_date
                        ? `Within ${form.start_date} – ${form.end_date}`
                        : 'Complete step 1 dates first'
                    }
                  />
                </div>
                <Select
                  label="Evaluation requirement"
                  value={round.evaluation_requirement_id}
                  onChange={updateRound(index, 'evaluation_requirement_id')}
                  hint={
                    requirementsError
                      ? 'Requirements could not be loaded. You can save this round without one.'
                      : 'Optional. Students will use this field set for the round.'
                  }
                  disabled={requirementsLoading}
                >
                  <option value="">
                    {requirementsLoading ? 'Loading requirements…' : 'No requirement'}
                  </option>
                  {(requirements || []).map((requirement) => (
                    <option value={requirement.id} key={requirement.id}>
                      {requirement.name} ({requirement.fields?.length || 0} fields)
                    </option>
                  ))}
                </Select>

                {/* Per-round participation and evaluation settings. These used
                    to be hackathon-wide; each round now carries its own. */}
                <div>
                  <div
                    className={`grid grid-cols-1 gap-3 ${
                      round.team_size_mode === 'multi' ? 'md:grid-cols-3' : ''
                    }`}
                  >
                    <Select
                      label="Team size"
                      value={round.team_size_mode}
                      onChange={updateTeamMode(index)}
                    >
                      {TEAM_SIZE_MODES.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                    {round.team_size_mode === 'multi' && (
                      <>
                        <Select
                          label="Minimum participants"
                          value={round.min_team_size}
                          onChange={updateTeamMin(index)}
                        >
                          {TEAM_SIZES.map((size) => (
                            <option key={size} value={String(size)}>
                              {size}
                            </option>
                          ))}
                        </Select>
                        <Select
                          label="Maximum participants"
                          value={round.max_team_size}
                          onChange={updateTeamMax(index)}
                        >
                          {TEAM_SIZES.filter((size) => size >= Number(round.min_team_size || TEAM_MIN)).map(
                            (size) => (
                              <option key={size} value={String(size)}>
                                {size}
                              </option>
                            ),
                          )}
                        </Select>
                      </>
                    )}
                  </div>
                  {errors[`timeline.${index}.team_size`] ||
                  serverRoundErrors[`timeline.${index}.team_size`] ? (
                    <span className="field__error" role="alert">
                      {errors[`timeline.${index}.team_size`] ||
                        serverRoundErrors[`timeline.${index}.team_size`]}
                    </span>
                  ) : (
                    <span className="field__hint">{teamSizeHint(round)}</span>
                  )}
                </div>

                <label className="hackathon-video-toggle">
                  <input
                    type="checkbox"
                    checked={round.working_demo_video_required !== false}
                    onChange={updateRoundFlag(index, 'working_demo_video_required')}
                  />
                  <span>
                    <strong>Working demo video required</strong>
                    <small>
                      When enabled, students must record or upload a demo. Turn off to allow
                      text-only submissions.
                    </small>
                  </span>
                </label>

                <label className="hackathon-video-toggle">
                  <input
                    type="checkbox"
                    checked={round.auto_ai_evaluation === true}
                    onChange={updateRoundFlag(index, 'auto_ai_evaluation')}
                  />
                  <span>
                    <strong>Auto AI evaluation on assign</strong>
                    <small>
                      When enabled, AI analysis starts automatically after assignment. When off,
                      evaluators trigger AI Evaluation manually.
                    </small>
                  </span>
                </label>

                <label className="hackathon-video-toggle">
                  <input
                    type="checkbox"
                    checked={round.github_ai_evaluation === true}
                    onChange={updateRoundFlag(index, 'github_ai_evaluation')}
                  />
                  <span>
                    <strong>AI GitHub analysis</strong>
                    <small>
                      When enabled, evaluators can analyse the submitted repository with AI and
                      pre-fill the GitHub scorecard metric. Independent of video AI evaluation.
                    </small>
                  </span>
                </label>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted">No timeline rounds added.</p>
          )}

          {/* Below the rounds, not in the header: you add a round after reading
              the ones already there. */}
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-hairline pt-4">
            {roundNotice && (
              <span
                className="flex items-center gap-1.5 text-sm font-medium text-emerald-600"
                role="status"
              >
                <Icon name="checkCircle" size={15} />
                {roundNotice}
              </span>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={addRound}
              leftIcon={<Icon name="plus" size={16} />}
            >
              Add round
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card className={`hackathon-form-card ${step !== 5 ? 'wizard-step-hidden' : ''}`}>
        <CardHeader>
          <div className="hackathon-form-heading">
            <span className="hackathon-form-heading__number">06</span>
            <div><h3>Event banner</h3><p>Add a high-quality visual for cards and the event header.</p></div>
          </div>
          <span className="hackathon-form-heading__icon"><Icon name="image" size={20} /></span>
        </CardHeader>
        <CardBody className="stack-md">
          {initialValue?.banner_url && !banner && (
            <img
              className="hackathon-banner-preview"
              src={initialValue.banner_url}
              alt={`${initialValue.name} banner`}
            />
          )}
          <div className="grid grid-2 hackathon-banner-fields">
            <div className="field">
              <label className="label" htmlFor="hackathon-banner">Banner image</label>
              <input
                id="hackathon-banner"
                className={`input ${errors.banner ? 'input--error' : ''}`}
                type="file"
                accept={IMAGE_TYPES.join(',')}
                onChange={(event) => {
                  const file = event.target.files?.[0] || null
                  setBanner(file)
                  setErrors((current) => ({ ...current, banner: undefined, form: undefined }))
                }}
              />
              {errors.banner ? (
                <span className="field__error">{errors.banner}</span>
              ) : (
                <span className="field__hint">
                  {editing ? 'Choose a new image only to replace the current banner.' : 'Optional · JPEG, PNG, WebP, or GIF.'}
                </span>
              )}
            </div>
          </div>
          {banner && (
            <div className="selected-file-row">
              <span><Icon name="checkCircle" size={18} /></span>
              <div><strong>{banner.name}</strong><small>Ready to upload</small></div>
            </div>
          )}
        </CardBody>
      </Card>

      <Card className={`hackathon-form-card ${step !== ELIGIBILITY_INDEX ? 'wizard-step-hidden' : ''}`}>
        <CardHeader>
          <div className="hackathon-form-heading">
            <span className="hackathon-form-heading__number">07</span>
            <div><h3>Who can join</h3><p>Choose the products, and who can register.</p></div>
          </div>
          <span className="hackathon-form-heading__icon"><Icon name="users" size={20} /></span>
        </CardHeader>
        <CardBody className="stack-md">
          {editing ? (
            <Alert variant="info">
              Change products and registration in{' '}
              <Link
                to={toAdminPath(`/admin/hackathons/${initialValue.id}/settings`)}
                className="font-medium underline"
              >
                Settings → Registration
              </Link>
              .
            </Alert>
          ) : joinOptionsLoading && !joinOptionsData ? (
            <p className="text-sm text-muted">Loading products and campuses…</p>
          ) : joinOptionsError ? (
            <Alert variant="danger">
              Products and campuses could not be loaded: {joinOptionsError.message}
            </Alert>
          ) : (
            <RegistrationEligibilityFields
              form={joinForm}
              onChange={(next) => {
                setJoinForm(next)
                setErrors((current) => ({ ...current, eligibility: undefined, form: undefined }))
              }}
              products={joinOptions.products}
              campuses={joinOptions.campuses}
            />
          )}
          {errors.eligibility && (
            <span className="field__error" role="alert">{errors.eligibility}</span>
          )}
        </CardBody>
      </Card>

      <Card className={`hackathon-form-card ${step !== REVIEW_INDEX ? 'wizard-step-hidden' : ''}`}>
        <CardHeader>
          <div className="hackathon-form-heading">
            <span className="hackathon-form-heading__number">08</span>
            <div><h3>Review and publish</h3><p>Check every section, then publish the hackathon.</p></div>
          </div>
          <span className="hackathon-form-heading__icon"><Icon name="checkCircle" size={20} /></span>
        </CardHeader>
        <CardBody className="stack-md">
          <ul className="draft-review-list">
            {FORM_STEPS.slice(0, REVIEW_INDEX).map((item, index) => {
              const missing = Object.keys(validateStep(form, banner, index, validationOptions))
              return (
                <li className={`draft-review-row ${missing.length ? 'is-missing' : ''}`} key={item.key}>
                  <span className="draft-review-row__icon">
                    <Icon name={missing.length ? 'alert' : 'checkCircle'} size={18} />
                  </span>
                  <div className="draft-review-row__copy">
                    <strong>{item.label}</strong>
                    <small>
                      {missing.length
                        ? `${missing.length} field${missing.length === 1 ? '' : 's'} still needed`
                        : item.blurb}
                    </small>
                  </div>
                  <button type="button" onClick={() => moveToStep(index)}>
                    Edit
                  </button>
                </li>
              )
            })}
          </ul>
        </CardBody>
      </Card>

      <div className="hackathon-form-actions">
        {step > 0 ? (
          <Button
            variant="ghost"
            onClick={() => moveToStep(step - 1)}
            leftIcon={<Icon name="arrowLeft" size={17} />}
          >
            Back
          </Button>
        ) : (
          <p>
            <Icon name="shield" size={17} />
            {draftMode ? 'Saved as a draft as you go.' : 'Complete each section to continue.'}
          </p>
        )}
        <div className="hackathon-form-actions__buttons">
          {draftMode && (
            <Button variant="ghost" onClick={discardDraft} loading={discarding}>
              Discard draft
            </Button>
          )}
          {/* Keep both footer buttons mounted; hide the inactive one. Swapping a
              single button in/out let production form.submit fire after the step
              advanced, which hit onSubmit → create on the banner step. */}
          <Button
            key="wizard-next"
            type="button"
            variant="accent"
            size="lg"
            className={step < REVIEW_INDEX ? '' : 'hidden'}
            aria-hidden={step >= REVIEW_INDEX}
            tabIndex={step < REVIEW_INDEX ? 0 : -1}
            loading={savingStep}
            onClick={continueToNextStep}
            rightIcon={<Icon name="arrowRight" size={17} />}
          >
            Save and continue
          </Button>
          <Button
            key="wizard-submit"
            type="button"
            variant="accent"
            size="lg"
            className={step >= REVIEW_INDEX ? '' : 'hidden'}
            aria-hidden={step < REVIEW_INDEX}
            tabIndex={step >= REVIEW_INDEX ? 0 : -1}
            loading={submitting || savingStep}
            onClick={draftMode ? publishDraft : submitForm}
          >
            {draftMode ? 'Publish hackathon' : editing ? 'Save changes' : 'Create hackathon'}
          </Button>
        </div>
      </div>
    </form>
  )
}
