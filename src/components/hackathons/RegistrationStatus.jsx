import { useState } from 'react'
import { hackathonsApi } from '../../api/hackathons'
import { invalidateQueries } from '../../lib/queryCache'
import { BADGE } from '../drop/theme'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Icon from '../ui/Icon'
import Modal from '../ui/Modal'
import {
  NOT_ELIGIBLE_TITLE,
  notEligibleReasonText,
  participationErrorCode,
  participationErrorMessage,
} from './errorCodes'
import { needsRegistration } from './registrationRules'

const REGISTRATIONS_FULL_TEXT = 'Registrations are full'
// Warning style from the theme's red ("missing"): red text and border, red fill on hover.
const CANCEL_BUTTON =
  'border-missing text-missing hover:border-missing hover:bg-missing hover:text-white focus-visible:outline-missing'
const REGISTERED_BADGE = `${BADGE} inline-flex items-center gap-1 border-emerald-600/30 bg-emerald-600/10 text-emerald-600`
// Card note for not eligible / full: tinted with the theme's warning colours (as "Closing soon").
const CARD_NOTE =
  'flex gap-2 rounded-drop border border-[color-mix(in_srgb,var(--color-warn)_38%,transparent)] bg-warning-soft px-3 py-2.5 text-[12.5px]'

/**
 * Register / ✓ Registered / not eligible, for one hackathon.
 *
 * `variant="card"` is the compact form on the dashboard card (kept above the
 * card's stretched link); `variant="page"` is the detail page. `onRegistered`
 * runs once POST /register succeeds; `onCancelled` once DELETE /register
 * succeeds (once registered, the page variant shows only "Cancel registration";
 * the card shows the ✓ Registered badge). With a limit it
 * shows "N spots left", or "Registrations are full" instead of Register;
 * `onFull` runs when POST /register says REGISTRATIONS_FULL, so the caller
 * can load the hackathon again.
 */
export default function RegistrationStatus({
  hackathon,
  variant = 'page',
  onRegistered,
  onCancelled,
  onFull,
  /** Runs when POST /register is refused as NOT_ELIGIBLE. */
  onNotEligible,
  /** The page's own registered state (null: follow the server's is_registered). */
  registeredOverride = null,
}) {
  // null: follow registeredOverride / the server's is_registered; true / false: changed here.
  const [registered, setRegistered] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // A register refused as NOT_ELIGIBLE (rules changed since the page loaded).
  const [refusedReason, setRefusedReason] = useState(null)
  // A register refused as REGISTRATIONS_FULL.
  const [fullHere, setFullHere] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState('')

  if (!needsRegistration(hackathon)) return null

  const isCard = variant === 'card'
  const isRegistered = registered ?? registeredOverride ?? hackathon.is_registered === true
  const notEligible = !isRegistered && (hackathon.is_eligible === false || refusedReason !== null)
  const reason = notEligibleReasonText(refusedReason || hackathon.not_eligible_reason)
  // The server's registration_full / spots_left describe the page as loaded;
  // once the student registers or cancels here they are out of date.
  const loadedState = registered === null && registeredOverride === null
  const isFull =
    !isRegistered && (fullHere || (loadedState && hackathon.registration_full === true))
  const spotsLeft =
    loadedState && Number.isInteger(hackathon.spots_left) && hackathon.spots_left > 0
      ? hackathon.spots_left
      : null

  const register = async (event) => {
    event?.preventDefault?.()
    event?.stopPropagation?.()
    setBusy(true)
    setError('')
    const result = await hackathonsApi.register(hackathon.id).catch((err) => {
      const code = participationErrorCode(err)
      if (code === 'NOT_ELIGIBLE') {
        setRefusedReason(err?.data?.detail?.reason || '')
        onNotEligible?.()
      } else if (code === 'REGISTRATIONS_FULL') {
        setFullHere(true)
        invalidateQueries('hackathons')
        onFull?.()
      } else {
        setError(participationErrorMessage(err, 'Could not register. Try again.'))
      }
      return null
    })
    setBusy(false)
    if (!result) return
    setRegistered(true)
    // Lists and the detail page read is_registered from the API next time.
    invalidateQueries('hackathons')
    onRegistered?.(result)
  }

  const cancel = async () => {
    setCancelling(true)
    setCancelError('')
    const ok = await hackathonsApi.cancelRegistration(hackathon.id).then(
      () => true,
      (err) => {
        setCancelError(participationErrorMessage(err, 'Could not cancel your registration. Try again.'))
        return false
      },
    )
    setCancelling(false)
    setConfirmCancel(false)
    if (!ok) return
    setRegistered(false)
    invalidateQueries('hackathons')
    onCancelled?.()
  }

  if (isRegistered) {
    const badge = (
      <span className={REGISTERED_BADGE} role="status">
        <Icon name="check" size={13} />
        Registered
      </span>
    )
    if (isCard) return badge
    // The page shows only the way out; being registered is already implied.
    return (
      <div className="stack-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className={CANCEL_BUTTON}
            onClick={() => {
              setCancelError('')
              setConfirmCancel(true)
            }}
          >
            Cancel registration
          </Button>
        </div>
        {cancelError && <Alert variant="danger">{cancelError}</Alert>}
        <Modal
          open={confirmCancel}
          onClose={() => !cancelling && setConfirmCancel(false)}
          title="Cancel your registration for this hackathon?"
          footer={
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={cancelling}
                onClick={() => setConfirmCancel(false)}
              >
                No
              </Button>
              <Button type="button" variant="danger" loading={cancelling} onClick={cancel}>
                Yes
              </Button>
            </>
          }
        >
          <p className="text-sm text-muted">
            You will need to register again to enroll, join a team or submit.
          </p>
        </Modal>
      </div>
    )
  }

  if (notEligible) {
    if (isCard) {
      return (
        <div className={`${CARD_NOTE} items-start text-muted`} role="status">
          <Icon name="alert" size={15} className="mt-[1px] shrink-0 text-warn" />
          <span>
            <strong className="block font-medium text-ink">{NOT_ELIGIBLE_TITLE}</strong>
            {reason}
          </span>
        </div>
      )
    }
    return (
      <Alert variant="warning" title={NOT_ELIGIBLE_TITLE}>
        {reason || 'You can see this hackathon, but you cannot register for it.'}
      </Alert>
    )
  }

  if (isFull) {
    if (isCard) {
      return (
        <div className={`${CARD_NOTE} items-center font-medium text-ink`} role="status">
          <Icon name="alert" size={15} className="shrink-0 text-warn" />
          {REGISTRATIONS_FULL_TEXT}
        </div>
      )
    }
    return <Alert variant="warning">{REGISTRATIONS_FULL_TEXT}</Alert>
  }

  return (
    <div className={isCard ? 'relative z-10 flex flex-col items-start gap-1.5' : 'stack-sm'}>
      {!isCard && (
        <p className="text-sm text-muted">
          Register for this hackathon to enroll, form or join a team, and submit.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          type="button"
          variant="accent"
          size={isCard ? 'sm' : undefined}
          loading={busy}
          onClick={register}
        >
          Register
        </Button>
        {spotsLeft !== null && (
          <span className="text-[12.5px] text-muted">
            {spotsLeft === 1 ? '1 spot left' : `${spotsLeft} spots left`}
          </span>
        )}
      </div>
      {error && (isCard ? <span className="field__error">{error}</span> : <Alert variant="danger">{error}</Alert>)}
    </div>
  )
}
