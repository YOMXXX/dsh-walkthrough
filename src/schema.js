/**
 * Hand-written projection schemas.
 *
 * The projection service only calls `parse()` on the state and on the client
 * view, so the plugin ships no schema dependency for these: a malformed
 * checkpoint or a foreign value degrades to a clean, bounded state instead of
 * throwing. Every field is clamped to the size the fold itself produces.
 */
import { CHECK_KINDS, emptyDoc, MAX_CHECKS, MAX_EVIDENCE_LINKS, MAX_ITEMS, MAX_NOTES } from './items.js'

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const num = (value, fallback = 0) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)
const str = (value, fallback = '') => (typeof value === 'string' ? value : fallback)
const bool = (value) => value === true
const text = (value, max) => str(value).slice(0, max)

function nullableNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function check(value) {
  const record = isRecord(value) ? value : {}
  const kind = CHECK_KINDS.includes(record.kind) ? record.kind : null
  if (kind === null) return null
  if (kind === 'command') {
    const out = { kind, run: text(record.run, 600), expectExit: num(record.expectExit) }
    if (typeof record.timeoutMs === 'number' && Number.isFinite(record.timeoutMs)) out.timeoutMs = num(record.timeoutMs, 30000)
    return out
  }
  if (kind === 'file-exists') {
    const out = { kind, path: text(record.path, 400) }
    if (typeof record.contains === 'string') out.contains = text(record.contains, 200)
    return out
  }
  if (kind === 'file-contains') return { kind, path: text(record.path, 400), pattern: text(record.pattern, 300) }
  if (kind === 'http') {
    const out = { kind, url: text(record.url, 800), expectStatus: num(record.expectStatus, 200) }
    if (typeof record.timeoutMs === 'number' && Number.isFinite(record.timeoutMs)) out.timeoutMs = num(record.timeoutMs, 10000)
    return out
  }
  const out = { kind: 'manual' }
  if (typeof record.instructions === 'string') out.instructions = text(record.instructions, 240)
  return out
}

function item(value) {
  const record = isRecord(value) ? value : {}
  const outcome = record.checkOutcome === 'passed' || record.checkOutcome === 'failed' ? record.checkOutcome : null
  return {
    id: text(record.id, 24),
    statement: text(record.statement, 240),
    detail: text(record.detail, 500),
    required: record.required !== false,
    source: ['model', 'human', 'plan', 'user'].includes(record.source) ? record.source : 'model',
    checks: Array.isArray(record.checks) ? record.checks.slice(0, MAX_CHECKS).map(check).filter((entry) => entry !== null) : [],
    notes: Array.isArray(record.notes)
      ? record.notes.slice(-MAX_NOTES).map((note) => ({ text: text(note?.text, 300), at: nullableNumber(note?.at) }))
      : [],
    evidenceSeqs: Array.isArray(record.evidenceSeqs)
      ? record.evidenceSeqs.slice(0, MAX_EVIDENCE_LINKS).map((seq) => num(seq, -1)).filter((seq) => seq >= 0)
      : [],
    checkOutcome: outcome,
    checkDetail: record.checkDetail === null || record.checkDetail === undefined ? null : text(record.checkDetail, 240),
    checkAt: nullableNumber(record.checkAt),
    manualConfirm: isRecord(record.manualConfirm)
      ? { at: nullableNumber(record.manualConfirm.at), note: text(record.manualConfirm.note, 200) }
      : null,
    waiver: isRecord(record.waiver) ? { reason: text(record.waiver.reason, 240), at: nullableNumber(record.waiver.at) } : null,
    createdAt: nullableNumber(record.createdAt),
  }
}

export function parseDoc(value) {
  const record = isRecord(value) ? value : {}
  const doc = emptyDoc()
  doc.title = text(record.title, 120)
  doc.goal = text(record.goal, 480)
  doc.issued = Math.max(0, Math.trunc(num(record.issued)))
  doc.items = Array.isArray(record.items) ? record.items.slice(0, MAX_ITEMS).map(item) : []
  doc.acceptance = isRecord(record.acceptance)
    ? { version: num(record.acceptance.version), at: nullableNumber(record.acceptance.at), note: text(record.acceptance.note, 200) }
    : null
  return doc
}

function countSet(value) {
  const record = isRecord(value) ? value : {}
  return {
    passed: num(record.passed),
    failed: num(record.failed),
    unverified: num(record.unverified),
    waived: num(record.waived),
    total: num(record.total),
  }
}

function evidence(value) {
  const record = isRecord(value) ? value : {}
  const out = {
    id: text(record.id, 24),
    seq: num(record.seq),
    at: nullableNumber(record.at),
    turn: num(record.turn),
    callId: text(record.callId, 120),
    tool: text(record.tool, 60),
    kind: ['terminal', 'diff', 'screenshot', 'file', 'lsp', 'manual'].includes(record.kind) ? record.kind : 'file',
    summary: text(record.summary, 200),
  }
  if (typeof record.exitCode === 'number' && Number.isFinite(record.exitCode)) out.exitCode = Math.round(record.exitCode)
  if (typeof record.excerpt === 'string') out.excerpt = text(record.excerpt, 640)
  if (typeof record.command === 'string') out.command = text(record.command, 240)
  if (typeof record.path === 'string') out.path = text(record.path, 400)
  if (typeof record.op === 'string') out.op = text(record.op, 24)
  if (Array.isArray(record.paths)) {
    out.paths = record.paths.slice(0, 12).map((entry) => ({ path: text(entry?.path, 400), op: text(entry?.op, 24) }))
  }
  if (isRecord(record.attachment)) {
    out.attachment = {
      attachmentId: text(record.attachment.attachmentId, 200),
      mediaType: text(record.attachment.mediaType, 40),
      bytes: num(record.attachment.bytes),
      width: num(record.attachment.width),
      height: num(record.attachment.height),
      ...(typeof record.attachment.name === 'string' ? { name: text(record.attachment.name, 80) } : {}),
    }
  }
  return out
}

function statusMap(value) {
  if (!isRecord(value)) return undefined
  const out = {}
  for (const [id, status] of Object.entries(value).slice(0, MAX_ITEMS)) {
    if (typeof id === 'string' && id !== '' && ['passed', 'failed', 'unverified', 'waived'].includes(status)) {
      out[id] = status
    }
  }
  return out
}

function version(value) {
  const record = isRecord(value) ? value : {}
  return {
    v: num(record.v),
    at: nullableNumber(record.at),
    file: text(record.file, 300),
    counts: countSet(record.counts),
    seq: nullableNumber(record.seq),
    ...(statusMap(record.statuses) === undefined ? {} : { statuses: statusMap(record.statuses) }),
    ...(typeof record.note === 'string' && record.note !== '' ? { note: text(record.note, 200) } : {}),
  }
}

function comparison(value) {
  if (!isRecord(value)) return null
  const summary = isRecord(value.summary) ? value.summary : {}
  return {
    from: num(value.from),
    to: num(value.to),
    changes: Array.isArray(value.changes)
      ? value.changes.slice(0, MAX_ITEMS).map((entry) => {
        const change = isRecord(entry) ? entry : {}
        const from = ['passed', 'failed', 'unverified', 'waived'].includes(change.from) ? change.from : null
        const to = ['passed', 'failed', 'unverified', 'waived'].includes(change.to) ? change.to : null
        return {
          id: text(change.id, 24),
          from,
          to,
          kind: ['fixed', 'regressed', 'added', 'removed', 'changed'].includes(change.kind) ? change.kind : 'changed',
        }
      }).filter((change) => change.id !== '')
      : [],
    summary: {
      fixed: num(summary.fixed),
      regressed: num(summary.regressed),
      added: num(summary.added),
      removed: num(summary.removed),
      changed: num(summary.changed),
    },
  }
}

/** Internal state: the document, derived evidence, versions and the call ledgers. */
export const StateSchema = {
  /** @param {unknown} value */
  parse(value) {
    const record = isRecord(value) ? value : {}
    return {
      v: 1,
      inheritedEventCount: Math.max(0, Math.trunc(num(record.inheritedEventCount))),
      cwd: text(record.cwd, 1000),
      startedAt: num(record.startedAt),
      updatedAt: num(record.updatedAt),
      doc: parseDoc(record.doc),
      evidence: Array.isArray(record.evidence) ? record.evidence.slice(-160).map(evidence) : [],
      versions: Array.isArray(record.versions) ? record.versions.slice(-50).map(version) : [],
      pendingCalls: Array.isArray(record.pendingCalls)
        ? record.pendingCalls.slice(-64).map((entry) => ({
          callId: text(entry?.callId, 120),
          name: text(entry?.name, 60),
          seq: num(entry?.seq),
          turn: num(entry?.turn),
          args: isRecord(entry?.args) ? entry.args : null,
        }))
        : [],
      pendingCommands: Array.isArray(record.pendingCommands)
        ? record.pendingCommands.slice(-16).map((entry) => ({
          commandId: text(entry?.commandId, 120),
          verb: text(entry?.verb, 24),
          arg: text(entry?.arg, 300),
          rest: text(entry?.rest, 600),
        }))
        : [],
      stats: {
        calls: num(record.stats?.calls),
        evidence: num(record.stats?.evidence),
        renders: num(record.stats?.renders),
        commands: num(record.stats?.commands),
      },
    }
  },
}

function viewItem(value) {
  const record = isRecord(value) ? value : {}
  return {
    id: text(record.id, 24),
    statement: text(record.statement, 240),
    detail: text(record.detail, 500),
    required: record.required !== false,
    source: text(record.source, 16),
    status: ['passed', 'failed', 'unverified', 'waived'].includes(record.status) ? record.status : 'unverified',
    checks: Array.isArray(record.checks) ? record.checks.slice(0, MAX_CHECKS).map(check).filter((entry) => entry !== null) : [],
    checkDetail: record.checkDetail === null || record.checkDetail === undefined ? null : text(record.checkDetail, 240),
    checkAt: nullableNumber(record.checkAt),
    notes: Array.isArray(record.notes) ? record.notes.slice(-4).map((note) => ({ text: text(note?.text, 200), at: nullableNumber(note?.at) })) : [],
    evidence: Array.isArray(record.evidence) ? record.evidence.slice(0, 12).map((entry) => text(entry, 24)) : [],
    manualConfirm: isRecord(record.manualConfirm)
      ? { at: nullableNumber(record.manualConfirm.at), note: text(record.manualConfirm.note, 200) }
      : null,
    waiver: isRecord(record.waiver) ? { reason: text(record.waiver.reason, 240), at: nullableNumber(record.waiver.at) } : null,
  }
}

/** Client-facing view: no call ledgers, no raw unredacted excerpts. */
export const ViewSchema = {
  /** @param {unknown} value */
  parse(value) {
    const record = isRecord(value) ? value : {}
    return {
      v: 1,
      title: text(record.title, 120),
      goal: text(record.goal, 480),
      counts: countSet(record.counts),
      items: Array.isArray(record.items) ? record.items.slice(0, MAX_ITEMS).map(viewItem) : [],
      evidence: Array.isArray(record.evidence) ? record.evidence.slice(-80).map(evidence) : [],
      versions: Array.isArray(record.versions) ? record.versions.slice(-20).map(version) : [],
      comparison: comparison(record.comparison),
      acceptance: isRecord(record.acceptance)
        ? {
          version: num(record.acceptance.version),
          at: nullableNumber(record.acceptance.at),
          note: text(record.acceptance.note, 200),
          current: bool(record.acceptance.current),
        }
        : null,
      latestVersion: num(record.latestVersion),
      latestFile: text(record.latestFile, 300),
      canAccept: bool(record.canAccept),
      phase: ['plan', 'collect', 'review'].includes(record.phase) ? record.phase : 'plan',
      updatedAt: num(record.updatedAt),
    }
  },
}
