/**
 * Selection rules for "Who can join" (the create wizard step and the Settings
 * Registration panel), kept apart from the UI so they can be tested alone.
 *
 * Products decide who can see and register. Campuses and batches only matter
 * when a NIAT product is selected, and only for NIAT students. "All" on a side
 * is saved as an empty list, which the API reads as every campus / batch.
 *
 * Form state: { registrationRequired, allProducts, productIds: Set,
 * allCampuses, campusIds: Set, allBatches, batchIds: Set, maxRegistrations }.
 * maxRegistrations is the input's text: '' means no limit (sent as null).
 *
 * Options: products [{ id, name, category, is_active }] and campuses
 * [{ id, name, location, display_label, batches: [{ id, name }] }] — the shape
 * GET /hackathons/{id}/registration-settings returns.
 */

const ids = (rows) => rows.map((row) => row.id)

export const NIAT_CATEGORY = 'NIAT'

/** A fresh form: open to every product, registration on, every campus and batch. */
export function emptyRegistrationForm() {
  return {
    registrationRequired: true,
    allProducts: true,
    productIds: new Set(),
    allCampuses: true,
    campusIds: new Set(),
    allBatches: true,
    batchIds: new Set(),
    maxRegistrations: '',
  }
}

/** Form state from saved values (a settings response, or a draft's products). */
export function registrationFormFrom(saved = {}) {
  const campusIds = Array.isArray(saved.eligible_university_ids) ? saved.eligible_university_ids : []
  const batchIds = Array.isArray(saved.eligible_batch_ids) ? saved.eligible_batch_ids : []
  const productIds = Array.isArray(saved.product_ids) ? saved.product_ids : []
  return {
    registrationRequired: saved.registration_required !== false,
    allProducts: saved.all_products !== false,
    productIds: new Set(productIds),
    allCampuses: campusIds.length === 0,
    campusIds: new Set(campusIds),
    allBatches: batchIds.length === 0,
    batchIds: new Set(batchIds),
    maxRegistrations:
      Number.isInteger(saved.max_registrations) && saved.max_registrations > 0
        ? String(saved.max_registrations)
        : '',
  }
}

/** Why the "Maximum registrations" text cannot be saved, or '' when it can. */
export function maxRegistrationsError(form) {
  const text = String(form.maxRegistrations ?? '').trim()
  if (!text) return ''
  if (!/^\d+$/.test(text) || Number(text) < 1) {
    return 'Enter a whole number of 1 or more, or leave it empty'
  }
  return ''
}

/** The limit to send: a number, or null for no limit. */
function maxRegistrationsValue(form) {
  const text = String(form.maxRegistrations ?? '').trim()
  return text && !maxRegistrationsError(form) ? Number(text) : null
}

/** True when NIAT students can be in: all products, or a NIAT product is picked. */
export function niatSelected(form, products) {
  if (form.allProducts) return true
  return products.some((product) => product.category === NIAT_CATEGORY && form.productIds.has(product.id))
}

export function setAllProducts(form, on) {
  return { ...form, allProducts: on, productIds: new Set() }
}

export function toggleProduct(form, id, products) {
  const next = form.allProducts ? new Set(ids(products)) : new Set(form.productIds)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  const everyOne = products.length > 0 && products.every((row) => next.has(row.id))
  return { ...form, allProducts: everyOne, productIds: everyOne ? new Set() : next }
}

/** Campuses whose batches are offered: every one while "all campuses" is on. */
export function shownCampuses(form, campuses) {
  if (form.allCampuses) return campuses
  return campuses.filter((campus) => form.campusIds.has(campus.id))
}

/** Batch ids that may stay picked under the current campus choice. */
function shownBatchIds(form, campuses) {
  return new Set(shownCampuses(form, campuses).flatMap((campus) => ids(campus.batches || [])))
}

/** Drop picked batches whose campus is no longer selected. */
function pruneBatches(form, campuses) {
  if (form.allBatches) return form
  const allowed = shownBatchIds(form, campuses)
  return { ...form, batchIds: new Set([...form.batchIds].filter((id) => allowed.has(id))) }
}

export function setAllCampuses(form, on, campuses) {
  return pruneBatches({ ...form, allCampuses: on, campusIds: new Set() }, campuses)
}

export function toggleCampus(form, id, campuses) {
  const next = form.allCampuses ? new Set(ids(campuses)) : new Set(form.campusIds)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  const everyOne = campuses.length > 0 && campuses.every((row) => next.has(row.id))
  return pruneBatches(
    { ...form, allCampuses: everyOne, campusIds: everyOne ? new Set() : next },
    campuses,
  )
}

export function setAllBatches(form, on) {
  return { ...form, allBatches: on, batchIds: new Set() }
}

export function toggleBatch(form, id, campuses) {
  const shown = shownBatchIds(form, campuses)
  const next = form.allBatches ? new Set(shown) : new Set(form.batchIds)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  const everyOne = shown.size > 0 && [...shown].every((batchId) => next.has(batchId))
  return { ...form, allBatches: everyOne, batchIds: everyOne ? new Set() : next }
}

export function isProductChecked(form, id) {
  return form.allProducts || form.productIds.has(id)
}

export function isCampusChecked(form, id) {
  return form.allCampuses || form.campusIds.has(id)
}

export function isBatchChecked(form, id) {
  return form.allBatches || form.batchIds.has(id)
}

/**
 * The PUT body for registration-settings. Campuses and batches are sent only
 * while NIAT is in; a batch outside the selected campuses is never sent.
 */
export function registrationPayload(form, products, campuses) {
  const niat = niatSelected(form, products)
  const allowed = shownBatchIds(form, campuses)
  return {
    registration_required: form.registrationRequired,
    all_products: form.allProducts,
    product_ids: form.allProducts ? [] : [...form.productIds],
    eligible_university_ids: niat && !form.allCampuses ? [...form.campusIds] : [],
    eligible_batch_ids:
      niat && !form.allBatches ? [...form.batchIds].filter((id) => allowed.has(id)) : [],
    max_registrations: maxRegistrationsValue(form),
  }
}

/**
 * True when this student sees the registration UI: the hackathon requires it
 * and the response carries the student's own is_registered. Old hackathons
 * (registration_required false) and staff views show nothing new.
 */
export function needsRegistration(hackathon) {
  return hackathon?.registration_required === true && typeof hackathon.is_registered === 'boolean'
}

/** Why the form cannot be saved yet, or '' when it can. */
export function registrationBlocker(form, products, campuses) {
  if (!form.allProducts && form.productIds.size === 0) {
    return 'Select at least one product, or choose all products'
  }
  if (!niatSelected(form, products)) return ''
  if (!form.allCampuses && form.campusIds.size === 0) {
    return 'Select at least one campus, or choose all campuses'
  }
  if (!form.allBatches && registrationPayload(form, products, campuses).eligible_batch_ids.length === 0) {
    return 'Select at least one batch, or choose all batches'
  }
  return ''
}
