import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { evaluationApi } from '../../api/evaluation'
import { hackathonsApi } from '../../api/hackathons'
import { resolveApiUrl } from '../../api/client'
import { useAsync } from '../../hooks/useAsync'
import { usePolling } from '../../hooks/usePolling'
import {
  aiOverridesFromScorecard,
  areHandAiScoresComplete,
  buildAiOverridesPayload,
  buildHandEvaluationFieldScores,
  buildManualMetricsPayload,
  draftFromScorecard,
  getGithubMetric,
  getScorecard,
  isManualScoringComplete,
  previewScorecard,
  submissionLinkForGroup,
} from '../../utils/scorecard'
import { linkedinPostAnswers } from '../../utils/linkedin'
import { formatDateTime } from '../../utils/format'
import {
  BTN_GHOST,
  EYEBROW,
  WRAP_APP,
} from '../../components/drop/theme'
import Alert from '../../components/ui/Alert'
import Accordion from '../../components/ui/Accordion'
import RichText from '../../components/ui/RichText'
import { accordionManualPending } from '../../components/ui/uiClasses'
import Badge, { AiModeBadge, ReviewStatusBadge, StatusBadge } from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Card, { CardBody, CardHeader } from '../../components/ui/Card'
import Icon from '../../components/ui/Icon'
import Spinner, { LoadingBlock } from '../../components/ui/Spinner'
import AiMetricsPanel from '../../components/evaluation/AiMetricsPanel'
import GithubAiPanel from '../../components/evaluation/GithubAiPanel'
import ManualScoreForms from '../../components/evaluation/ManualScoreForms'
import ScorecardBar from '../../components/evaluation/ScorecardBar'
import SubmitForReviewCard from '../../components/evaluation/SubmitForReviewCard'
import SubmissionReport from '../../components/evaluation/SubmissionReport'

export default function EvaluatorSubmissionDetailPage() {
  const { submissionId } = useParams()
  const fetcher = useCallback(
    (opts) => evaluationApi.getSubmission(submissionId, opts),
    [submissionId],
  )
  const { data: submission, loading, error, restart: restartPolling } = usePolling(fetcher, {
    isDone: (item) =>
      ['completed', 'failed'].includes(item?.status) &&
      item?.github_ai_status !== 'processing',
    interval: 3000,
  })
  const { data: hackathon } = useAsync(
    () => hackathonsApi.get(submission.hackathon_id),
    { enabled: Boolean(submission?.hackathon_id) },
  )
  const evaluatorGuidelines = String(hackathon?.evaluator_guidelines || '').trim()
  const [reviewOverride, setReviewOverride] = useState(null)
  const [action, setAction] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [showDetailReport, setShowDetailReport] = useState(false)
  const [githubAiStarting, setGithubAiStarting] = useState(false)
  const [githubAiError, setGithubAiError] = useState('')
  const [notes, setNotes] = useState('')
  const [draftByFieldKey, setDraftByFieldKey] = useState({})
  const [overrideEnabled, setOverrideEnabled] = useState(false)
  const [aiOverrideByFieldKey, setAiOverrideByFieldKey] = useState({})

  const reviewStatus = reviewOverride?.review_status ?? submission?.review_status ?? 'none'
  // A hand-scored submit answers with status completed; polling may already have
  // stopped on failed, so the submit response wins until the next fetch.
  const status = reviewOverride?.status ?? submission?.status
  const evaluationSource = reviewOverride?.evaluation_source ?? submission?.evaluation_source
  // AI failed or never ran, the review is open and there is a rubric: the
  // evaluator scores every field by hand, AI fields included.
  const manualEvaluation =
    Boolean(submission?.manual_evaluation_allowed) && ['failed', 'uploaded'].includes(status)
  const scorecardBase = useMemo(
    () => reviewOverride?.scorecard || getScorecard(submission),
    [reviewOverride, submission],
  )

  useEffect(() => {
    if (!scorecardBase) return
    setDraftByFieldKey((current) =>
      Object.keys(current).length ? current : draftFromScorecard(scorecardBase),
    )
    setAiOverrideByFieldKey((current) =>
      Object.keys(current).length ? current : aiOverridesFromScorecard(scorecardBase),
    )
    if (!notes && (submission?.evaluator_notes || reviewOverride?.evaluator_notes)) {
      setNotes(submission?.evaluator_notes || reviewOverride?.evaluator_notes || '')
    }
  }, [scorecardBase, submission, reviewOverride, notes])


  // Re-seed the GitHub metric when an analysis completes.
  //
  // The effect above seeds the draft once, on first load. A GitHub AI run
  // finishes later, so without this the panel would show a score the scorecard
  // form below never picked up. Only this one field_key is replaced — any edits
  // in progress on other metrics survive — and the evaluator can still change
  // it afterwards, so a manual value always wins.
  const lastGithubAiStatus = useRef(null)
  useEffect(() => {
    const status = submission?.github_ai_status
    const previous = lastGithubAiStatus.current
    lastGithubAiStatus.current = status
    if (status !== 'completed' || previous === 'completed' || previous == null) return
    if (!scorecardBase) return
    const metric = getGithubMetric(scorecardBase)
    const seeded = metric ? draftFromScorecard(scorecardBase)[metric.field_key] : null
    if (!seeded) return
    setDraftByFieldKey((current) => ({ ...current, [metric.field_key]: seeded }))
  }, [submission?.github_ai_status, scorecardBase])

  const preview = useMemo(
    () =>
      previewScorecard(scorecardBase, draftByFieldKey, {
        // Hand scoring: the AI inputs are the only source of those scores.
        overrideAi: overrideEnabled || manualEvaluation,
        aiOverrideByFieldKey,
      }),
    [scorecardBase, draftByFieldKey, overrideEnabled, manualEvaluation, aiOverrideByFieldKey],
  )
  const manualComplete = useMemo(
    () => isManualScoringComplete(scorecardBase, draftByFieldKey),
    [scorecardBase, draftByFieldKey],
  )
  const handAiComplete = useMemo(
    () => areHandAiScoresComplete(scorecardBase, aiOverrideByFieldKey),
    [scorecardBase, aiOverrideByFieldKey],
  )

  const videoUrl = submission
    ? resolveApiUrl(
        submission.video_url ||
          `/submissions/${encodeURIComponent(submission.id)}/video`,
      )
    : ''

  const analyzeLock = useRef(false)
  const analyze = async () => {
    if (analyzeLock.current) return
    analyzeLock.current = true
    setAction('analyzing')
    setActionError('')
    setActionMessage('')
    try {
      const updated = await evaluationApi.evaluateSubmission(submission.id, null)
      if (updated?.status === 'completed') {
        setActionMessage(
          'This submission already has an evaluation for the current answers and rubric.',
        )
        restartPolling()
        return
      }
      restartPolling()
      setActionMessage('AI evaluation started. This page will update automatically.')
    } catch (analyzeError) {
      if (analyzeError?.status === 409) {
        restartPolling()
        setActionMessage('AI evaluation is already running.')
        return
      }
      setActionError(analyzeError.message || 'Unable to start AI evaluation.')
    } finally {
      analyzeLock.current = false
      setAction('')
    }
  }

  const submitForReview = async () => {
    if (!manualComplete) {
      setActionError('Complete all manual metrics before submitting for review.')
      return
    }
    if (manualEvaluation && !handAiComplete) {
      setActionError('Score every field, each from 0 to its maximum, before submitting for review.')
      return
    }
    setAction('submitting')
    setActionError('')
    setActionMessage('')
    try {
      const updated = await evaluationApi.submitForAdminReview(
        submission.id,
        manualEvaluation
          ? {
              manual_evaluation: true,
              field_scores: buildHandEvaluationFieldScores(
                scorecardBase,
                aiOverrideByFieldKey,
                draftByFieldKey,
              ),
              evaluator_notes: notes.trim() || null,
            }
          : {
              manual_metrics: buildManualMetricsPayload(scorecardBase, draftByFieldKey),
              evaluator_notes: notes.trim() || null,
              override_ai_scores: overrideEnabled,
              ai_overrides: overrideEnabled
                ? buildAiOverridesPayload(scorecardBase, aiOverrideByFieldKey)
                : undefined,
            },
      )
      setReviewOverride({
        ...updated,
        review_status: updated.review_status || 'pending_review',
        scorecard: updated.scorecard || getScorecard(updated),
      })
      setActionMessage('Scorecard submitted for admin review.')
    } catch (submitError) {
      setActionError(submitError.message || 'Unable to submit this evaluation for review.')
    } finally {
      setAction('')
    }
  }

  if (loading && !submission) {
    return (
      <div className={`${WRAP_APP} py-7 md:py-10`}>
        <LoadingBlock label="Loading assigned submission…" />
      </div>
    )
  }

  if (error && !submission) {
    return (
      <div className={`${WRAP_APP} py-7 md:py-10`}>
        <Alert variant="danger" title="Unable to load assigned submission">
          {error.message}
        </Alert>
        <div className="mt-5">
          <Link to="/evaluator" className={BTN_GHOST}>
            <Icon name="arrowLeft" size={17} />
            Back to assignments
          </Link>
        </div>
      </div>
    )
  }

  const canAnalyze =
    Boolean(submission?.show_ai_evaluation_button) &&
    ['uploaded', 'failed'].includes(status)
  const processing = status === 'processing'
  const completed = status === 'completed'
  const failed = status === 'failed'
  // Hand scoring opens the same score form a finished AI analysis does.
  const scoreFormOpen = completed || manualEvaluation
  // A hand-scored submission has no AI report to show.
  const hasAiReport = completed && evaluationSource !== 'manual'
  const readOnlyReview = ['pending_review', 'approved'].includes(reviewStatus)
  const canEditManual =
    scoreFormOpen && ['none', 'changes_requested'].includes(reviewStatus) && !processing
  const canSubmit = canEditManual && manualComplete && (!manualEvaluation || handAiComplete)
  // Round config as a second signal. The submission carries a snapshot of the
  // round's flag, but that snapshot is absent on submissions created before the
  // flag was switched on — and then the panel vanished with no explanation.
  // The hackathon is already loaded here, so read the round directly too.
  const submissionRound = hackathon?.timeline?.[Number(submission?.round_index) || 0]
  const githubAiEnabled =
    Boolean(submission?.github_ai_evaluation) ||
    Boolean(submissionRound?.github_ai_evaluation) ||
    Boolean(submission?.show_github_ai_evaluation_button) ||
    (submission?.github_ai_status && submission.github_ai_status !== 'none')

  const githubLink = submissionLinkForGroup(submission, 'github')

  /**
   * Kick off the repository analysis, then let the existing poll pick up the
   * status changes rather than running a second timer alongside it.
   */
  const runGithubAi = async () => {
    setGithubAiStarting(true)
    setGithubAiError('')
    try {
      await evaluationApi.evaluateGithubWithAi(submissionId)
      restartPolling()
    } catch (err) {
      // 409 means it is already running — that is the state we wanted, so
      // start watching instead of reporting a failure.
      if (err?.status === 409) {
        restartPolling()
        return
      }
      setGithubAiError(err?.message || 'Could not start the GitHub AI evaluation.')
    } finally {
      setGithubAiStarting(false)
    }
  }
  const mvpLink = submissionLinkForGroup(submission, 'mvp')
  const linkedinLinks = linkedinPostAnswers(submission?.field_answers)

  return (
    <div className={`${WRAP_APP} py-7 md:py-10 admin-submission-detail`}>
      <header className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 max-w-3xl">
          <span className={EYEBROW}>Assigned submission</span>
          <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.03em] text-ink md:text-[36px]">
            {submission?.team_name || 'Student submission'}
          </h1>
          <p className="mt-2 text-[14px] text-muted md:text-[15px]">
            {[
              submission?.hackathon_name,
              submission?.theme_name || submission?.theme_chosen,
              formatDateTime(submission?.created_at),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <StatusBadge status={status} />
            <ReviewStatusBadge status={reviewStatus} />
          </div>
        </div>
        <Link
          to={
            submission?.hackathon_id
              ? `/evaluator/hackathons/${submission.hackathon_id}`
              : '/evaluator'
          }
          className={`${BTN_GHOST} w-full shrink-0 sm:w-auto`}
        >
          <Icon name="arrowLeft" size={17} />
          Back to queue
        </Link>
      </header>

      {actionError && (
        <div className="mb-4">
          <Alert variant="danger">{actionError}</Alert>
        </div>
      )}
      {actionMessage && (
        <div className="mb-4">
          <Alert variant="success">{actionMessage}</Alert>
        </div>
      )}
      {reviewStatus === 'changes_requested' && (
        <div className="mb-4">
          <Alert variant="warning" title="Changes requested">
            {submission?.review_notes ||
              'Update the manual scores as needed, then resubmit for admin review.'}
          </Alert>
        </div>
      )}
      {manualEvaluation && canEditManual && (
        <div className="mb-4">
          <Alert variant="info" title="Score this submission by hand">
            {failed ? 'AI analysis failed' : 'AI analysis has not run'}, so score every field yourself: the
            AI fields in the sidebar, and GitHub and MVP under Manual metrics. The total uses the rubric
            weights, and your scorecard still goes to the admin for approval.
            {canAnalyze ? ' You can also retry AI analysis instead.' : ''}
          </Alert>
        </div>
      )}
      {reviewStatus === 'pending_review' && (
        <div className="mb-4">
          <Alert variant="info" title="Waiting for admin">
            Your scorecard was submitted and is waiting for administrator approval.
          </Alert>
        </div>
      )}

      {evaluatorGuidelines ? (
        <div className="mb-6">
          <Accordion
            title="Evaluator guidelines"
            description="Follow these when reviewing submissions for this hackathon."
            icon="shield"
            defaultOpen={false}
          >
            <RichText
              className="markdown-body hackathon-guidelines text-ink"
              value={evaluatorGuidelines}
            />
          </Accordion>
        </div>
      ) : null}

      <div className="admin-submission-layout">
        <div className="stack-lg min-w-0">
          {preview?.metrics?.length ? (
            <Card className="scorecard-preview-card">
              <CardBody>
                <ScorecardBar
                  scorecard={preview}
                  title={
                    evaluationSource === 'manual'
                      ? 'Manual evaluation'
                      : readOnlyReview
                        ? 'Submitted scorecard'
                        : 'Live scorecard preview'
                  }
                />
              </CardBody>
            </Card>
          ) : null}

          <Accordion
            title="Submission details"
            description="Problem statement, solution description, links, and working demo."
            icon="clipboard"
            badge={
              completed ? (
                <Badge variant="success" dot>
                  Completed
                </Badge>
              ) : (
                <Badge variant="neutral" dot>
                  Pending
                </Badge>
              )
            }
          >
            <div className="stack-lg">
              <div className="admin-response-block">
                <span>Problem statement</span>
                <p>{submission?.problem_statement || 'Not provided.'}</p>
              </div>
              <div className="admin-response-block">
                <span>Solution description</span>
                <p>{submission?.solution_description || 'Not provided.'}</p>
              </div>
              <div className="grid grid-2">
                <div className="admin-response-block">
                  <span>GitHub</span>
                  <p>
                    {githubLink ? (
                      <a href={githubLink} target="_blank" rel="noreferrer">
                        {githubLink}
                      </a>
                    ) : (
                      'Not provided.'
                    )}
                  </p>
                </div>
                <div className="admin-response-block">
                  <span>MVP</span>
                  <p>
                    {mvpLink ? (
                      <a href={mvpLink} target="_blank" rel="noreferrer">
                        {mvpLink}
                      </a>
                    ) : (
                      'Not provided.'
                    )}
                  </p>
                </div>
              </div>
              {linkedinLinks.map(([key, link]) => (
                <div className="admin-response-block" key={key}>
                  <span>LinkedIn post</span>
                  <p>
                    <a href={link} target="_blank" rel="noreferrer">
                      {link}
                    </a>
                  </p>
                </div>
              ))}
              {videoUrl && (
                <div className="evaluation-demo-block">
                  <div>
                    <span>Demo video</span>
                    <small>{submission?.source_filename || 'Working demo'}</small>
                  </div>
                  <video
                    className="admin-submission-video"
                    src={videoUrl}
                    controls
                    playsInline
                    preload="metadata"
                  />
                </div>
              )}
            </div>
          </Accordion>

          {(hasAiReport || processing) && (
            <Accordion
              title="AI metrics"
              description="Read-only scores filled by AI evaluation."
              icon="sparkles"
              badge={
                completed ? (
                  <Badge variant="success" dot>
                    Completed
                  </Badge>
                ) : (
                  <Badge variant="info" dot>
                    In progress
                  </Badge>
                )
              }
            >
              {processing ? (
                <div className="admin-analysis-processing">
                  <Spinner />
                  <div>
                    <strong>AI evaluating…</strong>
                    <small>Scorecard updates automatically when complete.</small>
                  </div>
                </div>
              ) : (
                <AiMetricsPanel scorecard={preview} />
              )}
            </Accordion>
          )}

          {/* Repository analysis. Independent of the video AI above: a round may
              enable either, both, or neither. */}
          {githubAiEnabled && (
            <GithubAiPanel
              githubLink={githubLink}
              status={submission?.github_ai_status}
              result={submission?.github_ai_result}
              error={submission?.github_ai_error}
              canStart={Boolean(submission?.show_github_ai_evaluation_button)}
              starting={githubAiStarting}
              actionError={githubAiError}
              onStart={runGithubAi}
            />
          )}

          {scoreFormOpen && scorecardBase && (
            <Accordion
              title="Manual metrics"
              description="Score GitHub and MVP features. Total updates live above."
              icon="edit"
              className={!manualComplete && canEditManual ? accordionManualPending : ''}
              badge={
                manualComplete ? (
                  <Badge variant="success" dot>
                    Completed
                  </Badge>
                ) : (
                  <Badge variant="neutral" dot>
                    Pending
                  </Badge>
                )
              }
            >
              <ManualScoreForms
                scorecard={preview}
                draftByFieldKey={draftByFieldKey}
                githubLink={githubLink}
                mvpLink={mvpLink}
                disabled={!canEditManual || action === 'submitting'}
                onDraftChange={(fieldKey, next) =>
                  setDraftByFieldKey((current) => ({ ...current, [fieldKey]: next }))
                }
              />
            </Accordion>
          )}

          {hasAiReport && (
            <SubmissionReport
              submissionId={submission.id}
              collapsible
              recommendation={submission?.result?.recommendation}
              embeddedAnalysis={submission?.analysis || submission?.result}
              scoresOnly
              detailModalOpen={showDetailReport}
              onDetailModalClose={() => setShowDetailReport(false)}
            />
          )}
        </div>

        <aside className="stack-lg evaluator-review-sidebar min-w-0">
          <Card className="admin-analysis-control">
            <CardHeader>
              <h3>AI analysis</h3>
              <Icon name="sparkles" size={19} className="text-muted" />
            </CardHeader>
            <CardBody className="stack-md">
              <div className="row-between">
                <span className="text-sm text-muted">AI mode</span>
                <AiModeBadge auto={submission?.auto_ai_evaluation} />
              </div>
              <div className="row-between">
                <span className="text-sm text-muted">Status</span>
                <StatusBadge status={status} />
              </div>

              {canAnalyze && (
                <Button
                  variant="accent"
                  block
                  loading={action === 'analyzing'}
                  onClick={analyze}
                  leftIcon={<Icon name="sparkles" size={17} />}
                >
                  {failed ? 'Retry AI Evaluation' : 'AI Evaluation'}
                </Button>
              )}

              {processing && (
                <div className="admin-analysis-processing">
                  <Spinner />
                  <div>
                    <strong>
                      {submission?.auto_ai_evaluation
                        ? 'AI evaluating…'
                        : 'Analysis in progress'}
                    </strong>
                    <small>Updating automatically…</small>
                  </div>
                </div>
              )}

              {/* Hand scoring needs no admin: the info box above says what to do instead. */}
              {failed && !canAnalyze && !manualEvaluation && (
                <Alert variant="danger">
                  AI evaluation failed. Ask an administrator if you need it re-run.
                </Alert>
              )}

              {hasAiReport && (
                <Button
                  type="button"
                  variant="secondary"
                  block
                  className="detail-report-btn"
                  onClick={() => setShowDetailReport(true)}
                  leftIcon={<Icon name="file" size={17} />}
                >
                  Detail report
                </Button>
              )}
            </CardBody>
          </Card>

          {scoreFormOpen && (
            <SubmitForReviewCard
              preview={preview}
              scorecardBase={scorecardBase}
              readOnlyReview={readOnlyReview}
              reviewStatus={reviewStatus}
              canEditManual={canEditManual}
              canSubmit={canSubmit}
              manualComplete={manualComplete}
              manualEvaluation={manualEvaluation}
              handAiComplete={handAiComplete}
              overrideEnabled={overrideEnabled}
              onOverrideEnabledChange={setOverrideEnabled}
              aiOverrideByFieldKey={aiOverrideByFieldKey}
              onAiOverrideChange={(fieldKey, value) =>
                setAiOverrideByFieldKey((current) => ({ ...current, [fieldKey]: value }))
              }
              notes={notes}
              onNotesChange={setNotes}
              onSubmit={submitForReview}
              submitting={action === 'submitting'}
              finalScore={submission?.final_score}
            />
          )}
        </aside>
      </div>
    </div>
  )
}
