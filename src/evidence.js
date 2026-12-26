/**
 * Evidence extraction: turn committed `tool/call` + `tool/result` pairs into
 * small, bounded records of what actually happened. Pure functions over the
 * event payloads; any unknown shape degrades to "no evidence", never a throw.
 */
import { body, collapse, exitCodeOf, firstImageOf, oneLine, textOfContent, truncate } from './text.js'

export const SHELL_TOOLS = new Set(['bash', 'pwsh'])
export const FILE_TOOLS = new Set(['edit', 'write', 'apply_patch', 'str_replace_editor', 'notebook_edit'])
export const MAX_EVIDENCE = 160
export const MAX_EVIDENCE_TOTAL = 240

/** Parse tool-call arguments, refusing oversized or malformed payloads. */
export function parseArguments(raw) {
  if (typeof raw !== 'string' || raw === '' || raw.length > 65536) return null
  try {
    const parsed = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

/** The argument spelling a file tool used for its target path. */
function filePathOf(args) {
  for (const key of ['file_path', 'path', 'filePath', 'notebook_path']) {
    if (typeof args[key] === 'string' && args[key].trim() !== '') return args[key].trim()
  }
  return ''
}

/** Parse an apply_patch body into normalized file operations. */
export function parseApplyPatch(text) {
  if (typeof text !== 'string' || text === '') return []
  const ops = []
  let current = null
  for (const line of text.split(/\r?\n/)) {
    const add = /^\*\*\* Add File: (.+)$/.exec(line)
    const update = /^\*\*\* Update File: (.+)$/.exec(line)
    const remove = /^\*\*\* Delete File: (.+)$/.exec(line)
    const move = /^\*\*\* Move to: (.+)$/.exec(line)
    if (add !== null) {
      current = add[1].trim()
      ops.push({ path: current, op: 'add' })
      continue
    }
    if (update !== null) {
      current = update[1].trim()
      ops.push({ path: current, op: 'update' })
      continue
    }
    if (remove !== null) {
      ops.push({ path: remove[1].trim(), op: 'delete' })
      current = null
      continue
    }
    if (move !== null && current !== null) ops.push({ path: current, op: 'move' })
  }
  return ops.slice(0, 40)
}

/** The file operations a call intends to perform, derived from its arguments. */
export function callFileOps(name, args) {
  if (args === null || typeof args !== 'object') return []
  if (name === 'apply_patch') {
    const patch = typeof args.input === 'string' ? args.input : typeof args.patch === 'string' ? args.patch : ''
    return parseApplyPatch(truncate(patch, 512 * 1024))
  }
  if (FILE_TOOLS.has(name)) {
    const path = filePathOf(args)
    if (path !== '') return [{ path, op: name === 'write' ? 'write' : 'edit' }]
  }
  if (name === 'present' && Array.isArray(args.files)) {
    const ops = []
    for (const entry of args.files.slice(0, 20)) {
      if (entry !== null && typeof entry === 'object' && typeof entry.path === 'string' && entry.path.trim() !== '') {
        ops.push({ path: entry.path.trim(), op: 'deliver' })
      }
    }
    return ops
  }
  return []
}

/** Whether the result event represents a failure. */
export function resultFailed(data) {
  const message = data?.message ?? {}
  return message.isError === true || (data?.error !== null && data?.error !== undefined)
}

/** Text of a tool result, cleaned of the trailing exit-code line. */
function resultText(data) {
  const raw = textOfContent(data?.message?.content) ?? ''
  return raw
}

/** Strip the executor's trailing `[exit code: N]` marker from a body. */
export function withoutExitMarker(text) {
  if (typeof text !== 'string') return ''
  return text.replace(/\s*\[exit code: \d+\]\s*$/, '').trimEnd()
}

/**
 * Build one evidence record for a successful tool result.
 * @param {{ callId: string, name: string, turn?: number, args?: object|null, seq?: number }} call
 * @param {{ seq: number, time?: number, data?: object }} event
 */
export function extractEvidence(call, event) {
  if (call === null || typeof call !== 'object' || event === null || typeof event !== 'object') return null
  const data = event.data ?? {}
  if (resultFailed(data)) return null
  const seq = typeof event.seq === 'number' && Number.isFinite(event.seq) ? event.seq : 0
  const at = typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : null
  const base = { id: `ev-${seq}`, seq, at, turn: call.turn ?? 0, callId: call.callId ?? '', tool: call.name ?? 'tool' }
  const args = call.args ?? null

  const image = firstImageOf(data?.message?.content)
  if (image !== null) {
    const record = { ...base, kind: 'screenshot', summary: screenshotLabel(image) }
    const ref = normalizeAttachment(image)
    if (ref !== null) record.attachment = ref
    return record
  }

  if (SHELL_TOOLS.has(call.name)) {
    const command = args !== null && typeof args.command === 'string' ? args.command : ''
    if (command.trim() === '') return null
    const raw = resultText(data)
    const exitCode = exitCodeOf(raw) ?? 0
    if (exitCode !== 0) return null
    const excerpt = body(withoutExitMarker(raw), 520)
    return {
      ...base,
      kind: 'terminal',
      summary: oneLine(command, 140, { redact: false }),
      exitCode,
      excerpt,
      command: oneLine(command, 240, { redact: false }),
    }
  }

  const ops = callFileOps(call.name ?? '', args)
  if (ops.length > 0) {
    const primary = ops[0]
    const summary = ops.length === 1
      ? `${primary.op} ${primary.path}`
      : `${primary.op} ${primary.path} +${ops.length - 1} more`
    return {
      ...base,
      kind: call.name === 'present' ? 'file' : 'diff',
      summary: truncate(collapse(summary), 180),
      path: truncate(primary.path, 400),
      paths: ops.slice(0, 12).map((op) => ({ path: truncate(op.path, 400), op: op.op })),
      op: primary.op,
    }
  }
  return null
}

/** Keep only the JSON-safe, useful fields of a durable image reference. */
export function normalizeAttachment(ref) {
  if (ref === null || typeof ref !== 'object') return null
  const attachmentId = typeof ref.attachmentId === 'string' ? ref.attachmentId : ''
  if (attachmentId === '') return null
  const out = {
    attachmentId,
    mediaType: typeof ref.mediaType === 'string' ? ref.mediaType : 'image/png',
    bytes: Number.isFinite(ref.bytes) ? Math.max(0, Math.round(ref.bytes)) : 0,
    width: Number.isFinite(ref.width) ? Math.max(0, Math.round(ref.width)) : 0,
    height: Number.isFinite(ref.height) ? Math.max(0, Math.round(ref.height)) : 0,
  }
  if (typeof ref.name === 'string' && ref.name !== '') out.name = truncate(collapse(ref.name), 80)
  return out
}

function screenshotLabel(ref) {
  const name = typeof ref.name === 'string' && ref.name !== '' ? ref.name : 'screenshot'
  return `${name} ${Math.round(Number(ref.width) || 0)}×${Math.round(Number(ref.height) || 0)}`.trim()
}

/** Append an evidence record to a bounded list, newest kept. */
export function pushEvidence(list, record) {
  if (record === null) return list
  if (list.some((entry) => entry.id === record.id)) return list
  const next = [...list, record]
  return next.length > MAX_EVIDENCE ? next.slice(next.length - MAX_EVIDENCE) : next
}
