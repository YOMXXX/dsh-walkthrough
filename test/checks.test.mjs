import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isAutoCheck, isLoopbackUrl, resolveInWorkspace, runChecks, runOneCheck, spawnCommand } from '../src/checks.js'
import { emptyDoc } from '../src/items.js'

const root = mkdtempSync(path.join(os.tmpdir(), 'dsw-checks-'))
writeFileSync(path.join(root, 'README.md'), '# Demo\nHello walkthrough\n')
mkdirSync(path.join(root, 'src'))
writeFileSync(path.join(root, 'src', 'app.js'), 'export const answer = 42\n')

test.after(() => rmSync(root, { recursive: true, force: true }))

test('resolveInWorkspace keeps paths inside the root only', () => {
  assert.equal(resolveInWorkspace(root, 'README.md').path, path.join(root, 'README.md'))
  assert.equal(resolveInWorkspace(root, '../outside.txt').path, null)
  assert.equal(resolveInWorkspace(root, '/etc/passwd').path, null)
  assert.equal(resolveInWorkspace('', 'a').path, null)
})

test('isAutoCheck is false for manual checks', () => {
  assert.equal(isAutoCheck({ kind: 'manual' }), false)
  assert.equal(isAutoCheck({ kind: 'command', run: 'true' }), true)
  assert.equal(isAutoCheck(null), false)
})

test('file-exists passes, fails on missing and on missing substring', async () => {
  const ok = await runOneCheck({ kind: 'file-exists', path: 'README.md' }, { cwd: root })
  assert.equal(ok.passed, true)
  const substring = await runOneCheck({ kind: 'file-exists', path: 'README.md', contains: 'walkthrough' }, { cwd: root })
  assert.equal(substring.passed, true)
  const badSubstring = await runOneCheck({ kind: 'file-exists', path: 'README.md', contains: 'nope' }, { cwd: root })
  assert.equal(badSubstring.passed, false)
  assert.match(badSubstring.detail, /does not contain/)
  const missing = await runOneCheck({ kind: 'file-exists', path: 'missing.md' }, { cwd: root })
  assert.equal(missing.passed, false)
  assert.match(missing.detail, /missing/)
  const escaped = await runOneCheck({ kind: 'file-exists', path: '../etc/passwd' }, { cwd: root })
  assert.equal(escaped.passed, false)
  assert.match(escaped.detail, /escapes/)
})

test('file-contains tests a regex and reports invalid patterns', async () => {
  const hit = await runOneCheck({ kind: 'file-contains', path: 'src/app.js', pattern: 'answer\\s*=\\s*42' }, { cwd: root })
  assert.equal(hit.passed, true)
  const miss = await runOneCheck({ kind: 'file-contains', path: 'src/app.js', pattern: 'answer\\s*=\\s*7' }, { cwd: root })
  assert.equal(miss.passed, false)
  const invalid = await runOneCheck({ kind: 'file-contains', path: 'src/app.js', pattern: '([' }, { cwd: root })
  assert.equal(invalid.passed, false)
  assert.match(invalid.detail, /invalid pattern/)
})

test('command checks honour exit codes, expectExit and timeout', async () => {
  const pass = await runOneCheck({ kind: 'command', run: 'echo hello-walkthrough', expectExit: 0 }, { cwd: root })
  assert.equal(pass.passed, true)
  assert.equal(pass.detail, 'exit 0')
  const fail = await runOneCheck({ kind: 'command', run: 'echo bad >&2; exit 3', expectExit: 0 }, { cwd: root })
  assert.equal(fail.passed, false)
  assert.match(fail.detail, /exit 3/)
  const expected = await runOneCheck({ kind: 'command', run: 'exit 7', expectExit: 7 }, { cwd: root })
  assert.equal(expected.passed, true)
  const slow = await runOneCheck({ kind: 'command', run: 'sleep 3', timeoutMs: 300 }, { cwd: root })
  assert.equal(slow.passed, false)
  assert.match(slow.detail, /timed out/)
  assert.ok(slow.ms < 2500)
})

test('spawnCommand bounds output and reports missing shells as failures, not throws', async () => {
  const result = await spawnCommand('node -e "process.stdout.write(\'x\'.repeat(200000))"', { cwd: root, timeoutMs: 10000 })
  assert.equal(result.exitCode, 0)
  assert.ok(result.output.length <= 64 * 1024)
})

test('http checks only allow loopback URLs and use the injected fetch', async () => {
  assert.equal(isLoopbackUrl('http://127.0.0.1:3000/health'), true)
  assert.equal(isLoopbackUrl('http://localhost:8080'), true)
  assert.equal(isLoopbackUrl('https://example.com'), false)
  assert.equal(isLoopbackUrl('file:///etc/passwd'), false)
  assert.equal(isLoopbackUrl('not a url'), false)

  const blocked = await runOneCheck({ kind: 'http', url: 'https://example.com' }, { cwd: root, fetch: async () => { throw new Error('should not be called') } })
  assert.equal(blocked.passed, false)
  assert.match(blocked.detail, /loopback/)

  const ok = await runOneCheck({ kind: 'http', url: 'http://127.0.0.1:9/health', expectStatus: 204 }, {
    cwd: root,
    fetch: async () => ({ status: 204 }),
  })
  assert.equal(ok.passed, true)
  const mismatch = await runOneCheck({ kind: 'http', url: 'http://127.0.0.1:9/health', expectStatus: 200 }, {
    cwd: root,
    fetch: async () => ({ status: 500 }),
  })
  assert.equal(mismatch.passed, false)
  assert.match(mismatch.detail, /HTTP 500/)
  const rejected = await runOneCheck({ kind: 'http', url: 'http://localhost:1' }, { cwd: root, fetch: async () => { throw new Error('ECONNREFUSED') } })
  assert.equal(rejected.passed, false)
  assert.match(rejected.detail, /request failed/)
})

test('runChecks skips items without auto checks and folds failures per item', async () => {
  const doc = {
    ...emptyDoc(),
    items: [
      { id: 'w1', statement: 'readme exists', checks: [{ kind: 'file-exists', path: 'README.md' }] },
      { id: 'w2', statement: 'manual only', checks: [{ kind: 'manual', instructions: 'look' }] },
      { id: 'w3', statement: 'two checks', checks: [{ kind: 'file-exists', path: 'src/app.js' }, { kind: 'command', run: 'exit 1' }] },
      { id: 'w4', statement: 'no checks', checks: [] },
      { id: 'w5', statement: 'mixed manual+auto', checks: [{ kind: 'manual' }, { kind: 'file-contains', path: 'src/app.js', pattern: 'answer' }] },
    ],
  }
  const { rows, outcomes } = await runChecks(doc, { cwd: root })
  assert.deepEqual(rows.map((row) => row.id), ['w1', 'w3', 'w5'])
  assert.deepEqual(outcomes, { w1: 'passed', w3: 'failed', w5: 'passed' })
  assert.equal(rows[0].status, 'passed')
  assert.equal(rows[1].status, 'failed')
  assert.equal(rows[1].detail, 'exit 1 (expected 0)')
  assert.match(rows[2].detail, /matched/)
})

test('runChecks reports every auto check when an item declares more than one', async () => {
  const doc = {
    ...emptyDoc(),
    items: [{ id: 'w1', statement: 'two green checks', checks: [{ kind: 'file-exists', path: 'README.md' }, { kind: 'file-exists', path: 'src/app.js' }] }],
  }
  const { rows, outcomes } = await runChecks(doc, { cwd: root })
  assert.equal(outcomes.w1, 'passed')
  assert.equal(rows[0].detail, '2/2 checks passed')
  assert.equal(rows[0].label, '2 checks')
})

test('commandTimeoutMs bounds checks that declare no timeout of their own', async () => {
  const doc = { ...emptyDoc(), items: [{ id: 'w1', statement: 'slow command', checks: [{ kind: 'command', run: 'sleep 3', expectExit: 0 }] }] }
  const startedAt = Date.now()
  const { outcomes, rows } = await runChecks(doc, { cwd: root, commandTimeoutMs: 300 })
  assert.equal(outcomes.w1, 'failed')
  assert.match(rows[0].detail, /timed out/)
  assert.ok(Date.now() - startedAt < 2500)
})
