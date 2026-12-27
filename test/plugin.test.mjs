import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply, inject, name, resolveConfig } from '../index.js'
import { applyEvent, initState } from '../src/project.js'
import { call, command, commandDone, header, result, user, SESSION_ID } from '../test-support/fixture.mjs'

const workroot = mkdtempSync(path.join(os.tmpdir(), 'dsw-plugin-'))
test.after(() => rmSync(workroot, { recursive: true, force: true }))

function makeWorkspace(label) {
  const cwd = mkdtempSync(path.join(workroot, `${label}-`))
  writeFileSync(path.join(cwd, 'README.md'), '# Demo\nhello walkthrough\n')
  return cwd
}

function setup({ cwd, config = {}, prompt = true }) {
  let state = initState(header({ cwd }), 0)
  const session = { id: SESSION_ID, header: header({ cwd }) }
  const tools = new Map()
  let commandDef = null
  let projectionDef = null
  const warnings = []
  const promptSections = []
  const promptService = {
    section(definition) { promptSections.push(definition); return () => {} },
  }
  const ctx = {
    logger: { warn: (...parts) => { warnings.push(parts.join(' ')) } },
    get(service) {
      if (service === 'sessionProjections') {
        return {
          register(definition) {
            projectionDef = definition
            return { stateOf: () => state }
          },
        }
      }
      if (service === 'workingDirectory') return { get: () => cwd }
      if (service === 'agents') return { get: () => ({ session }) }
      if (service === 'systemPrompt') return prompt ? promptService : undefined
      return undefined
    },
    inject(deps, fn) {
      if (deps.includes('commands')) {
        fn({
          effect: (body) => body(),
          commands: { register: (definition) => { commandDef = definition; return () => {} } },
        })
      }
    },
    tools: { register: (definition) => { tools.set(definition.name, definition); return () => {} } },
  }
  apply(ctx, config)
  const env = {
    ctx, cwd, session, tools, warnings, promptSections,
    get command() { return commandDef },
    get projection() { return projectionDef },
    get state() { return state },
    appendEvent(event) { state = projectionDef.apply(state, event) },
    view() { return projectionDef.wire.view(state) },
  }
  const exec = { agent: { id: 'agent-1', session }, callId: 'x', signal: undefined }
  env.callTool = async (toolName, args, seq) => {
    const definition = tools.get(toolName)
    assert.ok(definition, `tool ${toolName} is registered`)
    const callId = `call-s${seq}`
    env.appendEvent(call(toolName, args, 1, seq, callId))
    let value
    let error = null
    try {
      value = await definition.execute(args, { ...exec, callId })
    } catch (caught) {
      error = caught
    }
    if (error !== null) {
      env.appendEvent(result(callId, `Error: ${error.message}`, 1, seq + 1, { isError: true }))
      return { value: undefined, error }
    }
    const meta = typeof definition.output.presentationMeta === 'function' ? definition.output.presentationMeta(args, value) : undefined
    env.appendEvent(result(callId, typeof value?.text === 'string' ? value.text : 'ok', 1, seq + 1, meta === undefined ? {} : { meta }))
    return { value, error: null }
  }
  env.runCommand = async (raw, seq) => {
    assert.ok(commandDef, 'command /walkthrough is registered')
    const commandId = `cmd-s${seq}`
    env.appendEvent(command(commandId, 'walkthrough', raw, seq))
    const outcome = await commandDef.handler({ rawInput: raw, agent: { id: 'agent-1', session } })
    env.appendEvent(commandDone(commandId, seq + 1, outcome.kind, outcome.text ?? ''))
    return outcome
  }
  return env
}

test('plugin metadata and projection registration', async () => {
  const env = setup({ cwd: makeWorkspace('meta') })
  assert.equal(name, 'dsh-walkthrough')
  assert.deepEqual(inject, ['tools', 'sessionProjections'])
  await Promise.resolve()
  assert.equal(env.warnings.length, 0)
  assert.equal(env.projection.key, 'walkthrough')
  assert.equal(env.projection.stateVersion, 2)
  assert.equal(env.projection.wire.summary, false)
  assert.equal(env.projection.wire.viewSchema.parse(env.view()).phase, 'plan')
  assert.equal(env.projection.stateSchema.parse(env.state).v, 1)
  assert.deepEqual([...env.tools.keys()].sort(), ['walk_plan', 'walk_record', 'walk_render', 'walk_status'])
  assert.equal(env.command.name, 'walkthrough')
  // The schema views survive a hostile checkpoint.
  assert.equal(env.projection.stateSchema.parse(null).doc.items.length, 0)
  assert.equal(env.projection.wire.viewSchema.parse({ items: 'nope' }).items.length, 0)
})

test('end-to-end: plan, evidence, render, review, accept, recheck, export', async () => {
  const cwd = makeWorkspace('e2e')
  const env = setup({ cwd })
  env.appendEvent(user('Ship the demo app README and make tests pass', 1))

  // 1. The agent declares the acceptance checklist.
  const plan = await env.callTool('walk_plan', {
    title: 'Demo app delivery',
    goal: 'README explains hello and the test suite passes.',
    items: [
      { statement: 'README exists and mentions hello', checks: [{ kind: 'file-exists', path: 'README.md', contains: 'hello' }] },
      { statement: 'The check command exits 0', checks: [{ kind: 'command', run: `${JSON.stringify(process.execPath)} -e "process.exit(0)"` }] },
      { statement: 'A human opens the page and confirms the layout', checks: [{ kind: 'manual', instructions: 'open README in the browser' }] },
      { statement: 'Optional changelog entry', required: false, checks: [{ kind: 'file-exists', path: 'CHANGELOG.md' }] },
    ],
  }, 10)
  assert.equal(plan.error, null)
  assert.equal(plan.value.ok, true)
  assert.match(plan.value.text, /Demo app delivery/)
  assert.match(plan.value.text, /\+ w1 {2}README exists and mentions hello {2}\[1 check\]/)
  assert.deepEqual(plan.value.meta.added, ['w1', 'w2', 'w3', 'w4'])
  assert.equal(env.state.doc.items.length, 4)
  assert.equal(env.view().phase, 'collect')

  // 2. Ordinary work leaves evidence.
  env.appendEvent(call('bash', { command: 'echo hello-walkthrough' }, 1, 20, 'bash-1'))
  env.appendEvent(result('bash-1', 'hello-walkthrough\n[exit code: 0]', 1, 21))
  env.appendEvent(call('edit', { file_path: 'README.md' }, 1, 22, 'edit-1'))
  env.appendEvent(result('edit-1', 'edited', 1, 23))
  assert.deepEqual(env.state.evidence.map((entry) => entry.kind), ['terminal', 'diff'])
  assert.equal(env.state.evidence[0].command, 'echo hello-walkthrough')

  // 3. Render runs every check deterministically and writes the receipt.
  const render = await env.callTool('walk_render', { note: 'first pass' }, 30)
  assert.equal(render.error, null)
  assert.equal(render.value.ok, true)
  assert.match(render.value.text, /Walkthrough v1 rendered → \.dsh\/walkthroughs\/demo-app-delivery-[0-9a-f]{8}\/v1\/index\.html/)
  assert.match(render.value.text, /^version: 1$/m)
  assert.match(render.value.text, /counts: 2 passed · 1 failed · 1 unverified · 0 waived/)
  assert.deepEqual(render.value.meta.outcomes, { w1: 'passed', w2: 'passed', w4: 'failed' })
  // w4 is optional and failed; w3 is manual and stays unverified.
  assert.equal(env.view().counts.passed, 2)
  assert.equal(env.view().counts.failed, 1)
  assert.equal(env.view().counts.unverified, 1)
  assert.equal(env.view().latestVersion, 1)
  assert.equal(env.view().phase, 'review')
  const slug = render.value.meta.file.split('/')[2]
  const htmlFile = path.join(cwd, '.dsh', 'walkthroughs', slug, 'v1', 'index.html')
  assert.equal(existsSync(htmlFile), true)
  const html = readFileSync(htmlFile, 'utf8')
  assert.match(html, /Demo app delivery/)
  assert.match(html, /README exists and mentions hello/)
  assert.match(html, /echo hello-walkthrough/)
  assert.equal(/<script/i.test(html), false)
  const snapshot = JSON.parse(readFileSync(path.join(cwd, '.dsh', 'walkthroughs', slug, 'v1', 'walkthrough.json'), 'utf8'))
  assert.equal(snapshot.version, 1)
  assert.equal(snapshot.items.length, 4)
  assert.equal(snapshot.items[0].status, 'passed')
  assert.equal(snapshot.evidence.length, 2)

  // 4. Linking a note to the manual item does not mark it passed.
  const record = await env.callTool('walk_record', { itemId: 'w3', note: 'open the README preview', evidence: [21] }, 40)
  assert.equal(record.value.ok, true)
  assert.match(record.value.text, /note added, linked 1 evidence record/)
  assert.equal(env.state.doc.items[2].checkOutcome, null)
  const missing = await env.callTool('walk_record', { itemId: 'w99', note: 'x' }, 42)
  assert.equal(missing.value.ok, false)

  // 5. Status reflects the derived state.
  const status = await env.callTool('walk_status', { verbose: true }, 44)
  assert.match(status.value.text, /^Walkthrough: Demo app delivery — 2 passed · 1 failed · 1 unverified · 0 waived/)
  assert.match(status.value.text, /w3 unverified {2}A human opens the page/)
  assert.match(status.value.text, /Latest receipt: v1 → \.dsh\/walkthroughs\//)
  assert.match(status.value.text, /Evidence: 2 record\(s\); versions: 1\./)

  // 6. Human commands: confirm the manual item; optional failure doesn't block acceptance.
  const confirm = await env.runCommand('confirm w3 checked the preview', 50)
  assert.equal(confirm.kind, 'success')
  assert.equal(env.state.doc.items[2].manualConfirm.note, 'checked the preview')
  assert.equal(env.view().counts.passed, 3)
  const optional = env.state.doc.items[3]
  assert.equal(optional.required, false)

  const accept = await env.runCommand('accept looks good to me', 52)
  assert.equal(accept.kind, 'success')
  assert.match(accept.text, /Accepted v1 — 3 passed · 1 failed · 0 unverified · 0 waived/)
  assert.equal(env.state.doc.acceptance.version, 1)
  assert.equal(env.state.doc.acceptance.note, 'looks good to me')
  assert.equal(env.view().acceptance.current, true)
  const acceptanceFile = path.join(cwd, '.dsh', 'walkthroughs', slug, 'acceptance.json')
  assert.equal(existsSync(acceptanceFile), true)
  assert.equal(JSON.parse(readFileSync(acceptanceFile, 'utf8')).note, 'looks good to me')

  // 7. A recheck creates v2; the earlier acceptance becomes stale.
  const recheck = await env.runCommand('recheck', 54)
  assert.equal(recheck.kind, 'success')
  assert.match(recheck.text, /^version: 2$/m)
  assert.match(recheck.text, /^w1 passed/m)
  assert.equal(env.view().latestVersion, 2)
  assert.equal(env.view().acceptance.current, false)
  assert.equal(existsSync(path.join(cwd, '.dsh', 'walkthroughs', slug, 'v2', 'index.html')), true)

  // 8. Export copies the latest receipt to the workspace root.
  const exported = await env.runCommand('export', 56)
  assert.equal(exported.kind, 'success')
  assert.match(exported.text, new RegExp(`Exported v2 → walkthrough-${slug}\\.html`))
  const exportedHtml = readFileSync(path.join(cwd, `walkthrough-${slug}.html`), 'utf8')
  assert.match(exportedHtml, /dsh-walkthrough 0\.2\.0/)

  // 9. Status and help stay readable.
  const statusCommand = await env.runCommand('status', 58)
  assert.equal(statusCommand.kind, 'success')
  assert.match(statusCommand.text, /Latest: v2/)
  const help = await env.runCommand('help', 60)
  assert.match(help.text, /usage: \/walkthrough/)
})

test('command validation mirrors the fold: failed commands never mutate the document', async () => {
  const cwd = makeWorkspace('validate')
  const env = setup({ cwd })
  const before = env.state.doc
  const missing = await env.runCommand('confirm w7', 10)
  assert.equal(missing.kind, 'error')
  assert.equal(env.state.doc, before)

  const noItems = await env.runCommand('recheck', 12)
  assert.equal(noItems.kind, 'error')
  assert.equal(env.state.doc, before)

  const added = await env.runCommand('add Ship the release note', 14)
  assert.equal(added.kind, 'success')
  assert.match(added.text, /Added w1: Ship the release note/)
  assert.equal(env.state.doc.items[0].source, 'human')

  const badWaive = await env.runCommand('waive w1 no', 16)
  assert.equal(badWaive.kind, 'error')
  assert.equal(env.state.doc.items[0].waiver, null)

  const unknown = await env.runCommand('frobnicate', 18)
  assert.equal(unknown.kind, 'error')
  assert.match(unknown.text, /usage: \/walkthrough/)
})

test('disabled via config or /walkthrough off', async () => {
  const cwd = makeWorkspace('disabled')
  const offline = setup({ cwd, config: { enabled: false } })
  await assert.rejects(() => offline.tools.get('walk_status').execute({}, { agent: { session: offline.session } }), /disabled/)
  const refused = await offline.runCommand('status', 10)
  assert.equal(refused.kind, 'error')
  assert.match(refused.text, /disabled/)
  const online = await offline.runCommand('on', 12)
  assert.equal(online.kind, 'success')
  const status = await offline.runCommand('status', 14)
  assert.equal(status.kind, 'success')
  const off = await offline.runCommand('off', 16)
  assert.match(off.text, /disabled/)
})

test('render without items is an error and calls with no session fail loudly', async () => {
  const cwd = makeWorkspace('empty')
  const env = setup({ cwd })
  const render = await env.callTool('walk_render', {}, 10)
  assert.ok(render.error instanceof Error)
  assert.match(render.error.message, /no acceptance items yet/)
  const definition = env.tools.get('walk_plan')
  await assert.rejects(() => definition.execute({ items: [] }, { callId: 'x' }), /no live session/)
})

test('resolveConfig clamps and defaults', () => {
  const defaults = resolveConfig(undefined)
  assert.equal(defaults.enabled, true)
  assert.equal(defaults.outputDir, '.dsh/walkthroughs')
  assert.equal(defaults.redactSecrets, true)
  assert.equal(defaults.defaultLang, 'auto')
  assert.equal(defaults.maxScreenshotKb, 600)
  const clamped = resolveConfig({ maxScreenshotKb: 999999, defaultLang: 'fr', commandTimeoutMs: 1, outputDir: '  ' })
  assert.equal(clamped.maxScreenshotKb, 4096)
  assert.equal(clamped.defaultLang, 'auto')
  assert.equal(clamped.commandTimeoutMs, 500)
  assert.equal(clamped.outputDir, '.dsh/walkthroughs')
})

test('autoPrompt registers a concise system prompt section and respects off switches', async () => {
  const cwd = makeWorkspace('prompt')
  const env = setup({ cwd })
  assert.equal(env.promptSections.length, 1)
  const section = env.promptSections[0]
  assert.equal(section.name, 'dsh-walkthrough:usage')
  assert.match(section.text(), /walk_plan/)
  assert.match(section.text(), /walk_render/)
  await env.runCommand('off', 10)
  assert.equal(section.text(), '')
  await env.runCommand('on', 12)
  assert.match(section.text(), /walk_plan/)

  const silent = setup({ cwd, config: { autoPrompt: false } })
  assert.equal(silent.promptSections.length, 0)
  const missing = setup({ cwd, prompt: false })
  assert.equal(missing.promptSections.length, 0)
  assert.ok(missing.warnings.some((warning) => warning.includes('autoPrompt is skipped')))
  const disabled = setup({ cwd, config: { enabled: false } })
  assert.equal(disabled.promptSections.length, 1)
  assert.equal(disabled.promptSections[0].text(), '')
})

test('exact evidence matches bind automatically and verbose status lists ev ids', async () => {
  const cwd = makeWorkspace('bind')
  const env = setup({ cwd })
  env.appendEvent(user('Echo and README checks', 1))
  const plan = await env.callTool('walk_plan', {
    items: [
      { statement: 'echo check', checks: [{ kind: 'command', run: 'echo hello-walkthrough' }] },
      { statement: 'README check', checks: [{ kind: 'file-exists', path: 'README.md' }] },
    ],
  }, 10)
  assert.equal(plan.error, null)
  assert.deepEqual(env.view().items.map((item) => item.evidence), [[], []])

  env.appendEvent(call('bash', { command: 'echo hello-walkthrough' }, 1, 20, 'bash-1'))
  env.appendEvent(result('bash-1', 'hello-walkthrough\n[exit code: 0]', 1, 21))
  env.appendEvent(call('edit', { file_path: 'README.md' }, 1, 22, 'edit-1'))
  env.appendEvent(result('edit-1', 'edited', 1, 23))

  assert.deepEqual(env.view().items[0].evidence, ['ev-21'])
  assert.deepEqual(env.view().items[1].evidence, ['ev-23'])
  const quiet = await env.callTool('walk_status', {}, 30)
  assert.doesNotMatch(quiet.value.text, /Evidence ledger \(use these ev ids/)
  const verbose = await env.callTool('walk_status', { verbose: true }, 32)
  assert.match(verbose.value.text, /Evidence ledger \(use these ev ids with walk_record\):/)
  assert.match(verbose.value.text, /ev-21\s+terminal\s+\$ echo hello-walkthrough/)
  assert.match(verbose.value.text, /ev-23\s+diff\s+README\.md/)
})

test('version snapshots turn v1→v2→v3 differences into fixed and regressed items', async () => {
  const cwd = makeWorkspace('version-delta')
  const env = setup({ cwd })
  env.appendEvent(user('Ship the demo README and changelog', 1))
  const plan = await env.callTool('walk_plan', {
    items: [
      { statement: 'README exists', checks: [{ kind: 'file-exists', path: 'README.md' }] },
      { statement: 'CHANGELOG exists', checks: [{ kind: 'file-exists', path: 'CHANGELOG.md' }] },
    ],
  }, 10)
  assert.equal(plan.error, null)

  const first = await env.callTool('walk_render', {}, 20)
  assert.equal(first.error, null)
  assert.equal(env.view().comparison, null)
  assert.equal(env.view().counts.failed, 1)

  writeFileSync(path.join(cwd, 'CHANGELOG.md'), '# Changelog\n')
  const second = await env.callTool('walk_render', {}, 30)
  assert.equal(second.error, null)
  const comparison = env.view().comparison
  assert.equal(comparison.from, 1)
  assert.equal(comparison.to, 2)
  assert.equal(comparison.summary.fixed, 1)
  assert.equal(comparison.summary.regressed, 0)
  assert.deepEqual(comparison.changes.map((change) => [change.id, change.kind]), [['w2', 'fixed']])
  const parsedView = env.projection.wire.viewSchema.parse(env.view())
  assert.equal(parsedView.comparison.summary.fixed, 1)
  const parsedState = env.projection.stateSchema.parse(env.state)
  assert.equal(parsedState.versions.at(-1).statuses.w2, 'passed')
  const html = readFileSync(path.join(cwd, second.value.meta.file), 'utf8')
  assert.match(html, /Change since the previous version/)
  assert.match(html, /1<\/b> fixed/)
  const snapshot = JSON.parse(readFileSync(path.join(cwd, second.value.meta.file, '..', 'walkthrough.json'), 'utf8'))
  assert.equal(snapshot.comparison.to, 2)
  assert.equal(snapshot.comparison.summary.fixed, 1)

  rmSync(path.join(cwd, 'README.md'))
  const third = await env.callTool('walk_render', {}, 40)
  assert.equal(third.error, null)
  assert.equal(env.view().comparison.from, 2)
  assert.equal(env.view().comparison.to, 3)
  assert.equal(env.view().comparison.summary.regressed, 1)
  assert.deepEqual(env.view().comparison.changes.map((change) => [change.id, change.kind]), [['w1', 'regressed']])
})
