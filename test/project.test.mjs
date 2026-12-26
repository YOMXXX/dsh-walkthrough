import test from 'node:test'
import assert from 'node:assert/strict'
import { formatRecheckText } from '../src/markdown.js'
import { applyEvent, createViewBuilder, initState, PROJECTION_KEY } from '../src/project.js'
import { call, command, commandDone, ev, header, result, user } from '../test-support/fixture.mjs'

function fold(events, state = initState(header())) {
  for (const event of events) state = applyEvent(state, event)
  return state
}

test('projection key is stable', () => {
  assert.equal(PROJECTION_KEY, 'walkthrough')
})

test('the fold seeds the title and goal from the first human prompt', () => {
  const state = fold([user('Fix the cart total bug', 1)])
  assert.equal(state.doc.title, 'Fix the cart total bug')
  assert.equal(state.doc.goal, 'Fix the cart total bug')
  // Synthetic context messages do not seed anything.
  const synthetic = fold([user('ignore me', 2, { kind: 'agent' }), ev('turn/start', { turn: 1 }, 3)])
  assert.equal(synthetic.doc.title, '')
  // A later prompt does not overwrite the seeded title and goal.
  const later = applyEvent(state, user('second prompt', 4))
  assert.equal(later.doc.title, 'Fix the cart total bug')
  assert.equal(later.doc.goal, 'Fix the cart total bug')
  // Unrelated events keep the same state reference.
  const base = initState(header())
  assert.equal(applyEvent(base, ev('turn/start', { turn: 1 }, 1)), base)
  assert.equal(applyEvent(base, ev('assistant/message', { turn: 1 }, 2)), base)
  assert.equal(applyEvent(base, ev('turn/end', { turn: 1, reason: { kind: 'completed' } }, 3)), base)
})

test('walk_plan applies only on a successful result and is deterministic', () => {
  const events = [
    call('walk_plan', { title: 'Cart', goal: 'Fix totals', items: [{ statement: 'Totals add up', checks: [{ kind: 'command', run: 'pnpm test' }] }, { statement: 'Docs note the fix' }] }, 1, 10, 'c1'),
    result('c1', 'planned', 1, 11),
    call('walk_plan', { items: [{ statement: 'never applied' }] }, 1, 12, 'c2'),
    result('c2', 'Error: bad schema', 1, 13, { isError: true }),
  ]
  const state = fold(events)
  assert.equal(state.doc.title, 'Cart')
  assert.equal(state.doc.goal, 'Fix totals')
  assert.deepEqual(state.doc.items.map((item) => item.id), ['w1', 'w2'])
  assert.equal(state.doc.items[0].checks[0].run, 'pnpm test')
  assert.equal(state.pendingCalls.length, 0)
  assert.equal(state.pendingCalls.includes('c2'), false)
  // A forked/replayed log produces the identical document.
  const replay = fold(events)
  assert.deepEqual(replay.doc, state.doc)
})

test('unrelated tool results never enter the ledger; shell results become evidence', () => {
  const events = [
    call('bash', { command: 'pnpm test' }, 1, 20, 'c3'),
    result('c3', 'Tests: 12 passed\n[exit code: 0]', 1, 21),
    call('edit', { file_path: 'src/cart.js' }, 1, 22, 'c4'),
    result('c4', 'ok', 1, 23),
    call('bash', { command: 'pnpm lint' }, 1, 24, 'c5'),
    result('c5', 'ERR\n[exit code: 1]', 1, 25),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', id: 'x', toolCallId: 'unknown', isError: false, content: [] } }, 26),
  ]
  const state = fold(events)
  assert.deepEqual(state.evidence.map((entry) => entry.kind), ['terminal', 'diff'])
  assert.equal(state.evidence[0].exitCode, 0)
  assert.equal(state.evidence[1].path, 'src/cart.js')
  assert.equal(state.pendingCalls.length, 0)
})

test('walk_render meta folds versions and outcomes; evidence invalidation keeps statuses honest', () => {
  const base = [
    user('Fix the cart total bug', 1),
    call('walk_plan', { title: 'Cart totals', items: [{ statement: 'Tests pass', checks: [{ kind: 'command', run: 'pnpm test' }] }, { statement: 'Docs updated' }] }, 1, 2, 'c1'),
    result('c1', 'ok', 1, 3),
    call('walk_render', {}, 2, 4, 'c2'),
  ]
  const renderResult = result('c2', 'rendered', 2, 5, {
    meta: {
      v: 1,
      file: '.dsh/walkthroughs/cart-abcd1234/v1/index.html',
      counts: { passed: 1, failed: 0, unverified: 1, waived: 0, total: 2 },
      outcomes: { w1: 'passed', w2: 'unverified' },
    },
  })
  const state = fold([...base, renderResult])
  assert.equal(state.versions.length, 1)
  assert.deepEqual(state.versions[0].counts, { passed: 1, failed: 0, unverified: 1, waived: 0, total: 2 })
  assert.equal(state.versions[0].file, '.dsh/walkthroughs/cart-abcd1234/v1/index.html')
  assert.equal(state.doc.items[0].checkOutcome, 'passed')
  assert.equal(state.doc.items[1].checkOutcome, null)

  const view = createViewBuilder()(state)
  assert.equal(view.counts.passed, 1)
  assert.equal(view.counts.unverified, 1)
  assert.equal(view.phase, 'review')
  assert.equal(view.latestVersion, 1)
  assert.equal(view.canAccept, true)
  assert.equal(view.items[0].status, 'passed')
  assert.equal(view.items[1].status, 'unverified')
})

test('human commands fold only on success and mirror the handler validation', () => {
  const events = [
    call('walk_plan', { items: [{ statement: 'Tests pass', checks: [{ kind: 'command', run: 'pnpm test' }] }] }, 1, 2, 'c1'),
    result('c1', 'ok', 1, 3),
    call('walk_render', {}, 1, 4, 'c2'),
    result('c2', 'rendered', 1, 5, { meta: { v: 1, file: 'v1/index.html', outcomes: { w1: 'failed' } } }),
    command('k1', 'walkthrough', 'add Ship the migration guide', 6),
    commandDone('k1', 7, 'success', 'Added w2'),
    command('k2', 'walkthrough', 'waive w9 because', 8),
    commandDone('k2', 9, 'error', 'no item'),
    command('k3', 'walkthrough', 'waive w1 because the flaky env', 10),
    commandDone('k3', 11, 'success', 'Waived w1'),
    command('k4', 'walkthrough', 'confirm w2 reviewed by me', 12),
    commandDone('k4', 13, 'success', 'Confirmed w2'),
    command('other', 'brief', 'status', 14),
    commandDone('other', 15, 'success', 'ignored by this fold'),
  ]
  const state = fold(events)
  assert.deepEqual(state.doc.items.map((item) => item.id), ['w1', 'w2'])
  assert.equal(state.doc.items[0].waiver.reason, 'because the flaky env')
  assert.equal(state.doc.items[1].manualConfirm.note, 'reviewed by me')
  assert.equal(state.doc.items[1].source, 'human')
  const view = createViewBuilder()(state)
  assert.equal(view.items[0].status, 'waived')
  assert.equal(view.items[1].status, 'passed')
  assert.equal(view.canAccept, true)
  assert.equal(state.pendingCommands.length, 0)
})

test('accept records the latest version and recheck invalidates it', () => {
  const events = [
    call('walk_plan', { title: 'Cart', items: [{ statement: 'Tests pass', checks: [{ kind: 'command', run: 'pnpm test' }] }] }, 1, 2, 'c1'),
    result('c1', 'ok', 1, 3),
    call('walk_render', {}, 1, 4, 'c2'),
    result('c2', 'rendered', 1, 5, { meta: { v: 1, file: '.dsh/walkthroughs/cart-abcd1234/v1/index.html', outcomes: { w1: 'failed' } } }),
    command('k1', 'walkthrough', 'accept not yet', 6),
    commandDone('k1', 7, 'error', 'cannot accept while required items fail'),
    command('k2', 'walkthrough', 'confirm w1 looked at it', 8),
    commandDone('k2', 9, 'success', 'Confirmed w1'),
    command('k2b', 'walkthrough', 'accept looks good to me', 10),
    commandDone('k2b', 11, 'error', 'cannot accept while required items fail'),
    command('k3', 'walkthrough', 'waive w1 accepted risk for this release', 12),
    commandDone('k3', 13, 'success', 'Waived w1'),
    command('k4', 'walkthrough', 'accept looks good to me', 14),
    commandDone('k4', 15, 'success', 'Accepted v1'),
  ]
  const accepted = fold(events)
  assert.deepEqual(accepted.doc.acceptance, { version: 1, at: 1_000_000 + 15 * 1000, note: 'looks good to me' })
  assert.equal(accepted.doc.items[0].waiver.reason, 'accepted risk for this release')
  let view = createViewBuilder()(accepted)
  assert.equal(view.acceptance.current, true)

  const recheckText = formatRecheckText({
    version: 2,
    file: '.dsh/walkthroughs/cart-abcd1234/v2/index.html',
    counts: { passed: 1, failed: 0, unverified: 0, waived: 0, total: 1 },
    rows: [{ id: 'w1', status: 'passed', outcome: 'passed', label: 'pnpm test', detail: 'exit 0', ms: 80 }],
  })
  const rechecked = fold([
    command('k5', 'walkthrough', 'recheck', 16),
    commandDone('k5', 17, 'success', recheckText),
    command('k6', 'walkthrough', 'unwaive w1', 18),
    commandDone('k6', 19, 'success', 'Removed waiver from w1'),
  ], accepted)
  view = createViewBuilder()(rechecked)
  assert.equal(view.latestVersion, 2)
  assert.equal(view.items[0].status, 'passed')
  assert.equal(view.acceptance.version, 1)
  assert.equal(view.acceptance.current, false)
  assert.deepEqual(rechecked.versions.map((entry) => entry.v), [1, 2])
})

test('view builder memoizes by state reference', () => {
  const view = createViewBuilder()
  const state = initState(header())
  const first = view(state)
  assert.equal(view(state), first)
  assert.notEqual(view({ ...state }), first)
  assert.equal(view(null), null)
})

test('phases follow items and rendered versions', () => {
  const view = createViewBuilder()
  const planned = fold([
    call('walk_plan', { items: [{ statement: 'a' }] }, 1, 2, 'c1'),
    result('c1', 'ok', 1, 3),
  ])
  assert.equal(view(planned).phase, 'collect')
  assert.equal(view(initState(header())).phase, 'plan')
  assert.equal(view(planned).canAccept, false)
})
