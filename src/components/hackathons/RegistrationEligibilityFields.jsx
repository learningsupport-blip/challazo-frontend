import { PRODUCT_CATEGORY_LABELS } from '../../api/products'
import Icon from '../ui/Icon'
import Input from '../ui/Input'
import { SelectionCard } from './HackathonVisibilityPanel'
import {
  isBatchChecked,
  isCampusChecked,
  isProductChecked,
  maxRegistrationsError,
  niatSelected,
  setAllBatches,
  setAllCampuses,
  setAllProducts,
  shownCampuses,
  toggleBatch,
  toggleCampus,
  toggleProduct,
} from './registrationRules'

/**
 * "Who can join": products, the Registration required switch, the optional
 * maximum registrations, and — only when
 * NIAT is among the products — the eligible campuses, then their batches
 * grouped by campus. Shared by the create wizard and Settings → Registration.
 * Rules live in registrationRules.js.
 */
export default function RegistrationEligibilityFields({
  form,
  onChange,
  products,
  campuses,
  disabled = false,
  /** A limit refused by the API (MAX_BELOW_CURRENT), shown on the field. */
  limitError = '',
}) {
  const showNiat = niatSelected(form, products)

  const productGroups = [
    {
      key: 'all',
      label: '',
      rows: products.map((product) => ({
        id: product.id,
        primary: product.name || product.id,
        secondary: [
          PRODUCT_CATEGORY_LABELS[product.category] || product.category,
          product.is_active === false ? 'Off' : '',
        ]
          .filter(Boolean)
          .join(' · '),
      })),
    },
  ]
  const campusGroups = [
    {
      key: 'all',
      label: '',
      rows: campuses.map((campus) => ({
        id: campus.id,
        primary: campus.name || campus.display_label || campus.id,
        secondary: campus.name ? campus.location : '',
      })),
    },
  ]
  const batchGroups = shownCampuses(form, campuses)
    .filter((campus) => campus.batches?.length)
    .map((campus) => ({
      key: campus.id,
      label: campus.display_label || campus.name || campus.id,
      rows: campus.batches.map((batch) => ({ id: batch.id, primary: batch.name || batch.id })),
    }))

  return (
    <div className="stack-md">
      <SelectionCard
        icon="gift"
        title="Products"
        allLabel="All products"
        allOn={form.allProducts}
        onAll={(on) => onChange(setAllProducts(form, on))}
        groups={productGroups}
        isChecked={(id) => isProductChecked(form, id)}
        onToggle={(id) => onChange(toggleProduct(form, id, products))}
        empty="No products yet. Add them in Product Management."
        disabled={disabled}
      />

      <label className="hackathon-video-toggle">
        <input
          type="checkbox"
          checked={form.registrationRequired}
          disabled={disabled}
          onChange={(event) => onChange({ ...form, registrationRequired: event.target.checked })}
        />
        <span>
          <strong>Registration required</strong>
          <small>
            Students must register before they can enroll, form or join a team, or submit.
          </small>
        </span>
      </label>

      <div className="max-w-xs">
        <Input
          label="Maximum registrations"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          hint="Leave empty for no limit."
          value={form.maxRegistrations}
          disabled={disabled}
          onChange={(event) => onChange({ ...form, maxRegistrations: event.target.value })}
          error={maxRegistrationsError(form) || limitError}
        />
      </div>

      {showNiat && (
        <div className="stack-sm">
          <p className="text-[13px] font-semibold text-ink">Registration eligibility (NIAT)</p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SelectionCard
              icon="university"
              title="Campuses"
              allLabel="All NIAT campuses"
              allOn={form.allCampuses}
              onAll={(on) => onChange(setAllCampuses(form, on, campuses))}
              groups={campusGroups}
              isChecked={(id) => isCampusChecked(form, id)}
              onToggle={(id) => onChange(toggleCampus(form, id, campuses))}
              empty="No NIAT campuses yet. Add them in NIAT Campus Management."
              disabled={disabled}
            />
            <SelectionCard
              icon="calendar"
              title="Batches"
              allLabel="All batches"
              allOn={form.allBatches}
              onAll={(on) => onChange(setAllBatches(form, on))}
              groups={batchGroups}
              isChecked={(id) => isBatchChecked(form, id)}
              onToggle={(id) => onChange(toggleBatch(form, id, campuses))}
              empty={
                form.allCampuses
                  ? 'No batches yet. Add them in NIAT Campus Management.'
                  : 'Select a campus to see its batches.'
              }
              disabled={disabled}
            />
          </div>
        </div>
      )}

      <p className="flex items-center gap-1.5 text-[12.5px] text-muted">
        <Icon name="info" size={14} />
        Students who don&apos;t match can see the hackathon but can&apos;t register.
      </p>
    </div>
  )
}
