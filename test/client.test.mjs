import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const loaded = []
globalThis.window = { __ModuleLoader__: { load(definition) { loaded.push(definition) } } }
await import('../client.js')
const definition = loaded[0]
const fakeReact = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  Component: class {},
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {},
  useRef: (value) => ({ current: value }),
}
const client = definition.factory((specifier) => {
  if (specifier === 'react') return fakeReact
  throw new Error(`unexpected require: ${specifier}`)
})

const VIEW = {
  v: 1,
  title: 'Fix cart totals',
  goal: 'Tax adds up',
  counts: { passed: 2, failed: 1, unverified: 1, waived: 0, total: 4 },
  items: [
    { id: 'w1', statement: 'Tests pass', status: 'passed', required: true, checks: [], checkDetail: 'exit 0', evidence: ['ev-1'], notes: [] },
    { id: 'w2', statement: 'Docs updated', status: 'failed', required: true, checks: [], checkDetail: 'missing: README.md', evidence: [], notes: [] },
    { id: 'w3', statement: 'Manual review', status: 'unverified', required: true, checks: [], checkDetail: null, evidence: [], notes: [] },
    { id: 'w4', statement: 'Optional nice-to-have', status: 'passed', required: false, checks: [], checkDetail: null, evidence: [], notes: [] },
  ],
  latestVersion: 2,
  canAccept: false,
  acceptance: null,
  versions: [],
}

test('client module registers with the expected identity and injects', () => {
  assert.equal(definition.id, 'dsh-walkthrough')
  assert.deepEqual(client.inject, ['slots', 'locale', 'sessions', 'remote', 'remote.commands'])
  assert.equal(typeof client.apply, 'function')
})

test('en and zh dictionaries carry the same keys and no blanks', () => {
  const { DICT } = client.__test
  const en = Object.keys(DICT.en).sort()
  const zh = Object.keys(DICT.zh).sort()
  assert.deepEqual(zh, en)
  for (const key of en) {
    assert.ok(DICT.en[key].length > 0, `en.${key}`)
    assert.ok(DICT.zh[key].length > 0, `zh.${key}`)
  }
  assert.equal(DICT.en.sendBack, 'Send back with notes')
  assert.equal(DICT.zh.accept, '验收通过此版本')
})

test('buildFeedbackMessage flags failed and unverified required items plus the note', () => {
  const { buildFeedbackMessage } = client.__test
  const message = buildFeedbackMessage(VIEW, '  The empty state still looks broken.  ')
  assert.match(message, /^Walkthrough review on v2 — please address the notes below, then call walk_render again\./)
  assert.match(message, /- w2 \[failed: missing: README\.md\] Docs updated/)
  assert.match(message, /- w3 \[unverified\] Manual review/)
  assert.equal(message.includes('w1'), false)
  assert.equal(message.includes('w4'), false)
  assert.match(message, /The empty state still looks broken\./)
  assert.equal(message.includes('Fix or prove the flagged items'), false)
})

test('buildFeedbackMessage refuses an empty note when nothing is flagged', () => {
  const { buildFeedbackMessage } = client.__test
  const clean = { ...VIEW, counts: { passed: 4, failed: 0, unverified: 0, waived: 0, total: 4 }, items: VIEW.items.map((item) => ({ ...item, status: 'passed' })) }
  assert.equal(buildFeedbackMessage(clean, '   '), null)
  const withNote = buildFeedbackMessage(clean, 'Can the copy be warmer?')
  assert.match(withNote, /Can the copy be warmer\?/)
  assert.equal(withNote.includes('Fix or prove'), false)
})

test('buildFeedbackMessage without a note still asks for flagged items to be addressed', () => {
  const { buildFeedbackMessage } = client.__test
  const message = buildFeedbackMessage(VIEW, '')
  assert.match(message, /- w2 \[failed: missing: README\.md\]/)
  assert.match(message, /do not mark them passed yourself/)
})

test('acceptCommandLine and command result helpers normalise host shapes', () => {
  const { acceptCommandLine, commandFailed, commandResultText } = client.__test
  assert.equal(acceptCommandLine('  looks   good  '), '/walkthrough accept looks good')
  assert.equal(acceptCommandLine(''), '/walkthrough accept')
  assert.equal(acceptCommandLine('   '), '/walkthrough accept')
  assert.equal(acceptCommandLine('x'.repeat(400)).length, '/walkthrough accept '.length + 180)

  assert.equal(commandResultText(null), '')
  assert.equal(commandResultText('plain'), 'plain')
  assert.equal(commandResultText({ ok: true, value: { kind: 'success', text: 'done' } }), 'done')
  assert.equal(commandResultText({ ok: true, value: 'done' }), 'done')
  assert.equal(commandResultText({ ok: false, error: { message: 'nope' } }), 'nope')
  assert.equal(commandFailed({ ok: true, value: { kind: 'success', text: 'x' } }), false)
  assert.equal(commandFailed({ ok: true, value: { kind: 'error', text: 'x' } }), true)
  assert.equal(commandFailed({ ok: false }), true)
  assert.equal(commandFailed(null), true)
  assert.equal(commandFailed({ ok: true }), false)
})

test('countsLine and pct are safe on empty or invalid input', () => {
  const { countsLine, pct, checkLabel } = client.__test
  const t = (key) => client.__test.DICT.en[key]
  assert.equal(countsLine(VIEW.counts, t), '2/4 passed · 1 failed · 1 unverified')
  assert.equal(countsLine(undefined, t), '0/0 passed · 0 failed · 0 unverified')
  assert.equal(pct(1, 4), 25)
  assert.equal(pct(5, 0), 0)
  assert.equal(checkLabel({ kind: 'command', run: 'pnpm test' }), '$ pnpm test')
  assert.equal(checkLabel({ kind: 'manual', instructions: 'look' }), 'manual: look')
  assert.equal(checkLabel({ kind: 'file-exists', path: 'a' }), 'file exists: a')
})

test('the panel component renders the review surface without throwing', () => {
  const { PanelView, EMPTY } = client.__test
  const props = {
    data: VIEW,
    t: (key) => client.__test.DICT.en[key],
    sessionId: 'session-1',
    onSendBack: async () => ({ ok: true }),
    onCommand: async () => ({ ok: true, text: '' }),
  }
  // Functional components can be invoked directly when they use no hooks; the
  // panel uses React hooks, so exercise the empty state (hook-free branch) and
  // verify the view contract carried by the projection.
  const empty = PanelView({ ...props, data: EMPTY })
  assert.equal(empty.type, 'div')
  const full = PanelView(props)
  assert.equal(full.type, 'div')
  const serialized = JSON.stringify(full, (key, value) => (typeof value === 'function' ? '[fn]' : value))
  assert.match(serialized, /Fix cart totals/)
  assert.match(serialized, /Accept this version/)
  assert.match(serialized, /Send back with notes/)
  assert.match(serialized, /Recheck now/)
})

test('CSS is scoped and does not hardcode a single theme', () => {
  const { CSS } = client.__test
  assert.match(CSS, /\.dsw-wrap/)
  assert.match(CSS, /var\(--dsw-alias-brand-primary/)
  assert.match(CSS, /prefers-color-scheme|var\(--dsw-alias-bg-layer-1/)
  assert.equal(/<script/i.test(CSS), false)
})

test('the client bundle stays loadable and has no top-level imports', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  assert.equal(/^\s*import\s/m.test(source), false)
  assert.equal(/^\s*export\s/m.test(source), false)
  assert.match(source, /window\.__ModuleLoader__\.load\(/)
})
