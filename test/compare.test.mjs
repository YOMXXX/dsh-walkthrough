import test from 'node:test'
import assert from 'node:assert/strict'
import { compareVersions } from '../src/compare.js'

const snapshot = (v, statuses) => ({ v, statuses })

test('compareVersions classifies fixed, regressed and changed transitions', () => {
  const comparison = compareVersions(
    snapshot(1, { w1: 'failed', w2: 'passed', w3: 'unverified', w4: 'passed', w5: 'waived' }),
    snapshot(2, { w1: 'passed', w2: 'failed', w3: 'passed', w4: 'waived', w5: 'passed' }),
  )
  assert.deepEqual(comparison.summary, { fixed: 2, regressed: 1, added: 0, removed: 0, changed: 2 })
  assert.deepEqual(comparison.changes.map((change) => [change.id, change.kind]), [
    ['w1', 'fixed'],
    ['w2', 'regressed'],
    ['w3', 'fixed'],
    ['w4', 'changed'],
    ['w5', 'changed'],
  ])
  assert.equal(comparison.from, 1)
  assert.equal(comparison.to, 2)
})

test('compareVersions reports added and removed items by id', () => {
  const comparison = compareVersions(
    snapshot(1, { w1: 'passed', w2: 'failed' }),
    snapshot(2, { w1: 'passed', w3: 'unverified' }),
  )
  assert.deepEqual(comparison.summary, { fixed: 0, regressed: 0, added: 1, removed: 1, changed: 0 })
  assert.deepEqual(comparison.changes, [
    { id: 'w3', from: null, to: 'unverified', kind: 'added' },
    { id: 'w2', from: 'failed', to: null, kind: 'removed' },
  ])
})

test('compareVersions returns an empty change list when nothing changed', () => {
  const comparison = compareVersions(
    snapshot(3, { w1: 'passed', w2: 'waived' }),
    snapshot(4, { w1: 'passed', w2: 'waived' }),
  )
  assert.deepEqual(comparison.changes, [])
  assert.deepEqual(comparison.summary, { fixed: 0, regressed: 0, added: 0, removed: 0, changed: 0 })
})

test('compareVersions refuses missing or malformed snapshots', () => {
  assert.equal(compareVersions(undefined, snapshot(2, { w1: 'passed' })), null)
  assert.equal(compareVersions(snapshot(1, { w1: 'passed' }), null), null)
  assert.equal(compareVersions({ v: 1 }, snapshot(2, { w1: 'passed' })), null)
  assert.equal(compareVersions(snapshot(1, { w1: 'bogus' }), snapshot(2, {})), null)
  assert.equal(compareVersions({ v: '1', statuses: {} }, snapshot(2, {})), null)
})
