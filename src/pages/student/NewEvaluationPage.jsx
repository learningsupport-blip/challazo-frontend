import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { evaluationApi } from '../../api/evaluation'
import { hackathonsApi } from '../../api/hackathons'
import ParticipationPanel from '../../components/hackathons/ParticipationPanel'
import { participationErrorMessage } from '../../components/hackathons/errorCodes'
import { isSubmissionLimitReached } from '../../components/hackathons/roundStatus'
import { useAsync } from '../../hooks/useAsync'
import { queryKeys } from '../../lib/queryKeys'
import { invalidateQueries } from '../../lib/queryCache'
import { formatFileSize } from '../../utils/format'
import {
  LINKEDIN_URL_ERROR,
  LINKEDIN_URL_HINT,
  isLinkedinPostUrl,
} from '../../utils/linkedin'
import Card, { CardBody, CardHeader } from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import { buttonClass } from '../../components/ui/uiClasses'
import Icon from '../../components/ui/Icon'
import Alert from '../../components/ui/Alert'
import Input, { Select, Textarea } from '../../components/ui/Input'
import { LoadingBlock } from '../../components/ui/Spinner'
import ScreenRecorder from '../../components/evaluation/ScreenRecorder'
import { EYEBROW, WRAP_APP } from '../../components/drop/theme'
import { captureError, trackEvent } from '../../lib/logrocket'

const ALL_STEPS = [
  { id: 'requirements', label: 'Requirements', short: 'Details' },
  { id: 'demo', label: 'Working demo', short: 'Demo' },
  { id: 'review', label: 'Review video', short: 'Review' },
  { id: 'submit', label: 'Submit', short: 'Submit' },
]

/**
 * Uploading a ready-made video is switched off for now: every demo must be
 * recorded in the browser. Set back to true to offer "Upload video" again.
 */
const VIDEO_UPLOAD_ENABLED = false

const DEFAULT_VIDEO_ACCEPT = 'video/webm,video/mp4,video/quicktime,.webm,.mp4,.mov'
const DEFAULT_MAX_VIDEO_BYTES = 500 * 1024 * 1024
const DEFAULT_VIDEO_MIME_TYPES = ['video/webm', 'video/mp4', 'video/quicktime']
const DEFAULT_VIDEO_EXTENSIONS = ['.webm', '.mp4', '.mov']

const UPLOAD_PHASE = {
  preparing: {
    label: 'Preparing secure upload…',
    detail: 'Creating a temporary upload link for your recording.',
  },
  uploading: {
    label: 'Uploading video…',
    detail: 'Your recording is uploading directly to secure cloud storage. Keep this page open.',
  },
  finalizing: {
    label: 'Recording submission…',
    detail: 'The video is uploaded. We are saving your project details now.',
  },
}

function Stepper({ current, steps }) {
  return (
    <ol className="submission-stepper" aria-label="Submission progress">
      {steps.map((step, index) => {
        const done = index < current
        return (
          <li
            className={`${index === current ? 'is-active' : ''} ${done ? 'is-done' : ''}`}
            key={step.id}
            aria-current={index === current ? 'step' : undefined}
          >
            <span className="submission-stepper__number">
              {done ? <Icon name="check" size={16} /> : index + 1}
            </span>
            <span>
              <small>Step {index + 1}</small>
              <strong className="submission-stepper__full">{step.label}</strong>
              <strong className="submission-stepper__short">{step.short}</strong>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function fieldValueIsEmpty(value) {
  if (value instanceof File) return !value.size
  return !String(value ?? '').trim()
}

function validateRequirement(requirement, answers) {
  const errors = {}
  ;(requirement?.fields || []).forEach((field) => {
    const value = answers[field.key]
    if (field.is_required && fieldValueIsEmpty(value)) {
      errors[field.key] = `${field.label} is required.`
      return
    }
    if (field.field_type === 'url' && !fieldValueIsEmpty(value)) {
      try {
        const url = new URL(String(value))
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Unsupported protocol')
      } catch {
        errors[field.key] = 'Enter a complete URL beginning with http:// or https://.'
      }
    }
    if (
      field.field_type === 'linkedin_url' &&
      !fieldValueIsEmpty(value) &&
      !isLinkedinPostUrl(value)
    ) {
      errors[field.key] = LINKEDIN_URL_ERROR
    }
  })
  return errors
}

function serializeAnswers(requirement, answers) {
  return Object.fromEntries(
    (requirement?.fields || []).map((field) => {
      const value = answers[field.key]
      return [field.key, value instanceof File ? value.name : String(value ?? '').trim()]
    }),
  )
}

const CORE_REQUIREMENT_KEYS = new Set([
  'problem_statement',
  'solution_description',
  'mvp_link',
  'github_link',
  'project_github_link',
])

const MVP_FIELD_KEYS = ['mvp_link']
const GITHUB_FIELD_KEYS = ['project_github_link', 'github_link']

function firstAnswer(serialized, candidates) {
  for (const key of candidates) {
    const value = String(serialized?.[key] || '').trim()
    if (value) return value
  }
  return null
}

function buildLegacyDetails(requirement, answers) {
  const serialized = serializeAnswers(requirement, answers)
  const responsesTitle = `Submission responses for ${requirement?.name || 'evaluation requirement'}`
  // LinkedIn links have their own block for admins and evaluators, so they
  // stay out of the text (they are still in field_answers).
  const textFields = (requirement?.fields || []).filter(
    (field) => field.field_type !== 'linkedin_url',
  )
  const otherFields = textFields.filter(
    (field) => !CORE_REQUIREMENT_KEYS.has(String(field?.key || '').trim().toLowerCase()),
  )
  const additional = otherFields
    .map((field) => `${field.label}: ${serialized[field.key] || 'Not provided'}`)
    .join('\n')

  const fallbackSummary = textFields
    .map((field) => `${field.label}: ${serialized[field.key] || 'Not provided'}`)
    .join('\n')

  return {
    problem_statement: serialized.problem_statement || responsesTitle,
    solution_description: [
      // The backend needs some text: the title when nothing else is left.
      serialized.solution_description || fallbackSummary || responsesTitle,
      additional && serialized.solution_description
        ? `Additional requirement responses:\n${additional}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 5000),
    mvp_link: firstAnswer(serialized, MVP_FIELD_KEYS),
    github_link: firstAnswer(serialized, GITHUB_FIELD_KEYS),
    field_answers: serialized,
  }
}

function roundIndexOf(round, fallback) {
  return Number.isInteger(round?.round_index) ? round.round_index : fallback
}

function findTimelineRound(hackathon, roundIndex) {
  const timeline = hackathon?.timeline || []
  return (
    timeline.find((round, index) => roundIndexOf(round, index) === roundIndex) || null
  )
}

function isVideoRequired(hackathon, roundIndex, participation) {
  if (participation && typeof participation.working_demo_video_required === 'boolean') {
    return participation.working_demo_video_required
  }
  const round = findTimelineRound(hackathon, roundIndex)
  if (round && typeof round.working_demo_video_required === 'boolean') {
    return round.working_demo_video_required
  }
  // Legacy hackathons carry the flag at the top level only.
  return hackathon?.working_demo_video_required !== false
}

function RequirementField({ field, value, error, disabled, onChange }) {
  const linkedin = field.field_type === 'linkedin_url'
  const common = {
    label: field.label,
    required: field.is_required,
    disabled,
    error,
    hint: field.description || (linkedin ? LINKEDIN_URL_HINT : undefined),
  }

  if (field.field_type === 'textarea') {
    return (
      <Textarea
        {...common}
        rows={5}
        maxLength={5000}
        placeholder={field.placeholder || undefined}
        value={value || ''}
        onChange={(event) => onChange(event.target.value)}
      />
    )
  }

  if (field.field_type === 'file') {
    return (
      <div className="field">
        <label className="label">
          {field.label}{field.is_required && <span className="req">*</span>}
        </label>
        <label className={`submission-file-field ${error ? 'is-error' : ''}`}>
          <Icon name="upload" size={20} />
          <span>
            <strong>{value instanceof File ? value.name : 'Choose a file'}</strong>
            <small>
              {value instanceof File
                ? formatFileSize(value.size)
                : field.placeholder || 'Select the requested supporting file'}
            </small>
          </span>
          <input
            type="file"
            disabled={disabled}
            onChange={(event) => onChange(event.target.files?.[0] || null)}
          />
        </label>
        {error ? (
          <span className="field__error">{error}</span>
        ) : (
          field.description && <span className="field__hint">{field.description}</span>
        )}
      </div>
    )
  }

  const type = linkedin
    ? 'url'
    : ['url', 'number', 'date'].includes(field.field_type)
      ? field.field_type
      : 'text'
  return (
    <Input
      {...common}
      type={type}
      maxLength={type === 'text' || type === 'url' ? 5000 : undefined}
      placeholder={field.placeholder || undefined}
      value={value || ''}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

export default function NewEvaluationPage() {
  const navigate = useNavigate()
  const {
    data: hackathons,
    loading: hackathonsLoading,
    error: hackathonsError,
    reload: reloadHackathons,
  } = useAsync(
    (opts) => hackathonsApi.list(opts),
    { key: queryKeys.hackathons, staleTime: 60_000 },
  )
  const {
    data: videoMeta,
    error: videoMetaError,
  } = useAsync(
    (opts) => evaluationApi.getAcceptedVideoTypes(opts),
    { key: queryKeys.acceptedVideoTypes, staleTime: 5 * 60_000 },
  )

  // Enrollment gate: the backend decides whether this student may submit for
  // the selected hackathon (solo enrolled, or the team's leader).
  const [canSubmitHackathon, setCanSubmitHackathon] = useState(false)
  const [participation, setParticipation] = useState(null)
  // Round the student launched from (RoundParticipation passes it in state).
  const location = useLocation()
  const [roundIndex, setRoundIndex] = useState(() => Number(location.state?.roundIndex) || 0)
  const [selectedThemeId, setSelectedThemeId] = useState('')
  const [answers, setAnswers] = useState({})
  const [answerErrors, setAnswerErrors] = useState({})
  const [file, setFile] = useState(null)
  const [videoSource, setVideoSource] = useState(null)
  const [demoPreviewUrl, setDemoPreviewUrl] = useState('')
  const [step, setStep] = useState(0)
  const [phase, setPhase] = useState('idle')
  const [uploadPercent, setUploadPercent] = useState(0)
  const [submittedSession, setSubmittedSession] = useState(null)
  const [error, setError] = useState('')
  const previewUrlRef = useRef('')

  useEffect(
    () => () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    },
    [],
  )

  // The hackathon the student came from: its round's Submit button passes the
  // id in router state (kept across a reload). There is no picker; without
  // it the page points back to the hackathon list.
  const requestedHackathonId = location.state?.hackathonId || ''
  const activeHackathon = useMemo(
    () =>
      (requestedHackathonId &&
        hackathons?.find((hackathon) => hackathon.id === requestedHackathonId)) ||
      null,
    [hackathons, requestedHackathonId],
  )
  const activeTheme = useMemo(
    () =>
      activeHackathon?.themes?.find((theme) => theme.id === selectedThemeId) ||
      activeHackathon?.themes?.[0] ||
      null,
    [activeHackathon, selectedThemeId],
  )
  const activeRound = useMemo(
    () => findTimelineRound(activeHackathon, roundIndex) || activeHackathon?.timeline?.[0] || null,
    [activeHackathon, roundIndex],
  )
  const activeRequirement = activeRound?.evaluation_requirement || null
  const videoRequired = isVideoRequired(activeHackathon, roundIndex, participation)

  useEffect(() => {
    const timeline = activeHackathon?.timeline || []
    if (!timeline.length) return
    const keys = timeline.map((round, index) => roundIndexOf(round, index))
    if (!keys.includes(roundIndex)) setRoundIndex(keys[0])
  }, [activeHackathon, roundIndex])

  useEffect(() => {
    setAnswers({})
    setAnswerErrors({})
  }, [activeRequirement?.id])
  const steps = useMemo(
    () =>
      videoRequired
        ? ALL_STEPS
        : ALL_STEPS.filter((item) => item.id === 'requirements' || item.id === 'submit'),
    [videoRequired],
  )
  const safeStep = Math.min(step, Math.max(steps.length - 1, 0))
  const currentStage = steps[safeStep]?.id || 'requirements'

  const busy = phase !== 'idle'
  const videoAccept =
    videoMeta?.file_input_accept ||
    videoMeta?.accept ||
    DEFAULT_VIDEO_ACCEPT
  const maxVideoBytes =
    Number(videoMeta?.max_upload_bytes) || DEFAULT_MAX_VIDEO_BYTES
  const rawMimeTypes =
    videoMeta?.mime_types ||
    videoMeta?.accepted_mime_types ||
    videoMeta?.accepted_content_types ||
    DEFAULT_VIDEO_MIME_TYPES
  const rawExtensions =
    videoMeta?.extensions ||
    videoMeta?.accepted_extensions ||
    videoMeta?.file_extensions ||
    DEFAULT_VIDEO_EXTENSIONS
  const acceptedMimeTypes = Array.isArray(rawMimeTypes)
    ? rawMimeTypes
    : String(rawMimeTypes).split(',').map((value) => value.trim()).filter(Boolean)
  const acceptedExtensions = Array.isArray(rawExtensions)
    ? rawExtensions
    : String(rawExtensions).split(',').map((value) => value.trim()).filter(Boolean)

  const setDemoFile = (nextFile, source) => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    const nextUrl = nextFile ? URL.createObjectURL(nextFile) : ''
    previewUrlRef.current = nextUrl
    setDemoPreviewUrl(nextUrl)
    setFile(nextFile)
    setVideoSource(source)
    setSubmittedSession(null)
    setError('')
  }

  const chooseVideoSource = (source) => {
    if (source === 'uploaded' && !VIDEO_UPLOAD_ENABLED) return
    if (videoSource !== source) setDemoFile(null, source)
    else setVideoSource(source)
  }

  const updateAnswer = (key, value) => {
    setAnswers((current) => ({ ...current, [key]: value }))
    setAnswerErrors((current) => ({ ...current, [key]: undefined }))
    setError('')
  }

  const completeRequirements = () => {
    if (!activeRequirement) {
      setError('No evaluation requirement is available for this submission.')
      return
    }
    if (!activeHackathon) {
      setError('Choose a hackathon before continuing.')
      return
    }
    if (!activeTheme) {
      setError('Choose a released theme before continuing.')
      return
    }
    if (!canSubmitHackathon) {
      setError('Complete the participation step for this hackathon before continuing.')
      return
    }
    if (participation && participation.can_continue_to_demo === false) {
      setError(participation.block_reason || 'You cannot submit for this round yet.')
      return
    }
    const validation = validateRequirement(activeRequirement, answers)
    setAnswerErrors(validation)
    if (Object.keys(validation).length) {
      setError('Complete the required fields before continuing.')
      return
    }
    setError('')
    setStep(1)
  }

  const handleRecordingChange = (recordedFile) => {
    if (recordedFile) {
      if (recordedFile.size > maxVideoBytes) {
        setDemoFile(null, 'recorded')
        setError(
          `The recording is larger than ${formatFileSize(maxVideoBytes)}. Please record a shorter demo or upload a smaller video.`,
        )
        return
      }
      setDemoFile(recordedFile, 'recorded')
    } else if (videoSource === 'recorded') {
      setDemoFile(null, 'recorded')
    }
  }

  const handleVideoFilePicked = (event) => {
    const pickedFile = event.target.files?.[0]
    event.target.value = ''
    if (!pickedFile || !VIDEO_UPLOAD_ENABLED) return

    const extension = pickedFile.name.includes('.')
      ? `.${pickedFile.name.split('.').pop().toLowerCase()}`
      : ''
    const normalizedMimeTypes = acceptedMimeTypes.map((value) =>
      String(value).toLowerCase().split(';')[0],
    )
    const normalizedExtensions = acceptedExtensions.map((value) =>
      String(value).toLowerCase().startsWith('.')
        ? String(value).toLowerCase()
        : `.${String(value).toLowerCase()}`,
    )

    if (!pickedFile.size) {
      setError('The selected video is empty. Choose another recording.')
      return
    }
    if (pickedFile.size > maxVideoBytes) {
      setError(
        `Choose a video smaller than ${formatFileSize(maxVideoBytes)}. The selected file is ${formatFileSize(pickedFile.size)}.`,
      )
      return
    }
    if (
      pickedFile.type &&
      normalizedMimeTypes.length &&
      !normalizedMimeTypes.includes(pickedFile.type.toLowerCase().split(';')[0])
    ) {
      setError('This video format is not supported. Choose one of the accepted video types.')
      return
    }
    if (
      !pickedFile.type &&
      normalizedExtensions.length &&
      !normalizedExtensions.includes(extension)
    ) {
      setError('This video file extension is not supported.')
      return
    }

    setDemoFile(pickedFile, 'uploaded')
  }

  const continueToUpload = () => {
    if (!file) {
      setError('Record your working demo before continuing.')
      return
    }
    setError('')
    setStep(steps.findIndex((item) => item.id === 'review'))
  }

  const continueToSubmit = () => {
    if (videoRequired && !file) {
      setError('Record your working demo before continuing.')
      return
    }
    setError('')
    setStep(steps.findIndex((item) => item.id === 'submit'))
  }

  const handleSubmit = async () => {
    if (!activeRequirement) return
    if (videoRequired && (!file || !videoSource)) {
      setError('Record or upload your working demo before submitting.')
      return
    }
    setError('')
    try {
      setUploadPercent(0)
      setPhase(file ? 'preparing' : 'finalizing')
      const legacy = buildLegacyDetails(activeRequirement, answers)
      const submitted = await evaluationApi.createSubmission(file, {
        ...legacy,
        hackathon_id: activeHackathon.id,
        round_index: roundIndex,
        theme_id: activeTheme.id,
        video_source: file ? videoSource : null,
        field_answers: legacy.field_answers,
      }, {
        onStageChange: setPhase,
        onUploadProgress: setUploadPercent,
      })
      invalidateQueries(queryKeys.submissionsMine)
      trackEvent('Submission Submitted', {
        hackathonId: String(activeHackathon.id),
        roundIndex: Number(roundIndex) || 0,
      })
      setSubmittedSession(submitted)
    } catch (submitError) {
      // NOT_ENROLLED / LEADER_ONLY come back here if enrollment lapsed between
      // the gate and the POST; participationErrorMessage falls through to the
      // generic message for everything else.
      setError(
        participationErrorMessage(
          submitError,
          'Your submission could not be recorded. Please try again.',
        ),
      )
      // A refusal the API explained (4xx) is expected; a crash, a 5xx or a
      // failed upload is worth a look in the recording.
      if (!(submitError?.status >= 400 && submitError?.status < 500)) {
        captureError(submitError, {
          tags: { area: 'submission' },
          extra: { hackathonId: String(activeHackathon?.id || ''), roundIndex: Number(roundIndex) || 0 },
        })
      }
    } finally {
      setPhase('idle')
      setUploadPercent(0)
    }
  }

  if (submittedSession) {
    return (
      <div className={`${WRAP_APP} page`}>
        <Card className="student-submit-success">
          <CardBody>
            <span className="student-submit-success__icon">
              <Icon name="check" size={30} />
            </span>
            <div className={EYEBROW}>Submission recorded</div>
            <h1>Thank you for submitting</h1>
            <p>
              {submittedSession.message ||
                'Your submission has been recorded successfully. You will receive the evaluation result once the hackathon ends and the report is published by the admin.'}
            </p>
            <div className="student-submit-success__status">
              <Icon name="clock" size={18} />
              <span>
                <strong>Submitted — results pending</strong>
                <small>We will make the report available after an administrator publishes it.</small>
              </span>
            </div>
            <div className="row wrap">
              <Button
                variant="accent"
                onClick={() => navigate('/student/evaluations')}
                rightIcon={<Icon name="arrowRight" size={17} />}
              >
                View submissions
              </Button>
              {submittedSession.video_path || submittedSession.source_filename ? (
                <Button
                  variant="secondary"
                  onClick={() => navigate(`/student/submissions/${submittedSession.id}`)}
                >
                  View uploaded video
                </Button>
              ) : null}
            </div>
          </CardBody>
        </Card>
      </div>
    )
  }

  return (
    <div className={`${WRAP_APP} submission-wizard page`}>
      <div className="submission-wizard__intro">
        <div>
          <div className={EYEBROW}>Project submission</div>
          <h1>{videoRequired ? 'Submit your work for evaluation' : 'Submit your project'}</h1>
          <p>
            {videoRequired
              ? 'Complete every stage to send your project for evaluation.'
              : 'This hackathon does not require a working demo video. Complete the requirements and submit.'}
          </p>
        </div>
        <div className="submission-wizard__secure">
          <Icon name="shield" size={17} />
          Progress stays on this page
        </div>
      </div>

      <Stepper current={safeStep} steps={steps} />

      {error && <Alert variant="danger">{error}</Alert>}

      <section className="submission-panel" hidden={currentStage !== 'requirements'}>
        <Card>
          <CardHeader className="submission-panel__header">
            <div>
              <span className="submission-panel__eyebrow">
                Step 1 of {steps.length}
              </span>
              <h2>Complete the requirements</h2>
              <p>
                {videoRequired
                  ? 'Tell us about your project before recording the demo.'
                  : 'Tell us about your project, then submit for evaluation.'}
              </p>
            </div>
            <span className="submission-panel__icon"><Icon name="clipboard" size={22} /></span>
          </CardHeader>
          <CardBody className="stack-lg">
            {hackathonsLoading ? (
              <LoadingBlock label="Loading submission requirements…" />
            ) : hackathonsError ? (
              <Alert variant="danger" title="Requirements could not be loaded">
                {hackathonsError.message}
                <div className="submission-inline-action">
                  <Button variant="ghost" size="sm" onClick={() => reloadHackathons()}>
                    Try again
                  </Button>
                </div>
              </Alert>
            ) : !hackathons?.length ? (
              <Alert variant="warning" title="No requirement configured">
                An administrator must configure a hackathon and evaluation requirement before you can submit.
              </Alert>
            ) : !activeHackathon ? (
              <Alert variant="warning" title="Choose a hackathon first">
                Open a hackathon and use its round’s Submit button to start a submission.
                <div className="submission-inline-action">
                  <Button as={Link} to="/hackathons" variant="ghost" size="sm">
                    Go to hackathons
                  </Button>
                </div>
              </Alert>
            ) : (
              <>
                {/* The hackathon this submission is for (set by the round's Submit button). */}
                <div className="flex items-center gap-3" data-testid="submission-hackathon">
                  <span className="grid size-11 shrink-0 place-items-center rounded-drop border border-volt-edge bg-volt-tint text-volt-ink">
                    <Icon name="trophy" size={20} />
                  </span>
                  <div className="min-w-0">
                    <span className="text-[12px] font-semibold tracking-[0.08em] text-muted uppercase">
                      Hackathon
                    </span>
                    <p className="mt-0.5 text-[18px] leading-snug font-semibold tracking-[-0.01em] break-words text-ink">
                      {activeHackathon.name}
                    </p>
                  </div>
                </div>

                {/* Enrollment gate. onReady fires only when the backend says
                    this student may submit (solo enrolled, or team leader). */}
                {activeHackathon.timeline?.length > 1 && (
                  <Select
                    label="Round"
                    required
                    value={String(roundIndex)}
                    onChange={(event) => {
                      setRoundIndex(Number(event.target.value))
                      setCanSubmitHackathon(false)
                      setParticipation(null)
                      setError('')
                    }}
                    hint="Each round is enrolled in and submitted to separately."
                  >
                    {activeHackathon.timeline.map((round, index) => {
                      const indexValue = roundIndexOf(round, index)
                      return (
                        <option key={`${round.title}-${indexValue}`} value={String(indexValue)}>
                          {`Round ${indexValue + 1} · ${round.title}`}
                        </option>
                      )
                    })}
                  </Select>
                )}

                <ParticipationPanel
                  key={`${activeHackathon.id}:${roundIndex}`}
                  hackathonId={activeHackathon.id}
                  roundIndex={roundIndex}
                  round={activeRound}
                  onState={(data) => {
                    setParticipation(data)
                    setCanSubmitHackathon(Boolean(data?.can_submit))
                  }}
                />

                {/* Silent when the cap is the reason: the panel above already
                    says so, and "complete the participation step" would send
                    the student looking for something to fix that isn't there. */}
                {!canSubmitHackathon && participation && !isSubmissionLimitReached(participation) && (
                  <p className="text-sm text-muted">
                    {participation.role === 'member'
                      ? 'Your team leader fills in and submits this round. You will see the result once it is published.'
                      : 'Complete the participation step above to unlock the submission form.'}
                  </p>
                )}

                {canSubmitHackathon && activeHackathon.themes?.length ? (
                  <Select
                    label="Theme"
                    required
                    value={activeTheme?.id || ''}
                    onChange={(event) => {
                      setSelectedThemeId(event.target.value)
                      setError('')
                    }}
                    hint="Choose from the themes released for this hackathon."
                  >
                    {activeHackathon.themes.map((theme) => (
                      <option value={theme.id} key={theme.id}>
                        {theme.name}
                      </option>
                    ))}
                  </Select>
                ) : canSubmitHackathon ? (
                  <Alert variant="warning" title="No themes released">
                    This hackathon is not accepting submissions until an administrator releases at least one theme.
                  </Alert>
                ) : null}

                {canSubmitHackathon && !activeRequirement && (
                  <Alert variant="warning" title="No requirement configured">
                    This round does not have an evaluation requirement yet.
                  </Alert>
                )}

                {canSubmitHackathon && activeRequirement && (
                  <>
                    <div className="submission-requirement-banner">
                      <span><Icon name="clipboard" size={19} /></span>
                      <div>
                        <strong>{activeRequirement.name}</strong>
                        <p>
                          {activeRequirement.description || 'Complete the fields below.'}
                          {' '}This requirement is set for the round and cannot be changed.
                        </p>
                      </div>
                      <small>{activeRequirement.fields?.length || 0} fields</small>
                    </div>

                    <div className="submission-requirement-fields">
                      {(activeRequirement.fields || []).map((field) => (
                        <RequirementField
                          key={field.key}
                          field={field}
                          value={answers[field.key]}
                          error={answerErrors[field.key]}
                          disabled={busy || !!submittedSession}
                          onChange={(value) => updateAnswer(field.key, value)}
                        />
                      ))}
                    </div>
                  </>
                )}

                {canSubmitHackathon && !videoRequired && (
                  <Alert variant="info" title="Video not required">
                    This hackathon accepts text-only submissions. You can continue straight to submit.
                  </Alert>
                )}
              </>
            )}
          </CardBody>
        </Card>

        {canSubmitHackathon && (
          <div className="submission-panel__actions">
            <span>Required fields are marked with an asterisk.</span>
            <Button
              variant="accent"
              size="lg"
              disabled={!activeRequirement || !activeHackathon || !activeTheme || hackathonsLoading}
              onClick={completeRequirements}
              rightIcon={<Icon name="arrowRight" size={18} />}
            >
              {videoRequired ? 'Continue to demo' : 'Continue to submit'}
            </Button>
          </div>
        )}
      </section>

      <section className="submission-panel" hidden={currentStage !== 'demo'}>
        <Card>
          <CardHeader className="submission-panel__header">
            <div>
              <span className="submission-panel__eyebrow">Step 2 of 4</span>
              <h2>Add your working demo</h2>
              <p>Record your screen or choose an existing video from your device.</p>
            </div>
            <span className="submission-panel__icon"><Icon name="video" size={22} /></span>
          </CardHeader>
          <CardBody className="stack-lg">
            <div className="demo-source-options" role="group" aria-label="Choose demo video source">
              <button
                type="button"
                className={videoSource === 'recorded' ? 'is-active' : ''}
                onClick={() => chooseVideoSource('recorded')}
                disabled={busy}
              >
                <span><Icon name="monitor" size={22} /></span>
                <div>
                  <strong>Record demo</strong>
                  <small>Share your screen and record in the browser.</small>
                </div>
                {videoSource === 'recorded' && <Icon name="checkCircle" size={19} />}
              </button>
              <button
                type="button"
                className={videoSource === 'uploaded' ? 'is-active' : ''}
                onClick={() => chooseVideoSource('uploaded')}
                disabled={busy || !VIDEO_UPLOAD_ENABLED}
                title={VIDEO_UPLOAD_ENABLED ? undefined : 'Uploading a video is not available right now.'}
              >
                <span><Icon name="upload" size={22} /></span>
                <div>
                  <strong>Upload video</strong>
                  <small>
                    {VIDEO_UPLOAD_ENABLED
                      ? 'Choose a previously recorded demo from your device.'
                      : 'Not available right now. Please record your demo in the browser.'}
                  </small>
                </div>
                {videoSource === 'uploaded' && <Icon name="checkCircle" size={19} />}
              </button>
            </div>

            {!videoSource && (
              <div className="demo-source-empty">
                <Icon name="video" size={28} />
                <strong>
                  {VIDEO_UPLOAD_ENABLED ? 'How would you like to add your demo?' : 'Record your demo to continue'}
                </strong>
                <p>
                  {VIDEO_UPLOAD_ENABLED
                    ? 'Both options use the same secure upload and evaluation process.'
                    : 'Choose Record demo above to share your screen and record in the browser.'}
                </p>
              </div>
            )}

            {videoSource === 'recorded' && (
              <ScreenRecorder
                onChange={handleRecordingChange}
                disabled={busy || !!submittedSession}
              />
            )}

            {videoSource === 'uploaded' && (
              <div className="stack-md">
                {videoMetaError && (
                  <Alert variant="warning">
                    Video limits could not be refreshed. Standard video formats up to 500 MiB
                    are still available.
                  </Alert>
                )}

                {file && demoPreviewUrl ? (
                  <div className="uploaded-demo-preview">
                    <video
                      src={demoPreviewUrl}
                      controls
                      playsInline
                      preload="metadata"
                      aria-label="Uploaded demo preview"
                    />
                    <div>
                      <span>
                        <Icon name="checkCircle" size={17} />
                        <span>
                          <strong>{file.name}</strong>
                          <small>{formatFileSize(file.size)} · Uploaded from device</small>
                        </span>
                      </span>
                      <label className={buttonClass({ variant: 'secondary', size: 'sm' })}>
                        <Icon name="refresh" size={16} />
                        Replace video
                        <input
                          type="file"
                          accept={videoAccept}
                          onChange={handleVideoFilePicked}
                          disabled={busy}
                        />
                      </label>
                    </div>
                  </div>
                ) : (
                  <label className="demo-file-picker">
                    <span><Icon name="upload" size={26} /></span>
                    <strong>Choose your demo video</strong>
                    <p>Accepted video formats · Maximum {formatFileSize(maxVideoBytes)}</p>
                    <span className={buttonClass({ variant: 'accent' })}>Browse videos</span>
                    <input
                      type="file"
                      accept={videoAccept}
                      onChange={handleVideoFilePicked}
                      disabled={busy}
                    />
                  </label>
                )}
              </div>
            )}
          </CardBody>
        </Card>

        <div className="submission-panel__actions">
          <Button variant="ghost" onClick={() => setStep(0)} leftIcon={<Icon name="arrowLeft" size={17} />}>
            Back to requirements
          </Button>
          <Button
            variant="accent"
            size="lg"
            disabled={!file}
            onClick={continueToUpload}
            rightIcon={<Icon name="arrowRight" size={18} />}
          >
            Continue to review
          </Button>
        </div>
      </section>

      <section className="submission-panel" hidden={currentStage !== 'review'}>
        <Card>
          <CardHeader className="submission-panel__header">
            <div>
              <span className="submission-panel__eyebrow">Step 3 of 4</span>
              <h2>Review your demo video</h2>
              <p>Confirm the preview and details before continuing to submission.</p>
            </div>
            <span className="submission-panel__icon"><Icon name="video" size={22} /></span>
          </CardHeader>
          <CardBody className="stack-lg">
            <div className="submission-video-ready">
              <span><Icon name="video" size={24} /></span>
              <div>
                <strong>{file?.name || 'Working demo'}</strong>
                <p>{file ? `${formatFileSize(file.size)} · Ready to upload` : 'No video selected'}</p>
              </div>
              <span className="submission-video-ready__status">
                <Icon name="checkCircle" size={15} /> Ready
              </span>
            </div>

            {demoPreviewUrl && (
              <div className="submission-demo-review">
                <video
                  src={demoPreviewUrl}
                  controls
                  playsInline
                  preload="metadata"
                  aria-label="Working demo preview"
                />
                <span>
                  <Icon name={videoSource === 'recorded' ? 'monitor' : 'upload'} size={16} />
                  {videoSource === 'recorded' ? 'Recorded in browser' : 'Uploaded from device'}
                </span>
              </div>
            )}

            <div className="submission-upload-summary">
              <div>
                <span>Hackathon</span>
                <strong>{activeHackathon?.name}</strong>
              </div>
              <div>
                <span>Requirement</span>
                <strong>{activeRequirement?.name}</strong>
              </div>
              <div>
                <span>Theme</span>
                <strong>{activeTheme?.name}</strong>
              </div>
              <div>
                <span>Fields completed</span>
                <strong>{activeRequirement?.fields?.length || 0}</strong>
              </div>
              <div>
                <span>Video</span>
                <strong>{file ? formatFileSize(file.size) : '—'}</strong>
              </div>
            </div>

            <Alert variant="info">
              Review the video details, then continue. Nothing is submitted until the final step.
            </Alert>
          </CardBody>
        </Card>

        <div className="submission-panel__actions">
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => setStep(1)}
            leftIcon={<Icon name="arrowLeft" size={17} />}
          >
            Replace video
          </Button>
          <Button
            variant="accent"
            size="lg"
            onClick={continueToSubmit}
            rightIcon={<Icon name="arrowRight" size={18} />}
          >
            Continue to submit
          </Button>
        </div>
      </section>

      <section className="submission-panel" hidden={currentStage !== 'submit'}>
        <Card>
          <CardHeader className="submission-panel__header">
            <div>
              <span className="submission-panel__eyebrow">
                Step {steps.length} of {steps.length}
              </span>
              <h2>Submit for evaluation</h2>
              <p>Review everything once more and record your final submission.</p>
            </div>
            <span className="submission-panel__icon is-success"><Icon name="check" size={22} /></span>
          </CardHeader>
          <CardBody className="stack-lg">
            <Alert variant="success" title="Your submission is ready">
              {videoRequired
                ? 'Your requirement responses and working demo will be uploaded together.'
                : 'Your requirement responses will be submitted for evaluation.'}
            </Alert>

            <div className="submission-final-summary">
              <div>
                <Icon name="trophy" size={19} />
                <span><small>Hackathon</small><strong>{activeHackathon?.name}</strong></span>
                <Icon name="checkCircle" size={18} />
              </div>
              <div>
                <Icon name="clipboard" size={19} />
                <span><small>Requirement</small><strong>{activeRequirement?.name}</strong></span>
                <Icon name="checkCircle" size={18} />
              </div>
              <div>
                <Icon name="sparkles" size={19} />
                <span><small>Theme</small><strong>{activeTheme?.name}</strong></span>
                <Icon name="checkCircle" size={18} />
              </div>
              {videoRequired ? (
                <div>
                  <Icon name="video" size={19} />
                  <span>
                    <small>{videoSource === 'recorded' ? 'Recorded demo' : 'Uploaded demo'}</small>
                    <strong>{file?.name}</strong>
                  </span>
                  <Icon name="checkCircle" size={18} />
                </div>
              ) : (
                <div>
                  <Icon name="info" size={19} />
                  <span>
                    <small>Working demo</small>
                    <strong>Not required for this hackathon</strong>
                  </span>
                  <Icon name="checkCircle" size={18} />
                </div>
              )}
            </div>

            <Alert variant="info">
              AI evaluation is run by the administrator after submissions close. Results remain
              private until the report is published.
            </Alert>

            {busy && (
              <Alert variant="info" title={UPLOAD_PHASE[phase]?.label}>
                {phase === 'uploading'
                  ? `${UPLOAD_PHASE.uploading.detail} (${uploadPercent}%)`
                  : UPLOAD_PHASE[phase]?.detail}
              </Alert>
            )}
          </CardBody>
        </Card>

        <div className="submission-panel__actions submission-panel__actions--final">
          <span>
            <Icon name="info" size={16} />
            You cannot change this submission after it is recorded.
          </span>
          <Button
            variant="accent"
            size="lg"
            loading={busy && phase !== 'uploading'}
            disabled={busy}
            onClick={handleSubmit}
            rightIcon={!busy && <Icon name="check" size={18} />}
          >
            {busy && phase === 'uploading'
              ? `Uploading… ${uploadPercent}%`
              : busy
                ? UPLOAD_PHASE[phase]?.label || 'Submitting…'
                : 'Submit your project'}
          </Button>
        </div>
      </section>
    </div>
  )
}
