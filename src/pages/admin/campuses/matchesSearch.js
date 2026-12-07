/** True when every word of `query` appears in one of `fields` (case ignored). */
export function matchesSearch(query, ...fields) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const text = fields.filter(Boolean).join(' ').toLowerCase()
  return words.every((word) => text.includes(word))
}
