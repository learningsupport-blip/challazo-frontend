import { formatFileSize } from './format'

/*
 * The video rules the backend uses for resource uploads, the same as student
 * demo videos (app/utils/video_upload.py). Super Admin cannot call the
 * students' accepted-video-types route, so they are copied here; the backend
 * still checks every upload.
 */
const ALLOWED_VIDEO_TYPES = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-matroska': '.mkv',
  'video/mpeg': '.mpeg',
  'video/ogg': '.ogv',
  'video/x-msvideo': '.avi',
}

// What browsers and file pickers send instead of the types above. An empty
// value means "ignore the type and go by the file name".
const MIME_ALIASES = {
  'video/x-webm': 'video/webm',
  'application/webm': 'video/webm',
  'video/avi': 'video/x-msvideo',
  'application/octet-stream': '',
  'binary/octet-stream': '',
}

export const RESOURCE_VIDEO_MAX_BYTES = 500 * 1024 * 1024

/** For <input type="file" accept>: every allowed type and extension. */
export const RESOURCE_VIDEO_ACCEPT = [
  ...Object.keys(ALLOWED_VIDEO_TYPES),
  ...Object.values(ALLOWED_VIDEO_TYPES),
]
  .sort()
  .join(',')

const FORMAT_NAMES = 'MP4, MOV, WebM, MKV, MPEG, OGV or AVI'

/** Shown under the picker, like the student upload. */
export const RESOURCE_VIDEO_HINT = `Accepted video formats: ${FORMAT_NAMES} · Maximum ${formatFileSize(RESOURCE_VIDEO_MAX_BYTES)}`

function knownType(file) {
  const base = String(file?.type || '').split(';')[0].trim().toLowerCase()
  const mime = ALLOWED_VIDEO_TYPES[base] ? base : MIME_ALIASES[base]
  if (mime) return mime
  const name = String(file?.name || '').toLowerCase()
  const dot = name.lastIndexOf('.')
  const extension = dot === -1 ? '' : name.slice(dot)
  return Object.keys(ALLOWED_VIDEO_TYPES).find((type) => ALLOWED_VIDEO_TYPES[type] === extension) || ''
}

/** Why this file cannot be uploaded, or '' when it can. */
export function resourceVideoError(file) {
  if (!file) return 'Choose a video to upload.'
  if (!file.size) return 'The selected video is empty. Choose another file.'
  if (!knownType(file)) return `Choose a video file: ${FORMAT_NAMES}.`
  if (file.size > RESOURCE_VIDEO_MAX_BYTES) {
    return `Choose a video smaller than ${formatFileSize(RESOURCE_VIDEO_MAX_BYTES)}. The selected file is ${formatFileSize(file.size)}.`
  }
  return ''
}
