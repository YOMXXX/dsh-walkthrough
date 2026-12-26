import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyAccept,
  applyDocCommand,
  applyOutcomes,
  applyPlan,
  applyRecord,
  countStatuses,
  emptyDoc,
  issueItemId,
  normalizeCheck,
  parseCommand,
  statusOf,
} from '../src/items.js'

function docWith(items) {
  const doc = emptyDoc()
  return { ...doc, items }
}

test('normalizeCheck keeps only known kinds and clamps fields', () => {
  assert.equal(normalizeCheck({ kind: 'nope' }), null)
  assert.equal(normalizeCheck({ kind: 'command', run: '   ' }), null)
  const command = normalizeCheck({ kind: 'command', run: '  pnpm   test ', timeoutMs: 999999, expectExit: 300 })
  assert.deepEqual(command, { kind: 'command', run: 'pnpm test', expectExit: 255, timeoutMs: 120000 })
  const exists = normalizeCheck({ kind: 'file-exists', path: 'README.md', contains: 'hi' })
  assert.deepEqual(exists, { kind: 'file-exists', path: 'README.md', contains: 'hi' })
  assert.deepEqual(normalizeCheck({ kind: 'manual' }), { kind: 'manual' })
  assert.deepEqual(normalizeCheck({ kind: 'manual', instructions: ' look ' }), { kind: 'manual', instructions: 'look' })
  assert.equal(normalizeCheck({ kind: 'file-contains', path: 'a', pattern: '' }), null)
})

test('applyPlan adds, updates and replaces items with deterministic ids', () => {
  const first = applyPlan(emptyDoc(), {
    title: 'Checkout flow',
    goal: 'Ship the cart fix',
    items: [
      { statement: 'Cart total is correct', checks: [{ kind: 'command', run: 'pnpm test' }] },
      { statement: 'README documents the fix' },
    ],
  }, { at: 5 })
  assert.equal(first.doc.title, 'Checkout flow')
  assert.equal(first.doc.goal, 'Ship the cart fix')
  assert.deepEqual(first.added.map((entry) => entry.id), ['w1', 'w2'])
  assert.equal(first.doc.items[0].checks.length, 1)
  assert.equal(first.doc.items[0].createdAt, 5)

  const second = applyPlan(first.doc, { items: [{ statement: 'Checkout works on mobile', required: false }] }, { at: 6 })
  assert.deepEqual(second.added.map((entry) => entry.id), ['w3'])
  assert.equal(second.doc.items[2].required, false)

  const third = applyPlan(second.doc, { items: [{ id: 'w1', statement: 'Cart total and tax are correct' }] }, { at: 7 })
  assert.deepEqual(third.updated.map((entry) => entry.id), ['w1'])
  assert.equal(third.doc.items[0].statement, 'Cart total and tax are correct')
  assert.equal(third.doc.items[0].checks.length, 0)

  const cleared = applyPlan(third.doc, { mode: 'replace', items: [{ statement: 'Fresh start' }] }, { at: 8 })
  assert.equal(cleared.doc.items.length, 1)
  assert.equal(cleared.doc.items[0].id, 'w4')
  assert.equal(cleared.doc.issued, 4)
})

test('applyPlan caps items and ignores blank statements', () => {
  let doc = emptyDoc()
  for (let index = 0; index < 45; index += 1) {
    doc = applyPlan(doc, { items: [{ statement: `Item ${index}` }, { statement: '   ' }] }).doc
  }
  assert.equal(doc.items.length, 40)
  assert.equal(doc.items[39].id, 'w40')
})

test('issueItemId never reuses ids after removal', () => {
  const doc = applyPlan(emptyDoc(), { items: [{ statement: 'one' }, { statement: 'two' }] }).doc
  assert.equal(doc.issued, 2)
  const removed = applyDocCommand(doc, 'remove', 'w2', '', { at: 1 })
  assert.equal(removed.doc.items.length, 1)
  assert.equal(issueItemId(removed.doc).id, 'w3')
  const readded = applyDocCommand(removed.doc, 'add', 'three', '', { at: 2 })
  assert.equal(readded.itemId, 'w3')
  assert.equal(readded.doc.issued, 3)
})

test('status derives from checks, confirmation and waivers only', () => {
  const base = { id: 'w1', checkOutcome: null, manualConfirm: null, waiver: null }
  assert.equal(statusOf(base), 'unverified')
  assert.equal(statusOf({ ...base, checkOutcome: 'passed' }), 'passed')
  assert.equal(statusOf({ ...base, checkOutcome: 'failed' }), 'failed')
  assert.equal(statusOf({ ...base, manualConfirm: { at: 1, note: '' } }), 'passed')
  // A failed check cannot be confirmed away; it has to be fixed or waived.
  assert.equal(statusOf({ ...base, checkOutcome: 'failed', manualConfirm: { at: 1, note: '' } }), 'failed')
  assert.equal(statusOf({ ...base, waiver: { reason: 'out of scope', at: 1 } }), 'waived')
  assert.equal(statusOf({ ...base, waiver: { reason: 'out of scope', at: 1 }, checkOutcome: 'failed' }), 'waived')
})

test('countStatuses reports the four buckets', () => {
  const counts = countStatuses([
    { id: 'w1', checkOutcome: 'passed', manualConfirm: null, waiver: null },
    { id: 'w2', checkOutcome: 'failed', manualConfirm: null, waiver: null },
    { id: 'w3', checkOutcome: null, manualConfirm: null, waiver: null },
    { id: 'w4', checkOutcome: null, manualConfirm: null, waiver: { reason: 'ok', at: 1 } },
  ])
  assert.deepEqual(counts, { passed: 1, failed: 1, unverified: 1, waived: 1, total: 4 })
})

test('applyOutcomes sets, clears and ignores unknown ids', () => {
  const doc = applyPlan(emptyDoc(), { items: [{ statement: 'a' }, { statement: 'b' }] }).doc
  const passed = applyOutcomes(doc, { w1: 'passed', w2: 'failed', w9: 'passed' }, 10)
  assert.equal(passed.items[0].checkOutcome, 'passed')
  assert.equal(passed.items[1].checkOutcome, 'failed')
  assert.equal(passed.items[0].checkAt, 10)
  const cleared = applyOutcomes(passed, { w2: 'unverified' }, 11)
  assert.equal(cleared.items[1].checkOutcome, null)
  assert.equal(cleared.items[1].checkDetail, null)
  assert.equal(cleared.items[0].checkOutcome, 'passed')
  assert.equal(applyOutcomes(doc, {}, 1), doc)
})

test('applyRecord attaches notes and evidence links without changing status', () => {
  const doc = applyPlan(emptyDoc(), { items: [{ statement: 'a' }] }).doc
  const recorded = applyRecord(doc, { itemId: 'w1', note: '  looked good  ', evidence: [3, 1, 3, -2] }, { at: 9 })
  assert.equal(recorded.applied, true)
  assert.deepEqual(recorded.doc.items[0].notes, [{ text: 'looked good', at: 9 }])
  assert.deepEqual(recorded.doc.items[0].evidenceSeqs, [1, 3])
  assert.equal(recorded.doc.items[0].checkOutcome, null)
  const missing = applyRecord(doc, { itemId: 'w9', note: 'x' }, { at: 9 })
  assert.equal(missing.applied, false)
  assert.equal(missing.doc, doc)
})

test('applyDocCommand handles human verbs and validates waive reasons', () => {
  let doc = applyPlan(emptyDoc(), { items: [{ statement: 'a' }] }).doc
  const added = applyDocCommand(doc, 'add', 'second', 'thing', { at: 2 })
  assert.equal(added.applied, true)
  assert.equal(added.itemId, 'w2')
  assert.equal(added.doc.items[1].statement, 'second thing')
  assert.equal(added.doc.items[1].source, 'human')

  assert.equal(applyDocCommand(doc, 'waive', 'w1', 'no', { at: 3 }).applied, false)
  const waived = applyDocCommand(doc, 'waive', 'w1', 'out of scope', { at: 3 })
  assert.equal(waived.applied, true)
  assert.equal(statusOf(waived.doc.items[0]), 'waived')

  const confirmed = applyDocCommand(doc, 'confirm', 'w1', 'checked manually', { at: 4 })
  assert.equal(statusOf(confirmed.doc.items[0]), 'passed')
  assert.equal(confirmed.doc.items[0].manualConfirm.note, 'checked manually')
  assert.equal(statusOf(applyDocCommand(confirmed.doc, 'unconfirm', 'w1', '', {}).doc.items[0]), 'unverified')
  assert.equal(statusOf(applyDocCommand(waived.doc, 'unwaive', 'w1', '', {}).doc.items[0]), 'unverified')
  assert.equal(applyDocCommand(doc, 'confirm', 'w9', '', {}).applied, false)
})

test('applyAccept stores the accepted version and note', () => {
  const doc = applyPlan(emptyDoc(), { items: [{ statement: 'a' }] }).doc
  const accepted = applyAccept(doc, { version: 2, at: 5, note: '  looks good ' })
  assert.deepEqual(accepted.acceptance, { version: 2, at: 5, note: 'looks good' })
})

test('parseCommand splits verb, first argument and the rest', () => {
  assert.deepEqual(parseCommand(''), { verb: 'status', arg: '', rest: '' })
  assert.deepEqual(parseCommand('  accept looks   fine '), { verb: 'accept', arg: 'looks', rest: 'fine' })
  assert.deepEqual(parseCommand('waive w2 out of scope'), { verb: 'waive', arg: 'w2', rest: 'out of scope' })
  assert.deepEqual(parseCommand('ADD two words'), { verb: 'add', arg: 'two', rest: 'words' })
  assert.deepEqual(parseCommand('status'), { verb: 'status', arg: '', rest: '' })
})
