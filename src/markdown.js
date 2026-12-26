/**
 * Human-readable command output and the compact state line folded back into
 * the projection. The line is written and parsed here together, so the two
 * sides can never drift.
 */
import { countStatuses, statusOf } from './items.js'
import { collapse, oneLine, truncate } from './text.js'

/** One-line description of a check declaration. */
export function checkLabel(check) {
  if (check === null || typeof check !== 'object') return 'check'
  if (check.kind === 'command') return `$ ${truncate(check.run, 90)}`
  if (check.kind === 'file-exists') return check.contains ? `file ${check.path} contains “${truncate(check.contains, 40)}”` : `file exists: ${truncate(check.path, 80)}`
  if (check.kind === 'file-contains') return `file ${truncate(check.path, 60)} matches /${truncate(check.pattern, 40)}/`
  if (check.kind === 'http') return `GET ${truncate(check.url, 70)} → ${check.expectStatus ?? 200}`
  return check.instructions ? `manual: ${truncate(check.instructions, 80)}` : 'manual confirmation'
}

/** `3 passed · 1 failed · 0 unverified · 1 waived` */
export function formatCounts(counts) {
  return `${counts.passed ?? 0} passed · ${counts.failed ?? 0} failed · ${counts.unverified ?? 0} unverified · ${counts.waived ?? 0} waived`
}

/** One row per item for command output. */
function itemRow(item, status) {
  const detail = item.checkDetail ? ` — ${truncate(item.checkDetail, 90)}` : ''
  const waiver = status === 'waived' && item.waiver ? ` (waived: ${truncate(item.waiver.reason, 60)})` : ''
  return `${item.id}  ${status.padEnd(10)} ${truncate(item.statement, 90)}${detail}${waiver}`
}

/** The fold-back state line: `state: w1=passed,w2=failed,w3=unverified`. */
export function stateLine(items) {
  const parts = items.map((item) => `${item.id}=${item.checkOutcome === 'passed' || item.checkOutcome === 'failed' ? item.checkOutcome : 'unverified'}`)
  return `state: ${parts.join(',')}`
}

/** Parse the state line written by {@link stateLine}; null when absent. */
export function parseStateLine(text) {
  if (typeof text !== 'string') return null
  let found = null
  for (const line of text.split(/\r?\n/)) {
    const match = /^state: (.+)$/.exec(line.trim())
    if (match !== null) found = match[1]
  }
  if (found === null) return null
  const outcomes = {}
  for (const part of found.split(',')) {
    const pair = /^([A-Za-z0-9_-]+)=(passed|failed|unverified)$/.exec(part.trim())
    if (pair !== null) outcomes[pair[1]] = pair[2]
  }
  return outcomes
}

/** Parse `version:` / `file:` lines from a recheck result text. */
export function parseRecheckText(text) {
  if (typeof text !== 'string') return null
  const version = /^version: (\d+)$/m.exec(text)
  if (version === null) return null
  const file = /^file: (.+)$/m.exec(text)
  if (file === null) return null
  const outcomes = parseStateLine(text)
  if (outcomes === null) return null
  return {
    version: Number(version[1]),
    file: file[1].trim(),
    outcomes,
  }
}

/**
 * Build the text returned by `/walkthrough recheck` (and the tail of the
 * recheck section of `walk_render`).
 */
export function formatRecheckText(result) {
  const lines = [
    `version: ${result.version}`,
    `file: ${result.file}`,
    `counts: ${formatCounts(result.counts)}`,
  ]
  for (const row of result.rows) {
    const ms = typeof row.ms === 'number' ? `  ${Math.max(0, Math.round(row.ms))}ms` : ''
    const detail = row.detail ? ` — ${truncate(collapse(row.detail), 90)}` : ''
    lines.push(`${row.id} ${row.status}${ms}  ${truncate(row.label, 90)}${detail}`)
  }
  lines.push(stateLine(result.rows.map((row) => ({ id: row.id, checkOutcome: row.outcome }))))
  return lines.join('\n')
}

/** `/walkthrough status` output. */
export function formatStatus(doc, evidence, versions, options = {}) {
  const counts = countStatuses(doc.items)
  const lines = []
  lines.push(`Walkthrough: ${doc.title || 'untitled'} — ${formatCounts(counts)}`)
  if (doc.goal !== '') lines.push(`Goal: ${truncate(oneLine(doc.goal, 200), 200)}`)
  if (doc.items.length === 0) {
    lines.push('No acceptance items yet. Ask the agent to call walk_plan, or run /walkthrough add <statement>.')
  } else {
    for (const item of doc.items) lines.push(itemRow(item, statusOf(item)))
  }
  const latest = versions.length > 0 ? versions[versions.length - 1] : null
  if (latest !== null) {
    const accepted = doc.acceptance !== null && doc.acceptance.version === latest.v
    lines.push(`Latest: v${latest.v} → ${latest.file}${accepted ? ' (accepted)' : ''}`)
  } else {
    lines.push('No rendered walkthrough yet. Run /walkthrough render or ask the agent to call walk_render.')
  }
  lines.push(`Evidence captured: ${evidence.length}`)
  if (options.note) lines.push(options.note)
  return lines.join('\n')
}

/** One-line acceptance sentence for the record written to disk. */
export function acceptanceLine(doc, versions) {
  const latest = versions.length > 0 ? versions[versions.length - 1] : null
  const counts = countStatuses(doc.items)
  return `Accepted v${latest === null ? '?' : latest.v} on ${new Date().toISOString()} — ${formatCounts(counts)}`
}
