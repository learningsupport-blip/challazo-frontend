import { api } from './client'

const encode = (value) => encodeURIComponent(String(value))

/** Resources: short hackathon-skill videos. The /admin routes are Super Admin only. */
export const resourcesApi = {
  /** Every resource, hidden ones too, sorted by order. */
  adminList: (options) => api.get('/admin/resources', options),
  /** The fixed topics as [{ key, name }]. */
  topics: (options) => api.get('/admin/resources/topics', options),
  /** Per resource: [{ resource_id, opened_count, completed_count, ... }]. */
  progress: (options) => api.get('/admin/resources/progress', options),
  create: (payload, options) => api.post('/admin/resources', payload, options),
  /** Only the fields sent change; { is_hidden } alone hides or shows. */
  update: (resourceId, payload, options) =>
    api.patch(`/admin/resources/${encode(resourceId)}`, payload, options),
  remove: (resourceId, options) => api.delete(`/admin/resources/${encode(resourceId)}`, options),
  /** Save the whole order: every id, first to last. */
  reorder: (ids, options) => api.put('/admin/resources/order', { ids }, options),

  /** Student: visible resources in order, each with its own `status`. */
  list: (options) => api.get('/resources', options),
  /** Student: status is 'opened' or 'completed'. */
  setProgress: (resourceId, status, options) =>
    api.post(`/resources/${encode(resourceId)}/progress`, { status }, options),
}
