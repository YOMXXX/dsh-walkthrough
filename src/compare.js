/**
 * Deterministic version comparison. It compares the per-version status
 * snapshots the projection stores at render time; it never reads prose or
 * asks a model which changes matter.
 */

const STATUSES = new Set(['passed', 'failed', 'unverified', 'waived'])

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
}

function statusesOf(snapshot) {
  const value = record(snapshot?.statuses)
  if (value === null) return null
  const out = {}
  for (const [id, status] of Object.entries(value)) {
    if (typeof id !== 'string' || id === '' || !STATUSES.has(status)) return null
    out[id] = status
  }
  return out
}

/**
 * Compare two adjacent rendered versions.
 * @param {{v:number,statuses:Record<string,string>}|null|undefined} previous
 * @param {{v:number,statuses:Record<string,string>}|null|undefined} current
 * @returns {{from:number,to:number,changes:Array<{id:string,from:string|null,to:string|null,kind:string}>,summary:{fixed:number,regressed:number,added:number,removed:number,changed:number}}|null}
 */
export function compareVersions(previous, current) {
  const prev = statusesOf(previous)
  const next = statusesOf(current)
  if (prev === null || next === null) return null
  if (typeof previous.v !== 'number' || typeof current.v !== 'number') return null
  const summary = { fixed: 0, regressed: 0, added: 0, removed: 0, changed: 0 }
  const changes = []
  for (const [id, now] of Object.entries(next)) {
    if (!Object.hasOwn(prev, id)) {
      summary.added += 1
      changes.push({ id, from: null, to: now, kind: 'added' })
      continue
    }
    const before = prev[id]
    if (before === now) continue
    let kind = 'changed'
    if ((before === 'failed' || before === 'unverified') && now === 'passed') {
      kind = 'fixed'
      summary.fixed += 1
    } else if (before === 'passed' && (now === 'failed' || now === 'unverified')) {
      kind = 'regressed'
      summary.regressed += 1
    } else {
      summary.changed += 1
    }
    changes.push({ id, from: before, to: now, kind })
  }
  for (const [id, before] of Object.entries(prev)) {
    if (Object.hasOwn(next, id)) continue
    summary.removed += 1
    changes.push({ id, from: before, to: null, kind: 'removed' })
  }
  return { from: previous.v, to: current.v, changes, summary }
}
