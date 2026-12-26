import test from 'node:test'
import assert from 'node:assert/strict'
import { acceptanceLine, checkLabel, formatCounts, formatRecheckText, formatStatus, parseRecheckText, parseStateLine, stateLine } from '../src/markdown.js'
import { applyPlan, countStatuses, emptyDoc, parseCommand } from '../src/items.js'

test('checkLabel covers every check kind', () => {
  assert.equal(checkLabel({ kind: 'command', run: 'pnpm test' }), '$ pnpm test')
  assert.equal(checkLabel({ kind: 'file-exists', path: 'README.md' }), 'file exists: README.md')
  assert.equal(checkLabel({ kind: 'file-exists', path: 'README.md', contains: 'hi' }), 'file README.md contains “hi”')
  assert.equal(checkLabel({ kind: 'file-contains', path: 'a.js', pattern: 'x' }), 'file a.js matches /x/')
  assert.equal(checkLabel({ kind: 'http', url: 'http://127.0.0.1:3000', expectStatus: 204 }), 'GET http://127.0.0.1:3000 → 204')
  assert.equal(checkLabel({ kind: 'manual', instructions: 'look at it' }), 'manual: look at it')
  assert.equal(checkLabel({ kind: 'manual' }), 'manual confirmation')
  assert.equal(checkLabel(null), 'check')
})

test('stateLine round-trips through parseStateLine, last line wins', () => {
  const items = [
    { id: 'w1', checkOutcome: 'passed' },
    { id: 'w2', checkOutcome: 'failed' },
    { id: 'w3', checkOutcome: null },
  ]
  const line = stateLine(items)
  assert.equal(line, 'state: w1=passed,w2=failed,w3=unverified')
  assert.deepEqual(parseStateLine(`noise\n${line}`), { w1: 'passed', w2: 'failed', w3: 'unverified' })
  assert.deepEqual(parseStateLine('state: w1=passed\nstate: w2=failed'), { w2: 'failed' })
  assert.equal(parseStateLine('nothing here'), null)
  assert.deepEqual(parseStateLine('state: bad=maybe,w1=passed'), { w1: 'passed' })
})

test('formatRecheckText round-trips through parseRecheckText', () => {
  const text = formatRecheckText({
    version: 2,
    file: '.dsh/walkthroughs/demo-abcd1234/v2/index.html',
    counts: { passed: 1, failed: 1, unverified: 0, waived: 0, total: 2 },
    rows: [
      { id: 'w1', status: 'passed', outcome: 'passed', label: 'pnpm test', detail: 'exit 0', ms: 120 },
      { id: 'w2', status: 'failed', outcome: 'failed', label: 'file exists: README.md', detail: 'missing: README.md', ms: 3 },
    ],
  })
  assert.match(text, /^version: 2$/m)
  assert.match(text, /^file: \.dsh\/walkthroughs\/demo-abcd1234\/v2\/index\.html$/m)
  assert.match(text, /^counts: 1 passed · 1 failed · 0 unverified · 0 waived$/m)
  assert.match(text, /^w1 passed {2}120ms  pnpm test — exit 0$/m)
  const parsed = parseRecheckText(text)
  assert.deepEqual(parsed, {
    version: 2,
    file: '.dsh/walkthroughs/demo-abcd1234/v2/index.html',
    outcomes: { w1: 'passed', w2: 'failed' },
  })
  assert.equal(parseRecheckText('no markers'), null)
  assert.equal(parseRecheckText('version: 1\nstate: w1=passed'), null)
  assert.equal(parseRecheckText('version: 1\nfile: x\n'), null)
})

test('formatStatus describes items, versions and evidence', () => {
  const doc = applyPlan(emptyDoc(), { title: 'Cart', goal: 'Fix totals', items: [{ statement: 'Total is right' }, { statement: 'Docs updated', required: false }] }).doc
  const withOutcomes = { ...doc, items: doc.items.map((item, index) => (index === 0 ? { ...item, checkOutcome: 'passed' } : item)) }
  const status = formatStatus(withOutcomes, [{ id: 'ev-1' }], [{ v: 1, file: '.dsh/x/v1/index.html', counts: { passed: 1, failed: 0, unverified: 1, waived: 0, total: 2 } }], { note: 'Next: /walkthrough accept' })
  assert.match(status, /^Walkthrough: Cart — 1 passed · 0 failed · 1 unverified · 0 waived/)
  assert.match(status, /w1 {2}passed/)
  assert.match(status, /w2 {2}unverified/)
  assert.match(status, /Latest: v1 → \.dsh\/x\/v1\/index\.html/)
  assert.match(status, /Evidence captured: 1/)
  assert.match(status, /Next: \/walkthrough accept/)
  const empty = formatStatus(emptyDoc(), [], [])
  assert.match(empty, /No acceptance items yet/)
  assert.match(empty, /No rendered walkthrough yet/)
})

test('formatCounts and acceptanceLine stay stable', () => {
  assert.equal(formatCounts({ passed: 3, failed: 1, unverified: 2, waived: 0, total: 6 }), '3 passed · 1 failed · 2 unverified · 0 waived')
  const doc = applyPlan(emptyDoc(), { items: [{ statement: 'a' }] }).doc
  const line = acceptanceLine({ ...doc, items: [{ ...doc.items[0], checkOutcome: 'passed' }] }, [{ v: 3, file: 'x', counts: countStatuses(doc.items) }])
  assert.match(line, /^Accepted v3 on .+ — 1 passed/)
})

test('parseCommand tolerates extra whitespace and unknown verbs', () => {
  assert.deepEqual(parseCommand('   confirm   w1   looks   good  '), { verb: 'confirm', arg: 'w1', rest: 'looks   good' })
  assert.equal(parseCommand('bogus thing').verb, 'bogus')
})
