import { useCallback, useEffect, useState } from 'react'
import { hackathonsApi } from '../../api/hackathons'
import { useAsync } from '../../hooks/useAsync'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Icon from '../ui/Icon'
import Spinner, { LoadingBlock } from '../ui/Spinner'
import Input from '../ui/Input'
import OtpInput from '../auth/OtpInput'
import JoinCodePanel from './JoinCodePanel'
import TeamRoster from './TeamRoster'
import { teamModeFallbackLabel, teamSizeMode } from '../../utils/hackathons'
import { DEFAULT_START_TIME, formatScheduleMoment } from '../../utils/schedule'
import { participationErrorCode, participationErrorMessage, shouldRefetchParticipation } from './errorCodes'
import {
  isRoundAwaitingRelease,
  isRoundLive,
  isSubmissionLimitReached,
  roundDisplayName,
  roundOpensText,
  roundPendingReleaseText,
} from './roundStatus'

/**
 * Per-hackathon enrollment gate.
 *
 * Drives GET /participation and renders whichever state the backend reports:
 * solo enroll, leader/member choice, the leader's join code + roster, or a
 * member's roster. `onState` fires with the participation payload on every
 * load, so the caller can both reveal a submit entry point when can_submit is
 * true and hide submission fields entirely when it is false.
 *
 * `pending_action` from the backend is the source of truth for what to show —
 * the client never infers enrollment state from its own last action.
 *
 * Change choice appears only while `can_revert` is true. The revert answers
 * with the participation object as it was before choosing, which replaces the
 * loaded one directly so the role buttons redraw from it.
 */
/** Actions the panel renders a step for; anything else falls back to team size. */
const KNOWN_PENDING_ACTIONS = [
  'solo_enroll',
  'choose_role',
  'complete_team',
  'round_not_open',
  // The hackathon's own window (date + IST clock) is not open yet / has ended.
  'hackathon_not_open',
  'hackathon_closed',
]

/** Shown while the student has not registered for a hackathon that requires it. */
const REGISTER_HINT ='Register to take part'

export default function ParticipationPanel({
  hackathonId,
  roundIndex = 0,
  round,
  onState,
  // Registration required and not done yet: enroll, team and submit are off.
  locked = false,
}) {
  // An unreleased round rejects /participation by design, so don't ask: the
  // request can only come back as an error the student can do nothing about.
  const awaitingRelease = isRoundAwaitingRelease(round)
  const fetcher = useCallback(
    (options) => hackathonsApi.participation(hackathonId, roundIndex, options),
    [hackathonId, roundIndex],
  )
  const { data, loading, error, reload, setData } = useAsync(fetcher, {
    enabled: Boolean(hackathonId) && !awaitingRelease,
  })

  const [busy, setBusy] = useState('')
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [choice, setChoice] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [teamName, setTeamName] = useState('')
  const [issuedCode, setIssuedCode] = useState(null)
  const [confirmRevert, setConfirmRevert] = useState(false)

  useEffect(() => {
    if (data && onState) onState(data)
  }, [data, onState])

  const run = async (key, fn, successNotice) => {
    setBusy(key)
    setActionError('')
    setNotice('')
    try {
      const result = await fn()
      if (successNotice) setNotice(successNotice)
      await reload()
      return result
    } catch (err) {
      setActionError(participationErrorMessage(err))
      // Codes like ALREADY_ENROLLED / TEAM_REQUIRED mean this view is stale.
      if (shouldRefetchParticipation(err)) {
        setChoice('')
        await reload()
      }
      return null
    } finally {
      setBusy('')
    }
  }

  const revert = async () => {
    setBusy('revert')
    setActionError('')
    setNotice('')
    try {
      const next = await hackathonsApi.revertEnrollment(hackathonId, roundIndex)
      // Start the choice over from nothing: no half-typed name, code or pick.
      setChoice('')
      setTeamName('')
      setJoinCode('')
      setIssuedCode(null)
      setConfirmRevert(false)
      if (next && typeof next === 'object') setData(next)
      else await reload()
      setNotice('Your choice was undone. Choose again how you are taking part.')
    } catch (err) {
      setActionError(participationErrorMessage(err))
      setConfirmRevert(false)
      if (shouldRefetchParticipation(err)) await reload()
    } finally {
      setBusy('')
    }
  }

  const roundName = roundDisplayName(round, roundIndex)

  // Not an error state: the round has not started yet. Say when it opens rather
  // than reporting a failure the student can do nothing about.
  if (awaitingRelease) {
    return (
      <Alert variant="info" title={`${roundName} is not open yet`}>
        {roundOpensText(round)}
      </Alert>
    )
  }

  if (loading && !data) return <LoadingBlock label="Checking your enrollment…" />

  // The schedule says this round is running, but the backend has not released
  // it. Name that gap instead of repeating "not open yet" on a day the dates
  // say it is open — the student needs to know it is waiting on an admin.
  if (error && !data && participationErrorCode(error) === 'ROUND_NOT_PUBLISHED') {
    return (
      <Alert variant="warning" title={`${roundName} has not been released yet`}>
        {roundPendingReleaseText(round)}
      </Alert>
    )
  }

  if (error && !data) {
    return (
      <Alert variant="danger" title="Unable to load your enrollment">
        {participationErrorMessage(error, 'Could not load your enrollment.')}
      </Alert>
    )
  }

  if (!data) return null

  const { enrolled, role, team, pending_action: pendingAction } = data
  // The round's team rule, from the payload — never from max_team_size alone:
  // an open round has max_team_size null, which must not read as one person.
  const mode = teamSizeMode(data)
  const isSingle = mode === 'single'
  const isOpen = mode === 'open'
  const minTeamSize = Number(data.min_team_size) || 1
  const maxTeamSize = data.max_team_size == null ? null : Number(data.max_team_size)
  const exactSize = maxTeamSize != null && minTeamSize === maxTeamSize

  // pending_action is the backend's instruction and is honoured whenever it is
  // one we know. When it is missing or named something else, fall back to the
  // round's team size: previously an unrecognised value rendered the header and
  // nothing else, so a team round silently offered no way to enroll at all.
  const unknownAction = !KNOWN_PENDING_ACTIONS.includes(pendingAction)
  const showSoloEnroll =
    !enrolled && (pendingAction === 'solo_enroll' || (unknownAction && isSingle))
  const showRoleChoice =
    !enrolled && !choice && (pendingAction === 'choose_role' || (unknownAction && !isSingle))
  const activeCode = issuedCode || team?.join_code || null

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">
          {data.round_title ? `Participation · ${data.round_title}` : 'Participation'}
        </span>
        <p className="mt-1 text-[15px] font-medium text-ink">
          {data.team_mode_label || teamModeFallbackLabel(data)}
          {enrolled && role ? ` · You are the ${role}` : ''}
        </p>
      </div>
      {enrolled && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/30 bg-emerald-600/10 px-3 py-1.5 text-sm font-semibold text-emerald-600">
          <Icon name="checkCircle" size={16} />
          Enrolled
        </span>
      )}
    </div>
  )

  // Attempts are counted per round, and a first submission does not
  // necessarily mean the last: `already_submitted` stays true while more are
  // allowed, so the cap is read from these three fields instead.
  // A sized team round is a range: any size from min to max may submit, and
  // the roster only counts as full at the top of it. An open round has no top.
  const teamRule = isOpen
    ? 'You can submit alone, or form a team of any size.'
    : exactSize
      ? `Teams of exactly ${maxTeamSize}.`
      : `Teams of ${minTeamSize} to ${maxTeamSize} (the leader included).`

  const maxSubmissions = Number(data.max_submissions) || 0
  const submissionCount = Number(data.submission_count) || 0
  const limitReached = isSubmissionLimitReached(data)

  return (
    <section className="stack-md rounded-drop border border-hairline bg-surface p-5">
      {header}

      {enrolled && maxSubmissions > 0 && data.round_open !== false && (
        <p className="text-sm text-muted">
          Submissions: <strong className="text-ink">{submissionCount}</strong> of {maxSubmissions}
        </p>
      )}

      {/* Stands in for the submit action, which the caller drops once the cap
          is spent. The wording differs for a member, so it comes from the
          backend rather than being composed here. */}
      {enrolled && limitReached && (
        <Alert variant="warning">
          {data.block_reason || 'You cannot resubmit. You have exhausted the submission limit.'}
        </Alert>
      )}

      {isRoundLive(round) && !limitReached && (
        <Alert variant="success" title={`${roundName} is live now`}>
          You can do your submission for this round.
        </Alert>
      )}

      {locked && (
        <p className="flex items-center gap-1.5 text-sm font-medium text-ink" role="note">
          <Icon name="info" size={15} />
          {REGISTER_HINT}
        </p>
      )}

      {actionError && <Alert variant="danger">{actionError}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}

      {/* ---------------------------- Solo enroll --------------------------- */}
      {showSoloEnroll && (
        <div className="stack-sm">
          <p className="text-sm text-muted">Only one student can submit for this round.</p>
          <Button
            type="button"
            variant="accent"
            loading={busy === 'solo'}
            disabled={locked}
            onClick={() => run('solo', () => hackathonsApi.enrollSolo(hackathonId, roundIndex))}
          >
            Enroll &amp; Submit
          </Button>
        </div>
      )}

      {/* ------------------------- Leader / member pick --------------------- */}
      {showRoleChoice && (
        <div className="stack-sm">
          <p className="text-sm text-muted">{teamRule} How are you taking part?</p>
          <div className="flex flex-wrap gap-2">
            {/* Submitting alone is only for a no-fixed-size round; a sized
                team round rejects it (TEAM_REQUIRED). */}
            {isOpen && (
              <Button
                type="button"
                variant="accent"
                loading={busy === 'solo'}
                disabled={locked}
                onClick={() => run('solo', () => hackathonsApi.enrollSolo(hackathonId, roundIndex))}
              >
                Submit alone
              </Button>
            )}
            <Button
              type="button"
              variant={isOpen ? 'secondary' : 'accent'}
              disabled={locked}
              onClick={() => setChoice('leader')}
            >
              I am Team Leader
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={locked}
              onClick={() => setChoice('member')}
            >
              I am Team Member
            </Button>
          </div>
        </div>
      )}

      {/* --------------------------- Create a team -------------------------- */}
      {/* The name is collected before any join code exists — the backend needs
          it on create, and it is what members and evaluators see. */}
      {!enrolled && choice === 'leader' && (
        <div className="stack-sm">
          <p className="text-[15px] font-medium text-ink">Create your team</p>
          <Input
            label="Team name"
            required
            maxLength={100}
            autoFocus
            value={teamName}
            onChange={(event) => setTeamName(event.target.value)}
            hint="Visible to your members and to evaluators."
            placeholder="Alpha Squad"
          />
          <p className="text-sm text-muted">
            After this you get a six-digit join code to share. Codes last five minutes and you can
            generate a new one at any time.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="accent"
              loading={busy === 'create'}
              disabled={!teamName.trim() || locked}
              onClick={async () => {
                const result = await run('create', () =>
                  hackathonsApi.createTeam(hackathonId, roundIndex, teamName),
                )
                if (result?.join_code) setIssuedCode(result.join_code)
              }}
            >
              Create team
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setChoice('')
                setTeamName('')
                setActionError('')
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {/* ----------------------------- Join a team -------------------------- */}
      {!enrolled && choice === 'member' && (
        <div className="stack-sm">
          <p className="text-sm text-muted">Enter the six-digit code from your team leader.</p>
          <OtpInput
            label="Team join code"
            value={joinCode}
            onChange={setJoinCode}
            disabled={busy === 'join'}
            invalid={Boolean(actionError)}
            autoFocus
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="accent"
              loading={busy === 'join'}
              disabled={joinCode.length !== 6 || locked}
              onClick={async () => {
                const ok = await run(
                  'join',
                  () => hackathonsApi.joinTeam(hackathonId, roundIndex, joinCode),
                  'You joined successfully.',
                )
                if (ok) setJoinCode('')
              }}
            >
              Join team
            </Button>
            <Button type="button" variant="ghost" onClick={() => setChoice('')}>
              Back
            </Button>
          </div>
        </div>
      )}

      {/* ------------------------------ Enrolled ---------------------------- */}
      {enrolled && team && (
        <div className="stack-md">
          {team.team_name && (
            <div>
              <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">
                Team
              </span>
              <h3 className="mt-1 text-[18px] font-semibold tracking-[-0.015em] text-ink">
                {team.team_name}
              </h3>
            </div>
          )}

          <TeamRoster team={team} minMembers={minTeamSize} />

          {role === 'leader' && !team.is_full && (
            <JoinCodePanel
              joinCode={activeCode}
              refreshing={busy === 'code'}
              onRefresh={async () => {
                const result = await run('code', () => hackathonsApi.refreshJoinCode(hackathonId, roundIndex))
                if (result?.join_code) setIssuedCode(result.join_code)
                else if (result?.code) setIssuedCode(result)
              }}
            />
          )}

          {role === 'leader' && team.is_full && (
            <p className="text-sm text-muted">
              Your team is full — no more members can join.
            </p>
          )}

          {role === 'member' && (
            <Alert variant="info">Only your team leader can submit for this hackathon.</Alert>
          )}
        </div>
      )}

      {enrolled && pendingAction === 'complete_team' && (
        <Alert variant="warning" title="Team not complete">
          {/* The gap is to the minimum, not the maximum: a 2–6 team can submit
              at two and still add people afterwards. */}
          {data.block_reason ||
            (exactSize
              ? `This team must have exactly ${maxTeamSize} members before you can submit. Share the join code below.`
              : `This team must have ${minTeamSize} to ${maxTeamSize} members before you can submit. Share the join code below.`)}
        </Alert>
      )}

      {enrolled && pendingAction === 'round_not_open' && (
        <Alert variant="info" title="Round not open yet">
          {data.block_reason ||
            (data.round_start_date
              ? `Opens on ${formatScheduleMoment(data.round_start_date, data.round_start_time, DEFAULT_START_TIME)}. Your team is set — come back then to submit.`
              : 'Your team is set. You can submit once this round opens.')}
        </Alert>
      )}

      {pendingAction === 'hackathon_not_open' && (
        <Alert variant="info" title="Hackathon not open yet">
          {data.block_reason ||
            'Submissions open when the hackathon starts. You can still form your team now.'}
        </Alert>
      )}

      {pendingAction === 'hackathon_closed' && (
        <Alert variant="warning" title="Hackathon closed">
          {data.block_reason || 'This hackathon has ended. Submissions and team changes are closed.'}
        </Alert>
      )}

      {/* Enrolled on your own: a single-person round, or "Submit alone" on
          an open one. */}
      {enrolled && !team && (
        <p className="text-sm text-muted">You are enrolled and can submit whenever you are ready.</p>
      )}

      {/* ---------------------------- Change choice ------------------------- */}
      {enrolled && data.can_revert === true && (
        <div className="stack-sm border-t border-hairline pt-4">
          {confirmRevert ? (
            <>
              <p className="text-sm text-ink">
                {role === 'leader'
                  ? `This deletes ${team?.team_name ? `“${team.team_name}”` : 'your team'} and its join code.`
                  : role === 'member'
                    ? `You leave ${team?.team_name ? `“${team.team_name}”` : 'your team'}. The leader and the rest of the team stay.`
                    : 'This removes your enrollment.'}{' '}
                You can then choose again.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="danger" size="sm" loading={busy === 'revert'} onClick={revert}>
                  Change choice
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy === 'revert'}
                  onClick={() => setConfirmRevert(false)}
                >
                  Keep my choice
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted">Picked the wrong option? You can change it until anything is submitted.</p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={Boolean(busy)}
                onClick={() => {
                  setActionError('')
                  setNotice('')
                  setConfirmRevert(true)
                }}
              >
                Change choice
              </Button>
            </div>
          )}
        </div>
      )}

      {busy && !loading && (
        <span className="inline-flex items-center gap-2 text-sm text-muted">
          <Spinner size="sm" />
          Working…
        </span>
      )}
    </section>
  )
}
