import { Link } from 'react-router-dom'
import { BTN_BASE, BTN_VOLT } from '../drop/theme'
import Icon from '../ui/Icon'
import RegistrationStatus from './RegistrationStatus'
import { needsRegistration } from './registrationRules'

/** The card's one main button; it opens the hackathon. */
const MAIN_ACTION = `${BTN_VOLT} min-h-9 px-3.5 text-[13px]`

/** "✓ Registered" beside it: the same size, outlined in the accent's edge colour. */
const REGISTERED_BOX = `${BTN_BASE} min-h-9 grow gap-1! px-2! whitespace-nowrap text-[13px] border-volt-edge bg-surface font-semibold text-ink`

/** Continue to hackathon, tight enough to sit on one row with Registered. */
const CONTINUE_ACTION = `${MAIN_ACTION} grow gap-1! px-2! whitespace-nowrap`

/** Shown while the student can still register: it opens the page that has Register. */
const VIEW_AND_REGISTER = 'View & register'

/** Main button classes by label; the rest use MAIN_ACTION. View details fills the row under its note. */
const ACTION_CLASS = {
  'Continue to hackathon': CONTINUE_ACTION,
  'View details': `${MAIN_ACTION} grow`,
}

/** The main button text, by registration state. */
function cardActionLabel(hackathon) {
  if (!needsRegistration(hackathon)) return 'View hackathon'
  if (hackathon.is_registered === true) return 'Continue to hackathon'
  if (hackathon.is_eligible === false) return 'View details'
  if (hackathon.registration_full === true) return 'View details'
  return VIEW_AND_REGISTER
}

/**
 * A hackathon card's actions for a student, the same on every card: View &
 * register; ✓ Registered and Continue to hackathon; or the not eligible /
 * full note and View details. The card never registers by itself: that is
 * the Register button on the hackathon page.
 *
 * Renders flex items for the parent's wrapping row. With `to`, the main
 * button is a link there; without it, it is a label inside a card whose
 * stretched link already opens the hackathon.
 */
export default function HackathonCardActions({ hackathon, to }) {
  const actionLabel = cardActionLabel(hackathon)
  const spotsLeft =
    Number.isInteger(hackathon.spots_left) && hackathon.spots_left > 0 ? hackathon.spots_left : null
  const mainClass = ACTION_CLASS[actionLabel] || MAIN_ACTION
  const mainContent = (
    <>
      {actionLabel === 'Continue to hackathon' && <Icon name="rocket" size={14} />}
      {actionLabel === 'View details' && <Icon name="eye" size={15} />}
      {actionLabel}
      <Icon name="arrowRight" size={14} />
    </>
  )

  return (
    <>
      {needsRegistration(hackathon) && actionLabel === 'Continue to hackathon' && (
        <span className={`${REGISTERED_BOX} pointer-events-none`} role="status">
          <Icon name="checkCircle" size={15} className="text-emerald-600" />
          Registered
        </span>
      )}
      {needsRegistration(hackathon) && actionLabel === 'View details' && (
        // Not eligible / full: the explanation takes its own line.
        <div className="basis-full">
          <RegistrationStatus hackathon={hackathon} variant="card" />
        </div>
      )}
      {to ? (
        <Link to={to} className={mainClass}>
          {mainContent}
        </Link>
      ) : (
        <span className={`${mainClass} pointer-events-none`} aria-hidden="true">
          {mainContent}
        </span>
      )}
      {actionLabel === VIEW_AND_REGISTER && spotsLeft !== null && (
        <span className="text-[12.5px] text-muted">
          {spotsLeft === 1 ? '1 spot left' : `${spotsLeft} spots left`}
        </span>
      )}
    </>
  )
}
