/**
 * Backend participation error codes → what the UI should say and do.
 *
 * Errors arrive as { detail: { code, message } }; ApiError keeps the parsed
 * body on `.data`, so the code is read from there rather than the message,
 * which is free text and may change.
 */
export function participationErrorCode(err) {
  const detail = err?.data?.detail
  return typeof detail === 'object' && detail ? detail.code || '' : ''
}

const MESSAGES = {
  TEAM_REQUIRED: 'This round is played in teams. Choose whether you are the leader or a member.',
  SOLO_HACKATHON: 'This round is for a single person — enroll on your own to continue.',
  ALREADY_ENROLLED: 'You are already enrolled in this hackathon.',
  INVALID_CODE: 'Invalid code. Check the six digits with your team leader.',
  EXPIRED: 'That code has expired. Ask your leader to generate a new one.',
  TEAM_FULL: 'This team is full.',
  LEADER_ONLY: 'Only your team leader can submit for this hackathon.',
  NOT_ENROLLED: 'Enroll in this hackathon before submitting.',
  ROUND_ENDED: 'This round has already ended, so it can no longer be published.',
  ROUND_NOT_PUBLISHED: 'This round has not been released yet.',
  LEADERBOARD_NOT_PUBLISHED: 'The leaderboard for this round has not been published yet.',
  NO_APPROVED_SUBMISSIONS:
    'No approved evaluations yet, so there is nothing to rank. Approve at least one submission first.',
  ALREADY_PUBLISHED: 'This round is already published.',
  TEAM_NAME_REQUIRED: 'Enter a team name.',
  // Change choice: a leader cannot undo while teammates are on the roster.
  TEAM_HAS_MEMBERS:
    'Your teammates have to change their choice first. Once the team is just you, you can change yours.',
  ALREADY_SUBMITTED: 'Something has already been submitted for this choice, so it can no longer be changed.',
  // The hackathon's visibility rule no longer includes this student's
  // university and batch (it can change while the page is open).
  NOT_VISIBLE: 'This hackathon is not open to your university and batch.',
  HACKATHON_NOT_FOUND: 'That hackathon no longer exists.',
  // A submit outside the window (date + IST clock, end minute inclusive).
  HACKATHON_NOT_OPEN: 'This hackathon is not open for submissions yet.',
  HACKATHON_CLOSED: 'This hackathon has closed. Submissions are no longer accepted.',
  ROUND_NOT_OPEN: 'This round is not open for submissions yet.',
  ROUND_CLOSED: 'This round has closed. Submissions are no longer accepted.',
  // Registration: teams, enrollment and submit need it while it is required.
  REGISTRATION_REQUIRED: 'Register for this hackathon to take part.',
  STUDENTS_ONLY: 'Only students can register for a hackathon.',
  NOT_REGISTERED: 'This registration no longer exists. Reload the page.',
  REGISTRATION_IN_USE: "You can't cancel after joining a team or submitting.",
  REGISTRATIONS_FULL: 'Registrations are full.',
  // Registration settings (422).
  CAMPUS_NOT_NIAT: 'Pick NIAT campuses only.',
  UNKNOWN_BATCH: 'One of the selected batches no longer exists. Reload and pick again.',
  BATCH_NOT_IN_CAMPUSES: 'Each selected batch must belong to one of the selected campuses.',
  INVALID_PRODUCTS: 'One of the selected products is not valid. Reload and pick again.',
}

/** MAX_BELOW_CURRENT: the API's error has no count, so the caller passes it. */
export function maxBelowCurrentMessage(count) {
  const students = count === 1 ? '1 student' : `${count} students`
  return `Already ${students} registered. The limit can't be lower than that.`
}

/** Why a student cannot register, in simple words. */
export const NOT_ELIGIBLE_REASONS = {
  PRODUCT_NOT_ELIGIBLE: "This hackathon isn't open to your program",
  CAMPUS_NOT_ELIGIBLE: 'This hackathon is only for selected campuses',
  BATCH_NOT_ELIGIBLE: 'This hackathon is only for selected batches',
}

export const NOT_ELIGIBLE_TITLE = "You're not eligible for this hackathon"

/** The simple reason for a not-eligible code; '' when there is none. */
export function notEligibleReasonText(reason) {
  return NOT_ELIGIBLE_REASONS[reason] || ''
}

/** Human-readable text for a participation failure. */
export function participationErrorMessage(err, fallback = 'Something went wrong. Try again.') {
  const code = participationErrorCode(err)
  if (code === 'NOT_ELIGIBLE') {
    const reason = notEligibleReasonText(err?.data?.detail?.reason)
    return reason ? `${NOT_ELIGIBLE_TITLE}. ${reason}.` : `${NOT_ELIGIBLE_TITLE}.`
  }
  return MESSAGES[code] || err?.message || fallback
}

/**
 * Codes that mean "the local view of the world is stale" — the caller should
 * re-read GET /participation rather than trust what it already has.
 */
export function shouldRefetchParticipation(err) {
  return [
    'TEAM_REQUIRED',
    'SOLO_HACKATHON',
    'ALREADY_ENROLLED',
    'NOT_ENROLLED',
    // A refused Change choice: can_revert is out of date.
    'TEAM_HAS_MEMBERS',
    'ALREADY_SUBMITTED',
  ].includes(participationErrorCode(err))
}

/* ------------------------------- Drafts --------------------------------- */

/**
 * Publish rejected the draft. DRAFT_INCOMPLETE means required fields are still
 * blank; DRAFT_INVALID means the values conflict (bad dates, broken timeline).
 */
export function isDraftPublishError(err) {
  return ['DRAFT_INCOMPLETE', 'DRAFT_INVALID'].includes(participationErrorCode(err))
}

/**
 * The wizard step the backend blames, when it says. Returns '' if it does not,
 * leaving the caller to fall back on its own local validation.
 */
export function draftErrorStep(err) {
  const detail = err?.data?.detail
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return ''
  return detail.step || detail.current_step || ''
}
