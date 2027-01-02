/** Shown under the video link field, the same text the backend sends. */
export const VIDEO_LINK_ERROR = 'Enter a YouTube or Google Drive video link.'

/*
 * A copy of the backend's parse_video_link (app/utils/video_link.py), so the
 * form refuses exactly what the backend refuses. The link is split the way
 * Python's urllib.parse.urlsplit and parse_qs do, not with new URL(), which
 * would read some links differently.
 */

// Python's str.isspace() characters: what str.strip() removes.
const WS = '\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000'
const EDGE_SPACE = new RegExp(`^[${WS}]+|[${WS}]+$`, 'g')

const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*$/
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com'])
const YOUTUBE_SHORT_HOST = 'youtu.be'
const DRIVE_HOST = 'drive.google.com'

// Python's $ also matches before a final newline, so an id may end in one.
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}\n?$/
const DRIVE_ID = /^[A-Za-z0-9_-]{10,}\n?$/
// /shorts/<id> and /embed/<id>
const YOUTUBE_PATH = /^\/(?:shorts|embed)\/([^/]+)\/?\n?$/
// /file/d/<id>, /file/d/<id>/view, /file/d/<id>/preview ...
const DRIVE_FILE_PATH = /^\/file\/d\/([^/]+)(?:\/[^/]*)?\/?\n?$/

/** urlsplit's scheme, netloc, path and query (Python 3.12). */
function splitUrl(text) {
  // urlsplit drops leading C0 controls and spaces, and every tab and newline.
  let start = 0
  while (start < text.length && text.charCodeAt(start) <= 0x20) start += 1
  let url = text.slice(start).replace(/[\t\r\n]/g, '')
  let scheme = ''
  const colon = url.indexOf(':')
  if (colon > 0 && SCHEME.test(url.slice(0, colon))) {
    scheme = url.slice(0, colon).toLowerCase()
    url = url.slice(colon + 1)
  }
  let netloc = ''
  if (url.startsWith('//')) {
    const rest = url.slice(2)
    const end = rest.search(/[/?#]/)
    netloc = end === -1 ? rest : rest.slice(0, end)
    url = end === -1 ? '' : rest.slice(end)
  }
  url = url.split('#', 1)[0]
  const mark = url.indexOf('?')
  const path = mark === -1 ? url : url.slice(0, mark)
  const query = mark === -1 ? '' : url.slice(mark + 1)
  return { scheme, netloc, path, query }
}

/** Python's urllib.parse.unquote: %XX as UTF-8, bad bytes as U+FFFD, the rest kept. */
function unquote(text) {
  return text.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    const bytes = new Uint8Array(run.length / 3)
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(run.slice(i * 3 + 1, i * 3 + 3), 16)
    return new TextDecoder().decode(bytes)
  })
}

/** parse_qs(query).get(name)[0]: the first non-empty value, or ''. */
function firstQueryValue(query, name) {
  for (const pair of query.split('&')) {
    const equals = pair.indexOf('=')
    if (equals === -1 || equals === pair.length - 1) continue
    const key = unquote(pair.slice(0, equals).replace(/\+/g, ' '))
    if (key === name) return unquote(pair.slice(equals + 1).replace(/\+/g, ' '))
  }
  return ''
}

/** Strip only slashes at both ends, like Python's str.strip('/'). */
const stripSlashes = (text) => text.replace(/^\/+|\/+$/g, '')

/**
 * `{ provider, videoId }` for a YouTube or Google Drive video link, else null.
 * YouTube: watch?v=, youtu.be/, shorts/, embed/. Drive: /file/d/<id>/... and
 * open?id=<id>. Only https, and no user name, port or look-alike host such as
 * youtube.com.evil.com.
 */
export function parseVideoLink(value) {
  const text = String(value ?? '').replace(EDGE_SPACE, '')
  const { scheme, netloc, path, query } = splitUrl(text)
  if (scheme !== 'https') return null
  // No user, password or port: the whole netloc must be the host.
  const host = netloc.toLowerCase()

  if (YOUTUBE_HOSTS.has(host)) {
    const videoId =
      path.replace(/\/+$/, '') === '/watch'
        ? firstQueryValue(query, 'v')
        : (path.match(YOUTUBE_PATH)?.[1] ?? '')
    return YOUTUBE_ID.test(videoId) ? { provider: 'youtube', videoId } : null
  }

  if (host === YOUTUBE_SHORT_HOST) {
    const videoId = stripSlashes(path)
    return YOUTUBE_ID.test(videoId) ? { provider: 'youtube', videoId } : null
  }

  if (host === DRIVE_HOST) {
    const fileId =
      path.replace(/\/+$/, '') === '/open'
        ? firstQueryValue(query, 'id')
        : (path.match(DRIVE_FILE_PATH)?.[1] ?? '')
    return DRIVE_ID.test(fileId) ? { provider: 'drive', videoId: fileId } : null
  }

  return null
}

export function isVideoLink(value) {
  return parseVideoLink(value) !== null
}

/**
 * The address to play a saved video in a frame: YouTube's privacy-friendly
 * player, or Drive's preview page. null when the provider or id is missing.
 */
export function videoEmbedUrl(provider, videoId) {
  const id = String(videoId ?? '').trim()
  if (!id) return null
  if (provider === 'youtube') return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}`
  if (provider === 'drive') return `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`
  return null
}
