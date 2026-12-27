/**
 * The walkthrough document: acceptance items, what counts as proof, and the
 * deterministic operations that mutate the document.
 *
 * Every function here is pure: the caller passes the current document and a
 * parsed request, and gets a fresh document back. Nothing reads the clock
 * unless the caller supplies `at`, so a replayed event log folds to the same
 * document it folded when the events were first committed.
 */
import { collapse, truncate } from './text.js'

export const MAX_ITEMS = 40
export const MAX_CHECKS = 6
export const MAX_NOTES = 8
export const MAX_EVIDENCE_LINKS = 40
export const CHECK_KINDS = ['command', 'file-exists', 'file-contains', 'http', 'manual']

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const str = (value) => (typeof value === 'string' ? value : '')
const int = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback)

/** A fresh, empty document. */
export function emptyDoc() {
  return {
    title: '',
    goal: '',
    items: [],
    issued: 0,
    acceptance: null,
  }
}

/** One-line acceptance statement, bounded. */
export function cleanStatement(value) {
  return truncate(collapse(str(value)), 240)
}

/** Normalize one model-authored check; unknown kinds become null. */
export function normalizeCheck(raw) {
  if (!isRecord(raw) || !CHECK_KINDS.includes(raw.kind)) return null
  const kind = raw.kind
  if (kind === 'command') {
    const run = collapse(str(raw.run))
    if (run === '') return null
    const check = {
      kind,
      run: truncate(run, 600),
      expectExit: clampInt(raw.expectExit, 0, 0, 255),
    }
    if (typeof raw.timeoutMs === 'number' && Number.isFinite(raw.timeoutMs)) check.timeoutMs = clampInt(raw.timeoutMs, 30000, 500, 120000)
    return check
  }
  if (kind === 'file-exists') {
    const path = collapse(str(raw.path))
    if (path === '') return null
    const check = { kind, path: truncate(path, 400) }
    if (typeof raw.contains === 'string' && raw.contains !== '') check.contains = truncate(raw.contains, 200)
    return check
  }
  if (kind === 'file-contains') {
    const path = collapse(str(raw.path))
    const pattern = typeof raw.pattern === 'string' ? raw.pattern : ''
    if (path === '' || pattern === '') return null
    return { kind, path: truncate(path, 400), pattern: truncate(pattern, 300) }
  }
  if (kind === 'http') {
    const url = collapse(str(raw.url))
    if (url === '') return null
    const check = { kind, url: truncate(url, 800), expectStatus: clampInt(raw.expectStatus, 200, 100, 599) }
    if (typeof raw.timeoutMs === 'number' && Number.isFinite(raw.timeoutMs)) check.timeoutMs = clampInt(raw.timeoutMs, 10000, 500, 60000)
    return check
  }
  const instructions = truncate(collapse(str(raw.instructions)), 240)
  return instructions === '' ? { kind: 'manual' } : { kind: 'manual', instructions }
}

function clampInt(value, fallback, min, max) {
  const number = int(value, fallback)
  return Math.min(max, Math.max(min, number))
}

/** Normalize one raw item request from the model or from a command. */
export function normalizeItemInput(raw, source) {
  if (!isRecord(raw)) return null
  const statement = cleanStatement(raw.statement)
  if (statement === '') return null
  const detail = truncate(collapse(str(raw.detail)), 500)
  const checks = []
  if (Array.isArray(raw.checks)) {
    for (const candidate of raw.checks.slice(0, MAX_CHECKS)) {
      const check = normalizeCheck(candidate)
      if (check !== null) checks.push(check)
    }
  }
  return {
    statement,
    detail,
    required: raw.required !== false,
    source,
    checks,
  }
}

/** The highest numeric `wN` id currently present. */
function highestItemNumber(items) {
  let highest = 0
  for (const item of items) {
    const match = /^w(\d+)$/.exec(item.id)
    if (match !== null) highest = Math.max(highest, Number(match[1]))
  }
  return highest
}

/**
 * Issue the next `wN` id. The document remembers how many ids it ever issued,
 * so removing the last item never makes a later item reuse its id.
 */
export function issueItemId(doc) {
  const issued = typeof doc.issued === 'number' && Number.isFinite(doc.issued) ? doc.issued : 0
  const next = Math.max(issued, highestItemNumber(doc.items)) + 1
  return { id: `w${next}`, issued: next }
}

function blankItem(id, input, at) {
  return {
    id,
    statement: input.statement,
    detail: input.detail ?? '',
    required: input.required !== false,
    source: input.source ?? 'model',
    checks: input.checks ?? [],
    notes: [],
    evidenceSeqs: [],
    checkOutcome: null,
    checkDetail: null,
    checkAt: null,
    manualConfirm: null,
    waiver: null,
    createdAt: at ?? null,
  }
}

/**
 * Apply a `walk_plan` request. `items` entries carrying a known `id` update
 * that item in place and reset its old outcome; everything else appends.
 * `mode: 'replace'` starts from an empty list first.
 */
export function applyPlan(doc, args, options = {}) {
  const at = options.at ?? null
  const source = options.source ?? 'model'
  const request = isRecord(args) ? args : {}
  let next = { ...doc, items: doc.items.slice() }
  let titleChanged = false
  if (typeof request.title === 'string' && request.title.trim() !== '') {
    next.title = truncate(collapse(request.title), 120)
    titleChanged = true
  }
  if (typeof request.goal === 'string' && request.goal.trim() !== '') {
    next.goal = truncate(collapse(request.goal), 480)
  }
  if (request.mode === 'replace' && Array.isArray(request.items)) {
    next.items = []
  }
  const added = []
  const updated = []
  const rawItems = Array.isArray(request.items) ? request.items : []
  for (const raw of rawItems.slice(0, MAX_ITEMS)) {
    const input = normalizeItemInput(raw, source)
    if (input === null) continue
    const wantedId = isRecord(raw) && typeof raw.id === 'string' ? raw.id.trim() : ''
    const existingIndex = wantedId === '' ? -1 : next.items.findIndex((item) => item.id === wantedId)
    if (existingIndex >= 0) {
      const previous = next.items[existingIndex]
      next.items[existingIndex] = {
        ...previous,
        statement: input.statement,
        detail: input.detail,
        required: input.required,
        checks: input.checks,
        checkOutcome: null,
        checkDetail: null,
        checkAt: null,
      }
      updated.push({ id: previous.id, statement: input.statement })
      continue
    }
    if (next.items.length >= MAX_ITEMS) break
    const issued = issueItemId(next)
    next.issued = issued.issued
    next.items.push(blankItem(issued.id, input, at))
    added.push({ id: issued.id, statement: input.statement })
  }
  return { doc: next, added, updated, titleChanged }
}

/**
 * Apply a `walk_record` request: attach notes and link already-recorded
 * evidence to an item. It never changes an outcome — only a check or a human
 * confirmation can.
 */
export function applyRecord(doc, args, options = {}) {
  const at = options.at ?? null
  const request = isRecord(args) ? args : {}
  const itemId = typeof request.itemId === 'string' ? request.itemId.trim() : ''
  if (itemId === '') return { doc, applied: false, itemId: '' }
  const index = doc.items.findIndex((item) => item.id === itemId)
  if (index < 0) return { doc, applied: false, itemId }
  const previous = doc.items[index]
  const note = truncate(collapse(str(request.note)), 300)
  const notes = previous.notes.slice()
  if (note !== '') {
    notes.push({ text: note, at })
    if (notes.length > MAX_NOTES) notes.splice(0, notes.length - MAX_NOTES)
  }
  const links = new Set(previous.evidenceSeqs)
  if (Array.isArray(request.evidence)) {
    for (const value of request.evidence.slice(0, MAX_EVIDENCE_LINKS)) {
      const seq = int(value, -1)
      if (seq >= 0) links.add(seq)
    }
  }
  const evidenceSeqs = [...links].sort((a, b) => a - b).slice(0, MAX_EVIDENCE_LINKS)
  const items = doc.items.slice()
  items[index] = { ...previous, notes, evidenceSeqs }
  return { doc: { ...doc, items }, applied: note !== '' || evidenceSeqs.length !== previous.evidenceSeqs.length, itemId }
}

/**
 * Status precedence: a waiver stands; a failed check cannot be confirmed
 * away; a passing check or a human confirmation passes; everything else is
 * unverified. Models never write these outcomes.
 */
export function statusOf(item) {
  if (item === null || typeof item !== 'object') return 'unverified'
  if (item.waiver !== null && item.waiver !== undefined) return 'waived'
  if (item.checkOutcome === 'failed') return 'failed'
  if (item.checkOutcome === 'passed') return 'passed'
  if (item.manualConfirm !== null && item.manualConfirm !== undefined) return 'passed'
  return 'unverified'
}

/** Count items by derived status. */
export function countStatuses(items) {
  const result = { passed: 0, failed: 0, unverified: 0, waived: 0, total: 0 }
  for (const item of items) {
    result[statusOf(item)] += 1
    result.total += 1
  }
  return result
}

/** One immutable record of every item's derived status at render time. */
export function snapshotStatuses(items) {
  const out = {}
  for (const item of items) out[item.id] = statusOf(item)
  return out
}

function evidencePath(value) {
  return str(value).replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').trim()
}

function evidenceCommand(value) {
  return collapse(str(value))
}

/**
 * Deterministic evidence linking: only an exact command or path declaration
 * matches. This is intentionally narrow; fuzzy matching would make a model's
 * claim look like proof. A terminal result binds to every command check with
 * the same shell text; a file/diff result binds to file checks on the same path.
 */
export function bindEvidenceByExactMatch(doc, seq, record) {
  if (!isRecord(doc) || !isRecord(record) || !Number.isFinite(seq)) return doc
  const paths = new Set()
  if (typeof record.path === 'string' && record.path.trim() !== '') paths.add(evidencePath(record.path))
  if (Array.isArray(record.paths)) {
    for (const entry of record.paths) {
      if (typeof entry?.path === 'string' && entry.path.trim() !== '') paths.add(evidencePath(entry.path))
    }
  }
  const command = record.kind === 'terminal' ? evidenceCommand(record.command) : ''
  if (paths.size === 0 && command === '') return doc
  let changed = false
  const items = doc.items.map((item) => {
    const matching = item.checks.some((check) => {
      if (check.kind === 'command' && command !== '' && evidenceCommand(check.run) === command) return true
      if ((check.kind === 'file-exists' || check.kind === 'file-contains') && paths.has(evidencePath(check.path))) return true
      return false
    })
    if (!matching || item.evidenceSeqs.includes(seq)) return item
    changed = true
    return {
      ...item,
      evidenceSeqs: [...item.evidenceSeqs, seq].sort((a, b) => a - b).slice(0, MAX_EVIDENCE_LINKS),
    }
  })
  return changed ? { ...doc, items } : doc
}

/**
 * Parse `/walkthrough <raw>` into a structured verb. Returns null when the
 * line is not one of ours.
 */
export function parseCommand(raw) {
  const text = str(raw).trim()
  if (text === '') return { verb: 'status', arg: '', rest: '' }
  const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(text)
  if (match === null) return { verb: 'status', arg: '', rest: '' }
  const verb = match[1].toLowerCase()
  const tailText = (match[2] ?? '').trim()
  const second = /^(\S+)(?:\s+([\s\S]*))?$/.exec(tailText)
  return { verb, arg: second === null ? '' : second[1], rest: second === null ? '' : (second[2] ?? '').trim() }
}

/** Whether a verb mutates the document (and must wait for command success). */
export function isDocVerb(verb) {
  return ['add', 'remove', 'waive', 'confirm', 'unconfirm', 'unwaive'].includes(verb)
}

/**
 * Apply a successful human command to the document. Verbs whose effect needs
 * state outside the document (`accept`, `recheck`, `render`, `export`) are
 * handled by the fold and the command handler.
 */
export function applyDocCommand(doc, verb, arg, rest, options = {}) {
  const at = options.at ?? null
  if (verb === 'add') {
    const input = normalizeItemInput({ statement: `${arg} ${rest}`.trim() }, 'human')
    if (input === null || doc.items.length >= MAX_ITEMS) return { doc, applied: false }
    const issued = issueItemId(doc)
    const items = doc.items.slice()
    items.push(blankItem(issued.id, input, at))
    return { doc: { ...doc, items, issued: issued.issued }, applied: true, itemId: issued.id }
  }
  const index = doc.items.findIndex((item) => item.id === arg)
  if (index < 0) return { doc, applied: false, itemId: arg }
  const previous = doc.items[index]
  const items = doc.items.slice()
  if (verb === 'remove') {
    items.splice(index, 1)
    return { doc: { ...doc, items }, applied: true, itemId: arg }
  }
  if (verb === 'waive') {
    const reason = truncate(collapse(rest), 240)
    if (reason.length < 3) return { doc, applied: false, itemId: arg }
    items[index] = { ...previous, waiver: { reason, at } }
    return { doc: { ...doc, items }, applied: true, itemId: arg }
  }
  if (verb === 'unwaive') {
    items[index] = { ...previous, waiver: null }
    return { doc: { ...doc, items }, applied: true, itemId: arg }
  }
  if (verb === 'confirm') {
    items[index] = { ...previous, manualConfirm: { at, note: truncate(collapse(rest), 200) } }
    return { doc: { ...doc, items }, applied: true, itemId: arg }
  }
  if (verb === 'unconfirm') {
    items[index] = { ...previous, manualConfirm: null }
    return { doc: { ...doc, items }, applied: true, itemId: arg }
  }
  return { doc, applied: false }
}

/**
 * Record check outcomes onto the document (from `walk_render` meta or a parsed
 * `recheck` state line). Unknown ids are ignored.
 */
export function applyOutcomes(doc, outcomes, at) {
  if (!isRecord(outcomes)) return doc
  let changed = false
  const items = doc.items.map((item) => {
    const outcome = outcomes[item.id]
    if (outcome === null || outcome === undefined) return item
    const next = typeof outcome === 'string'
      ? (outcome === 'passed' || outcome === 'failed' ? outcome : outcome === 'unverified' ? null : undefined)
      : (isRecord(outcome) && (outcome.status === 'passed' || outcome.status === 'failed' || outcome.status === 'unverified') ? outcome.status : undefined)
    if (next === undefined) return item
    changed = true
    const detail = isRecord(outcome) && typeof outcome.detail === 'string' ? truncate(outcome.detail, 240) : item.checkDetail
    return {
      ...item,
      checkOutcome: next === 'unverified' ? null : next,
      checkDetail: next === 'unverified' ? null : detail,
      checkAt: typeof at === 'number' ? at : item.checkAt,
    }
  })
  return changed ? { ...doc, items } : doc
}

/** Set the acceptance record, tied to the latest rendered version. */
export function applyAccept(doc, acceptance) {
  return { ...doc, acceptance: { version: acceptance.version, at: acceptance.at ?? null, note: truncate(collapse(str(acceptance.note)), 200) } }
}

/** Drop an acceptance record (a later failing render invalidates it in the view). */
export function clearAccept(doc) {
  return doc.acceptance === null ? doc : { ...doc, acceptance: null }
}
