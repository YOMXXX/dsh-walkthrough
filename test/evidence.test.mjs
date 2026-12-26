import test from 'node:test'
import assert from 'node:assert/strict'
import {
  callFileOps,
  extractEvidence,
  normalizeAttachment,
  parseArguments,
  pushEvidence,
  resultFailed,
  withoutExitMarker,
} from '../src/evidence.js'
import { ev } from '../test-support/fixture.mjs'

function call(name, args, turn = 1, callId = 'c1') {
  return { callId, name, turn, args }
}

function resultEvent(seq, content, extra = {}) {
  return ev('tool/result', {
    turn: 1,
    step: 1,
    message: { role: 'tool', id: `r-${seq}`, toolCallId: 'c1', isError: false, content },
    ...extra,
  }, seq)
}

test('parseArguments refuses malformed or oversized payloads', () => {
  assert.deepEqual(parseArguments('{"a":1}'), { a: 1 })
  assert.equal(parseArguments('not json'), null)
  assert.equal(parseArguments('[1,2]'), null)
  assert.equal(parseArguments(''), null)
  assert.equal(parseArguments('x'.repeat(70000)), null)
})

test('shell results become terminal evidence with exit code and excerpt', () => {
  const event = resultEvent(10, [{ type: 'text', text: 'Tests: 12 passed\nAll green\n[exit code: 0]' }])
  const record = extractEvidence(call('bash', { command: 'pnpm test' }, 2, 'c9'), event)
  assert.equal(record.id, 'ev-10')
  assert.equal(record.kind, 'terminal')
  assert.equal(record.command, 'pnpm test')
  assert.equal(record.exitCode, 0)
  assert.equal(record.command.startsWith('$'), false)
  assert.match(record.excerpt, /All green/)
  assert.equal(record.excerpt.includes('[exit code: 0]'), false)
  assert.equal(record.turn, 2)
  assert.equal(record.at, 1_000_000 + 10 * 1000)
})

test('failed shell results are not evidence', () => {
  const failedExit = resultEvent(11, [{ type: 'text', text: 'boom\n[exit code: 1]' }])
  assert.equal(extractEvidence(call('bash', { command: 'pnpm test' }), failedExit), null)
  const isError = resultEvent(12, [{ type: 'text', text: 'nope' }], { error: { name: 'ToolError', code: 'X' } })
  assert.equal(resultFailed(isError.data), true)
  assert.equal(extractEvidence(call('bash', { command: 'pnpm test' }), isError), null)
})

test('jsonl without bash name or empty command produces no evidence', () => {
  assert.equal(extractEvidence(call('unknown_tool', {}), resultEvent(13, [{ type: 'text', text: 'ok' }])), null)
  assert.equal(extractEvidence(call('bash', { command: '  ' }), resultEvent(14, [{ type: 'text', text: 'ok' }])), null)
})

test('file tools become diff evidence through args and apply_patch bodies', () => {
  const write = extractEvidence(call('write', { file_path: 'src/app.js' }), resultEvent(20, [{ type: 'text', text: 'ok' }]))
  assert.equal(write.kind, 'diff')
  assert.equal(write.path, 'src/app.js')
  assert.equal(write.op, 'write')
  assert.deepEqual(write.paths, [{ path: 'src/app.js', op: 'write' }])

  const patch = call('apply_patch', { input: '*** Begin Patch\n*** Update File: a.ts\n@@\n-x\n+y\n*** Add File: b.ts\n+new\n*** Delete File: c.ts\n*** End Patch' })
  const evidence = extractEvidence(patch, resultEvent(21, [{ type: 'text', text: 'ok' }]))
  assert.equal(evidence.kind, 'diff')
  assert.equal(evidence.path, 'a.ts')
  assert.deepEqual(evidence.paths.map((entry) => entry.op), ['update', 'add', 'delete'])

  const present = extractEvidence(call('present', { files: [{ path: 'report.pdf', description: 'final' }, { path: 'notes.md' }] }), resultEvent(22, [{ type: 'text', text: 'presented' }]))
  assert.equal(present.kind, 'file')
  assert.equal(present.paths.length, 2)
  assert.equal(callFileOps('edit', { path: 'x' }).length, 1)
})

test('image blocks become screenshot evidence with a safe attachment ref', () => {
  const event = resultEvent(30, [{
    type: 'image',
    attachment: { attachmentId: 'att-1', mediaType: 'image/png', bytes: 2048, width: 1280, height: 720, name: 'checkout.png', secret: 'drop me' },
  }])
  const record = extractEvidence(call('browser_screenshot', {}), event)
  assert.equal(record.kind, 'screenshot')
  assert.equal(record.summary, 'checkout.png 1280×720')
  assert.deepEqual(record.attachment, { attachmentId: 'att-1', mediaType: 'image/png', bytes: 2048, width: 1280, height: 720, name: 'checkout.png' })
  assert.equal(normalizeAttachment({ mediaType: 'image/png' }), null)
  assert.equal(normalizeAttachment(null), null)
})

test('withoutExitMarker strips only a trailing marker', () => {
  assert.equal(withoutExitMarker('a\nb [exit code: 2] '), 'a\nb')
  assert.equal(withoutExitMarker('[exit code: 0] in the middle\n[exit code: 1]'), '[exit code: 0] in the middle')
})

test('pushEvidence dedupes by id and keeps the newest records', () => {
  let list = []
  for (let index = 0; index < 5; index += 1) list = pushEvidence(list, { id: `ev-${index}`, seq: index })
  const again = pushEvidence(list, { id: 'ev-2', seq: 2 })
  assert.equal(again, list)
  let big = []
  for (let index = 0; index < 200; index += 1) big = pushEvidence(big, { id: `ev-${index}`, seq: index })
  assert.equal(big.length, 160)
  assert.equal(big[0].id, 'ev-40')
})
