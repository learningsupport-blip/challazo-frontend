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

const REGISTERED_BADGE = `${BADGE} inline-flex items-center gap-1 border-emerald-600/30 bg-emerald-600/10 text-emerald-600`

/**
 * Register / ✓ Registered / not eligible, for one hackathon.
 *
 * `variant="card"` is the compact form on the dashboard card (kept above the
 * card's stretched link); `variant="page"` is the detail page. `onRegistered`
 * runs once POST /register succeeds; `onCancelled` once DELETE /register
 * succeeds (the page variant offers "Cancel registration").
 */
export default function RegistrationStatus({
  hackathon,
  variant = 'page',
  onRegistered,
  onCancelled,
}) {
  // null: follow the server's is_registered; true / false: changed here.
  const [registered, setRegistered] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // A register refused as NOT_ELIGIBLE (rules changed since the page loaded).
  const [refusedReason, setRefusedReason] = useState(null)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState('')

  if (!needsRegistration(hackathon)) return null

  const isCard = variant === 'card'
  const isRegistered = registered ?? hackathon.is_registered === true
  const notEligible = !isRegistered && (hackathon.is_eligible === false || refusedReason !== null)
  const reason = notEligibleReasonText(refusedReason || hackathon.not_eligible_reason)

  const register = async (event) => {
    event?.preventDefault?.()
    event?.stopPropagation?.()
    setBusy(true)
    setError('')
    const result = await hackathonsApi.register(hackathon.id).catch((err) => {
      if (participationErrorCode(err) === 'NOT_ELIGIBLE') {
        setRefusedReason(err?.data?.detail?.reason || '')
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
    return (
      <div className="stack-sm">
        <div className="flex flex-wrap items-center gap-2">
          {badge}
          <Button
            type="button"
            variant="secondary"
            size="sm"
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
        <div className="flex items-start gap-1.5 text-[12.5px] text-muted" role="status">
          <Icon name="alert" size={14} className="mt-[2px] shrink-0" />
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

  return (
    <div className={isCard ? 'relative z-10 flex flex-col items-start gap-1.5' : 'stack-sm'}>
      {!isCard && (
        <p className="text-sm text-muted">
          Register for this hackathon to enroll, form or join a team, and submit.
        </p>
      )}
      <Button
        type="button"
        variant="accent"
        size={isCard ? 'sm' : undefined}
        loading={busy}
        onClick={register}
      >
        Register
      </Button>
      {error && (isCard ? <span className="field__error">{error}</span> : <Alert variant="danger">{error}</Alert>)}
    </div>
  )
}
