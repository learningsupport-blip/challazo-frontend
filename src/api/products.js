import { api } from './client'

const PATH = '/products'

function encode(value) {
  return encodeURIComponent(String(value))
}

/** Product categories, as the API stores them, with the label shown to admins. */
export const PRODUCT_CATEGORIES = {
  NIAT: 'NIAT',
  NON_NIAT: 'NON_NIAT',
  GENERAL: 'GENERAL',
}

export const PRODUCT_CATEGORY_LABELS = {
  [PRODUCT_CATEGORIES.NIAT]: 'NIAT',
  [PRODUCT_CATEGORIES.NON_NIAT]: 'Non NIAT',
  [PRODUCT_CATEGORIES.GENERAL]: 'General',
}

/**
 * The NxtWave product a student belongs to (NIAT, NxtWave Academy, ...).
 *
 * `list` is public: the sign-up dropdown reads it before anyone has a session.
 * It returns active products only, and never the General product. Everything
 * else is admin-only (custom roles need Product Management).
 */
export const productsApi = {
  list: (options) => api.get(PATH, options),

  /** Every product, including inactive ones and General. */
  adminList: (options) => api.get(`${PATH}/admin`, options),

  /**
   * Body: `{ name, category, associate_all_niat_campuses, profile_verification_enabled, is_active }`.
   * 409 PRODUCT_EXISTS / GENERAL_PRODUCT_EXISTS, 400 ASSOCIATE_ALL_NIAT_ONLY.
   */
  create: (payload, options) => api.post(PATH, payload, options),

  /** Partial update. 409 PRODUCT_HAS_USERS (category change) / GENERAL_PRODUCT_LOCKED. */
  update: (productId, payload, options) => api.patch(`${PATH}/${encode(productId)}`, payload, options),

  /** 409 PRODUCT_HAS_USERS while students use it: deactivate it instead. */
  remove: (productId, options) => api.delete(`${PATH}/${encode(productId)}`, options),
}
