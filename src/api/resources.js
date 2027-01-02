import { api } from './client'

const encode = (value) => encodeURIComponent(String(value))

/** Resources: short hackathon-skill videos. The /admin routes are Super Admin only. */
export const resourcesApi = {
  /** Every resource, hidden ones too, sorted by order, each with `video_play_url`. */
  adminList: (options) => api.get('/admin/resources', options),
  /** The topics as [{ key, name }], "other" last. */
  topics: (options) => api.get('/admin/resources/topics', options),
  /** Per resource: [{ resource_id, opened_count, completed_count, ... }]. */
  progress: (options) => api.get('/admin/resources/progress', options),
  /**
   * A signed upload link for a new video: { upload_url, video_path,
   * required_headers, max_upload_bytes, ... }. PUT the file there, then send
   * video_path to create or update.
   */
  uploadUrl: (file, options) =>
    api.post(
      '/admin/resources/upload-url',
      { filename: file.name, content_type: file.type || null, size: file.size },
      options,
    ),
  /** { title, description, video_path, topic, custom_topic }. */
  create: (payload, options) => api.post('/admin/resources', payload, options),
  /** Only the fields sent change; { is_hidden } alone hides or shows. */
  update: (resourceId, payload, options) =>
    api.patch(`/admin/resources/${encode(resourceId)}`, payload, options),
  remove: (resourceId, options) => api.delete(`/admin/resources/${encode(resourceId)}`, options),
  /** Save the whole order: every id exactly once, first to last. */
  reorder: (ids, options) => api.put('/admin/resources/order', { ids }, options),

  /** Student: visible resources in order, each with `status` and `video_play_url`. */
  list: (options) => api.get('/resources', options),
  /** Student: status is 'opened' or 'completed'. */
  setProgress: (resourceId, status, options) =>
    api.post(`/resources/${encode(resourceId)}/progress`, { status }, options),
}
