/**
 * Text helpers shared by the fold, the checks, the renderer and the glue.
 *
 * Everything here is pure and bounded: callers pass the largest string they are
 * willing to process and these helpers never walk a megabyte to produce a
 * one-line label.
 */

const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007]*(?:\u0007|\u001b\\)|[@-_])/g
const OSC = /\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g

/** Remove terminal escapes; lone carriage returns keep their last frame. */
export function stripAnsi(value) {
  if (typeof value !== 'string') return ''
  return value.replace(OSC, '').replace(ANSI, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

/** Collapse every whitespace run into one space. */
export function collapse(value) {
  return String(value ?? '').replace(/[\s\u00a0]+/g, ' ').trim()
}

/** Cut at a code-point boundary and append an ellipsis. */
export function truncate(value, max) {
  if (typeof value !== 'string' || max <= 0) return ''
  let count = 0
  let index = 0
  for (const char of value) {
    if (count >= max) return `${value.slice(0, index)}…`
    count += char === '\n' || char === '\r' ? 1 : 1
    index += char.length
  }
  return value
}

/** The last `max` characters of a string (bounded, for output tails). */
export function tail(value, max) {
  if (typeof value !== 'string') return ''
  return value.length <= max ? value : value.slice(value.length - max)
}

/** Escape text for HTML element content and quoted attributes. */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const SECRETS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[redacted-key]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[redacted-jwt]'],
  [/(?<![A-Za-z0-9])(?:sk|rk)-[A-Za-z0-9_-]{12,}/g, '[redacted-key]'],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[redacted-key]'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[redacted-key]'],
  [/(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![A-Za-z0-9])/g, '[redacted-key]'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/g, '[redacted-key]'],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[redacted-key]'],
  [/(?<![A-Za-z0-9])Bearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi, 'Bearer [redacted]'],
  [/([?&](?:token|access_token|api_key|apikey|signature|sig)=)[^&\s"']+/gi, '$1[redacted]'],
  [/(\bhttps?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, '$1[redacted]@'],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[redacted-email]'],
  [
    /(["']?(?:api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|passwd|pwd|token)["']?\s*[:=＝]\s*)(["']?)([^\s"',}]{6,})/gi,
    '$1$2[redacted]',
  ],
  [/((?:密码|密钥|口令|令牌)\s*[:：=＝]\s*)\S{3,}/g, '$1[redacted]'],
]

/** Mask the common secret shapes; safe to run on already-truncated text. */
export function redact(value, enabled = true) {
  if (!enabled || typeof value !== 'string' || value === '') return value
  let out = value
  for (const [pattern, replacement] of SECRETS) out = out.replace(pattern, replacement)
  return out
}

/** A one-line, optionally redacted, bounded label. */
export function oneLine(value, max, options = {}) {
  const bounded = truncate(typeof value === 'string' ? value : '', Math.max(max * 8, 600))
  const clean = collapse(stripAnsi(bounded))
  const masked = options.redact === false ? clean : redact(clean)
  return truncate(masked, max)
}

/** Collapse spaces inside each line while keeping the line structure. */
export function collapsePerLine(value) {
  return String(value ?? '')
    .split('\n')
    .map((line) => line.replace(/[\t\u00a0 ]+/g, ' ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** A bounded multi-line body with the same cleaning pipeline. */
export function body(value, max, options = {}) {
  const bounded = truncate(stripAnsi(typeof value === 'string' ? value : ''), Math.max(max * 4, 2000))
  const clean = collapsePerLine(bounded)
  const masked = options.redact === false ? clean : redact(clean)
  return truncate(masked, max)
}

/** The exit code a shell executor appends to its result text, if any. */
export function exitCodeOf(value) {
  if (typeof value !== 'string' || value === '') return null
  const match = /\[exit code: (\d+)\]\s*$/.exec(tail(value, 512))
  if (match === null) return null
  const code = Number(match[1])
  return Number.isFinite(code) ? code : null
}

/** Join every text block of a content array; null when there is no text. */
export function textOfContent(content) {
  if (!Array.isArray(content)) return null
  let text = ''
  let found = false
  for (const block of content) {
    if (block === null || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string') {
      text += block.text
      found = true
    }
  }
  return found ? text : null
}

/** First image block in a content array, if any. */
export function firstImageOf(content) {
  if (!Array.isArray(content)) return null
  for (const block of content) {
    if (block !== null && typeof block === 'object' && block.type === 'image' && block.attachment !== null && typeof block.attachment === 'object') {
      return block.attachment
    }
  }
  return null
}

/** Deterministic 32-bit FNV-1a as 8 hex chars, for short stable ids. */
export function shortHash(value) {
  let hash = 0x811c9dc5
  const text = String(value ?? '')
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** URL-safe kebab slug, bounded, never empty. */
export function slugify(value, fallback = 'walkthrough') {
  const raw = typeof value === 'string' ? value : ''
  const ascii = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (ascii !== '') return ascii.slice(0, 40).replace(/-+$/g, '')
  return fallback
}

/** Proportion of CJK ideographs in the text, used to pick page copy. */
export function cjkRatio(value) {
  const text = typeof value === 'string' ? value : ''
  let cjk = 0
  let visible = 0
  for (const char of text) {
    if (/\s/.test(char)) continue
    visible += 1
    if (/[\u3400-\u9fff]/.test(char)) cjk += 1
  }
  return visible === 0 ? 0 : cjk / visible
}

/** Pick `zh` when the text is mostly Chinese, `en` otherwise. */
export function detectLocale(value, fallback = 'en') {
  if (typeof value !== 'string' || value.trim() === '') return fallback
  return cjkRatio(value) >= 0.3 ? 'zh' : 'en'
}

/** Human duration from milliseconds: 850ms · 1.2s · 2m 05s. */
export function formatMs(value) {
  const ms = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`
  const totalSeconds = Math.round(ms / 1000)
  return `${Math.floor(totalSeconds / 60)}m ${String(totalSeconds % 60).padStart(2, '0')}s`
}

/** Display a path relative to the workspace when possible. */
export function displayPath(value, cwd) {
  if (typeof value !== 'string' || value === '') return ''
  if (typeof cwd === 'string' && cwd !== '') {
    const base = cwd.replace(/[\\/]+$/, '')
    if (value === base) return '.'
    if (value.startsWith(`${base}/`) || value.startsWith(`${base}\\`)) return value.slice(base.length + 1)
  }
  return value
}
