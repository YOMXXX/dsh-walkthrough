/**
 * The `walkthrough` projection fold: committed session events in, one bounded
 * document plus derived evidence and versions out.
 *
 * The fold only reads events that already exist in the Session log. Authored
 * changes arrive as `walk_plan` / `walk_record` tool calls and as successful
 * `/walkthrough …` command runs; evidence arrives from other tools' results;
 * versions arrive from `walk_render` result metadata and recheck output. Any
 * unknown payload degrades to "no change" and never throws.
 */
import { SHELL_TOOLS, extractEvidence, parseArguments, pushEvidence } from './evidence.js'
import {
  applyAccept,
  applyDocCommand,
  applyOutcomes,
  applyPlan,
  applyRecord,
  bindEvidenceByExactMatch,
  countStatuses,
  emptyDoc,
  isDocVerb,
  parseCommand,
  snapshotStatuses,
  statusOf,
} from './items.js'
import { compareVersions } from './compare.js'
import { parseRecheckText } from './markdown.js'
import { collapse, oneLine, truncate } from './text.js'

/** Projection key the client reads with `useProjection`. */
export const PROJECTION_KEY = 'walkthrough'

/** Tools owned by this plugin. */
export const OWN_TOOLS = new Set(['walk_plan', 'walk_record', 'walk_render', 'walk_status'])

/** Tools whose results become evidence records. */
const EVIDENCE_TOOLS = new Set([...SHELL_TOOLS])

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const num = (value, fallback = 0) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)

/** Create the fold's empty state for one Session. */
export function initState(header, inheritedEventCount = 0) {
  return {
    v: 1,
    inheritedEventCount: Math.max(0, Math.trunc(num(inheritedEventCount))),
    cwd: typeof header?.cwd === 'string' ? header.cwd : '',
    startedAt: num(header?.createdAt),
    updatedAt: num(header?.createdAt),
    doc: emptyDoc(),
    evidence: [],
    versions: [],
    pendingCalls: [],
    pendingCommands: [],
    stats: { calls: 0, evidence: 0, renders: 0, commands: 0 },
  }
}

function isEvidenceTool(name, args) {
  if (EVIDENCE_TOOLS.has(name)) return true
  if (name === 'present') return true
  if (name === 'edit' || name === 'write' || name === 'apply_patch' || name === 'str_replace_editor' || name === 'notebook_edit') return true
  // Any other tool may return an image block; keep it in the ledger so the
  // result can be inspected, then let extractEvidence decide.
  if (isRecord(args)) return true
  return false
}

function seedFromPrompt(doc, text) {
  const clean = oneLine(text, 300)
  if (clean === '') return doc
  if (doc.title !== '' && doc.goal !== '') return doc
  return {
    ...doc,
    title: doc.title === '' ? truncate(clean, 72) : doc.title,
    goal: doc.goal === '' ? truncate(clean, 320) : doc.goal,
  }
}

function applyRenderMeta(state, meta, at, seq) {
  if (!isRecord(meta) || typeof meta.v !== 'number' || typeof meta.file !== 'string') return state
  const doc = applyOutcomes(state.doc, meta.outcomes ?? {}, at)
  const counts = countStatuses(doc.items)
  const existing = state.versions.findIndex((entry) => entry.v === meta.v)
  const record = {
    v: meta.v,
    at,
    file: truncate(meta.file, 300),
    counts,
    statuses: snapshotStatuses(doc.items),
    ...(typeof seq === 'number' && Number.isFinite(seq) ? { seq } : {}),
    ...(typeof meta.note === 'string' && meta.note !== '' ? { note: truncate(collapse(meta.note), 200) } : {}),
  }
  const versions = state.versions.slice()
  if (existing >= 0) versions[existing] = record
  else versions.push(record)
  return {
    ...state,
    doc,
    versions: versions.slice(-50),
    stats: { ...state.stats, renders: existing >= 0 ? state.stats.renders : state.stats.renders + 1 },
  }
}

function applyCommandDone(state, pending, event) {
  const at = num(event.time)
  const text = typeof event.data?.text === 'string' ? event.data.text : ''
  const verb = pending.verb
  if (isDocVerb(verb)) {
    const result = applyDocCommand(state.doc, verb, pending.arg, pending.rest, { at })
    return result.applied ? { ...state, doc: result.doc } : state
  }
  if (verb === 'accept') {
    const version = state.versions.length
    if (version <= 0) return state
    const failed = state.doc.items.some((item) => item.required && statusOf(item) === 'failed')
    if (failed) return state
    const note = `${pending.arg} ${pending.rest}`.trim()
    return { ...state, doc: applyAccept(state.doc, { version, at, note }) }
  }
  if (verb === 'recheck' || verb === 'render') {
    const parsed = parseRecheckText(text)
    if (parsed === null) return state
    const doc = applyOutcomes(state.doc, parsed.outcomes, at)
    const counts = countStatuses(doc.items)
    const versions = state.versions.slice()
    const index = versions.findIndex((entry) => entry.v === parsed.version)
    const record = { v: parsed.version, at, file: parsed.file, counts, statuses: snapshotStatuses(doc.items), seq: num(event.seq) }
    if (index >= 0) versions[index] = record
    else versions.push(record)
    return {
      ...state,
      doc,
      versions: versions.slice(-50),
      stats: { ...state.stats, renders: index >= 0 ? state.stats.renders : state.stats.renders + 1 },
    }
  }
  return state
}

/**
 * Fold one committed event. Returns the same state reference for events that
 * do not concern this plugin.
 */
export function applyEvent(state, event) {
  if (state === null || typeof state !== 'object' || event === null || typeof event !== 'object') return state
  const type = event.type
  const data = isRecord(event.data) ? event.data : {}
  const at = typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : state.updatedAt

  if (type === 'user/message') {
    const source = data.source
    if (source?.kind !== 'user') return state
    const content = Array.isArray(data.content) ? data.content : []
    let text = ''
    for (const block of content) {
      if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') text += block.text
    }
    const doc = seedFromPrompt(state.doc, text)
    if (doc === state.doc) return state
    return { ...state, doc, updatedAt: at }
  }

  if (type === 'tool/call') {
    const name = typeof data.name === 'string' ? data.name : ''
    const callId = typeof data.callId === 'string' ? data.callId : ''
    if (name === '' || callId === '') return state
    const args = parseArguments(data.arguments)
    if (!OWN_TOOLS.has(name) && !isEvidenceTool(name, args)) return state
    const pendingCalls = state.pendingCalls.slice()
    pendingCalls.push({ callId, name, seq: num(event.seq), turn: num(data.turn), args })
    if (pendingCalls.length > 64) pendingCalls.splice(0, pendingCalls.length - 64)
    return {
      ...state,
      pendingCalls,
      stats: OWN_TOOLS.has(name) ? { ...state.stats, calls: state.stats.calls + 1 } : state.stats,
      updatedAt: at,
    }
  }

  if (type === 'tool/result') {
    const message = isRecord(data.message) ? data.message : {}
    const callId = typeof message.toolCallId === 'string' ? message.toolCallId : ''
    const index = state.pendingCalls.findIndex((entry) => entry.callId === callId)
    if (index < 0) return state
    const call = state.pendingCalls[index]
    const pendingCalls = state.pendingCalls.slice()
    pendingCalls.splice(index, 1)
    const failed = message.isError === true || (data.error !== null && data.error !== undefined)
    let next = { ...state, pendingCalls, updatedAt: at }

    if (OWN_TOOLS.has(call.name)) {
      if (failed) return next
      if (call.name === 'walk_plan') {
        const result = applyPlan(next.doc, call.args, { at })
        return { ...next, doc: result.doc }
      }
      if (call.name === 'walk_record') {
        const result = applyRecord(next.doc, call.args, { at })
        return { ...next, doc: result.doc }
      }
      if (call.name === 'walk_render') {
        return applyRenderMeta(next, data.meta, at, event.seq)
      }
      return next
    }

    const record = extractEvidence(call, event)
    if (record === null) return next
    const evidence = pushEvidence(next.evidence, record)
    const doc = bindEvidenceByExactMatch(next.doc, record.seq, record)
    return {
      ...next,
      evidence,
      doc,
      stats: evidence.length === next.evidence.length ? next.stats : { ...next.stats, evidence: next.stats.evidence + 1 },
    }
  }

  if (type === 'command/run') {
    const name = typeof data.name === 'string' ? data.name : ''
    if (name !== 'walkthrough') return state
    const commandId = typeof data.commandId === 'string' ? data.commandId : ''
    if (commandId === '') return state
    const parsed = parseCommand(typeof data.args === 'string' ? data.args : '')
    const pendingCommands = state.pendingCommands.slice()
    pendingCommands.push({ commandId, ...parsed })
    if (pendingCommands.length > 16) pendingCommands.splice(0, pendingCommands.length - 16)
    return {
      ...state,
      pendingCommands,
      stats: { ...state.stats, commands: state.stats.commands + 1 },
      updatedAt: at,
    }
  }

  if (type === 'command/done') {
    const commandId = typeof data.commandId === 'string' ? data.commandId : ''
    const index = state.pendingCommands.findIndex((entry) => entry.commandId === commandId)
    if (index < 0) return state
    const pending = state.pendingCommands[index]
    const pendingCommands = state.pendingCommands.slice()
    pendingCommands.splice(index, 1)
    const base = { ...state, pendingCommands, updatedAt: at }
    if (data.kind !== 'success') return base
    return applyCommandDone(base, pending, event)
  }

  return state
}

/* ------------------------------------------------------------------ */
/* Wire view                                                           */
/* ------------------------------------------------------------------ */

function buildView(state, mask) {
  const doc = state.doc
  const items = doc.items.map((item) => {
    const status = statusOf(item)
    const evidenceIds = new Set(state.evidence.map((entry) => entry.id))
    const evidence = item.evidenceSeqs.map((seq) => `ev-${seq}`).filter((id) => evidenceIds.has(id)).slice(0, 12)
    return {
      id: item.id,
      statement: item.statement,
      detail: item.detail,
      required: item.required !== false,
      source: item.source,
      status,
      checks: item.checks,
      checkDetail: item.checkDetail === null ? null : mask(String(item.checkDetail)),
      checkAt: item.checkAt,
      notes: item.notes.slice(-4).map((note) => ({ text: mask(note.text), at: note.at })),
      evidence,
      manualConfirm: item.manualConfirm,
      waiver: item.waiver === null ? null : { ...item.waiver, reason: mask(item.waiver.reason) },
    }
  })
  const counts = countStatuses(doc.items)
  const latest = state.versions.length > 0 ? state.versions[state.versions.length - 1] : null
  const evidence = state.evidence.slice(-80).map((entry) => {
    const out = {
      id: entry.id,
      seq: entry.seq,
      at: entry.at,
      turn: entry.turn,
      tool: entry.tool,
      kind: entry.kind,
      summary: mask(entry.summary),
    }
    if (typeof entry.exitCode === 'number') out.exitCode = entry.exitCode
    if (typeof entry.excerpt === 'string') out.excerpt = truncate(mask(entry.excerpt), 260)
    if (typeof entry.command === 'string') out.command = truncate(mask(entry.command), 160)
    if (typeof entry.path === 'string') out.path = entry.path
    if (typeof entry.op === 'string') out.op = entry.op
    if (Array.isArray(entry.paths)) out.paths = entry.paths
    if (isRecord(entry.attachment)) out.attachment = entry.attachment
    return out
  })
  const acceptance = doc.acceptance === null
    ? null
    : {
      version: doc.acceptance.version,
      at: doc.acceptance.at,
      note: mask(doc.acceptance.note),
      current: latest !== null && doc.acceptance.version === latest.v,
    }
  const failedRequired = items.some((item) => item.required && item.status === 'failed')
  const previousVersion = state.versions.length > 1 ? state.versions[state.versions.length - 2] : null
  const latestVersion = state.versions.length > 0 ? state.versions[state.versions.length - 1] : null
  const comparison = previousVersion === null || latestVersion === null
    ? null
    : compareVersions(previousVersion, latestVersion)
  return {
    v: 1,
    title: mask(doc.title),
    goal: mask(doc.goal),
    counts,
    items,
    evidence,
    versions: state.versions.slice(-20),
    acceptance,
    latestVersion: latest === null ? 0 : latest.v,
    latestFile: latest === null ? '' : latest.file,
    comparison,
    canAccept: latest !== null && !failedRequired,
    phase: items.length === 0 ? 'plan' : latest === null ? 'collect' : 'review',
    updatedAt: state.updatedAt,
  }
}

/**
 * Create a memoized view builder. The projection registry compares consecutive
 * wire views with Object.is, so an unchanged state must return the same view.
 * @param {(text: string) => string} [mask]
 */
export function createViewBuilder(mask = (text) => text) {
  const cache = new WeakMap()
  return function view(state) {
    if (state === null || typeof state !== 'object') return null
    const hit = cache.get(state)
    if (hit !== undefined) return hit
    const built = buildView(state, mask)
    cache.set(state, built)
    return built
  }
}
