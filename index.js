/**
 * dsh-walkthrough — turn a coding task into an acceptance walkthrough for
 * DeepSeek Harness.
 *
 * The Host half owns a `walkthrough` projection (document, evidence, versions),
 * four model tools (`walk_plan`, `walk_record`, `walk_render`, `walk_status`),
 * the `/walkthrough` human command, deterministic check runners, and the
 * self-contained HTML receipts written under `.dsh/walkthroughs/`.
 *
 * Model tools can propose acceptance items, link evidence and ask for a
 * render; they can never mark an item passed. Passing comes from a recorded
 * check or a human confirmation only.
 *
 * @module dsh-walkthrough
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import Schema from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isAutoCheck, runChecks } from './src/checks.js'
import {
  applyOutcomes,
  applyPlan,
  applyRecord,
  countStatuses,
  isDocVerb,
  issueItemId,
  MAX_ITEMS,
  parseCommand,
  snapshotStatuses,
  statusOf,
} from './src/items.js'
import { compareVersions } from './src/compare.js'
import { acceptanceLine, checkLabel, formatCounts, formatRecheckText, formatStatus } from './src/markdown.js'
import { applyEvent, createViewBuilder, initState, PROJECTION_KEY } from './src/project.js'
import { renderWalkthrough } from './src/render.js'
import { StateSchema, ViewSchema } from './src/schema.js'
import { exportCopy, outputRoot, slugFor, writeAcceptance, writeVersion } from './src/store.js'
import { detectLocale, redact } from './src/text.js'

/** Cordis plugin identity; also the bundle row id. */
export const name = 'dsh-walkthrough'

/** The tool registry and the projection registry are both required. */
export const inject = ['tools', 'sessionProjections']

const PKG_VERSION = '0.2.0'

/** The compact usage guidance registered as a system prompt section. */
export const WALKTHROUGH_PROMPT = [
  'Walkthrough (dsh-walkthrough) is available in this session. When a task will produce or change',
  'something the user may verify, call walk_plan before editing. Write 2–5 concrete acceptance items,',
  'with a deterministic check where possible; this is an acceptance checklist, not an implementation',
  'plan. Call walk_render before saying the work is done, and again after every fix. Never mark an item',
  'passed yourself — only recorded checks or the user\'s /walkthrough confirm can. Skip this for pure',
  'questions, discussion, or trivial edits.',
].join(' ')

export const Config = Schema.object({
  enabled: Schema.boolean().default(true)
    .description('Master switch. false disables the tools, the command and the renderer.'),
  autoPrompt: Schema.boolean().default(true)
    .description('Add a short operating guide to the system prompt so ordinary tasks use walk_plan before editing. Set false to stay silent.'),
  outputDir: Schema.string().default('.dsh/walkthroughs')
    .description('Versioned receipts are written under this workspace-relative directory.'),
  includeExcerpts: Schema.boolean().default(true)
    .description('Include bounded command-output excerpts in the evidence ledger of the page.'),
  includeScreenshots: Schema.boolean().default(true)
    .description('Embed screenshots found in tool results when the attachment store can serve them.'),
  maxScreenshotKb: Schema.natural().min(16).max(4096).default(600)
    .description('Skip screenshot attachments larger than this many kilobytes.'),
  redactSecrets: Schema.boolean().default(true)
    .description('Mask common secret shapes in the client view and the rendered page.'),
  defaultLang: Schema.string().default('auto')
    .description("Page copy language: 'auto' follows the walkthrough text (CJK ratio), 'en' or 'zh'."),
  commandTimeoutMs: Schema.natural().min(500).max(120000).default(30000)
    .description('Timeout for auto checks that do not declare their own.'),
})

export function resolveConfig(config) {
  const raw = config ?? {}
  return {
    enabled: raw.enabled !== false,
    autoPrompt: raw.autoPrompt !== false,
    outputDir: typeof raw.outputDir === 'string' && raw.outputDir.trim() !== '' ? raw.outputDir.trim() : '.dsh/walkthroughs',
    includeExcerpts: raw.includeExcerpts !== false,
    includeScreenshots: raw.includeScreenshots !== false,
    maxScreenshotKb: Math.max(16, Math.min(4096, Math.trunc(Number(raw.maxScreenshotKb) || 600))),
    redactSecrets: raw.redactSecrets !== false,
    defaultLang: raw.defaultLang === 'en' || raw.defaultLang === 'zh' ? raw.defaultLang : 'auto',
    commandTimeoutMs: Math.max(500, Math.min(120000, Math.trunc(Number(raw.commandTimeoutMs) || 30000))),
  }
}

function sessionOf(ctx, execOrInvocation) {
  const agent = execOrInvocation?.agent ?? null
  if (agent?.session !== undefined && agent?.session !== null) return agent.session
  const id = agent?.id
  if (typeof id === 'string') {
    const live = ctx.get('agents')?.get?.(id)
    if (live?.session !== undefined && live?.session !== null) return live.session
  }
  return null
}

function cwdOf(ctx, session, state) {
  try {
    const moved = ctx.get('workingDirectory')?.get?.(session)
    if (typeof moved === 'string' && moved !== '') return moved
  } catch { /* the service is optional */ }
  if (typeof state?.cwd === 'string' && state.cwd !== '') return state.cwd
  const recorded = session?.header?.cwd
  return typeof recorded === 'string' && recorded !== '' ? recorded : process.cwd()
}

function sessionIdOf(session) {
  return typeof session?.id === 'string' ? session.id : typeof session?.header?.id === 'string' ? session.header.id : ''
}

function pickLang(requested, config, view) {
  if (requested === 'en' || requested === 'zh') return requested
  if (config.defaultLang === 'en' || config.defaultLang === 'zh') return config.defaultLang
  const sample = [view?.title ?? '', view?.goal ?? '', ...(view?.items ?? []).map((item) => item.statement)].join(' ')
  return detectLocale(sample, 'en')
}

/** Prepare the view shown in a page: drop excerpts if configured, embed screenshot data URIs. */
async function preparePageView(ctx, view, config, signal) {
  const evidence = []
  const attachments = config.includeScreenshots ? ctx.get('attachments') : undefined
  const maxBytes = config.maxScreenshotKb * 1024
  let embedded = 0
  for (const entry of view.evidence ?? []) {
    const copy = { ...entry }
    if (!config.includeExcerpts && typeof copy.excerpt === 'string') delete copy.excerpt
    if (entry.kind === 'screenshot' && entry.attachment !== undefined && embedded < 8 && typeof attachments?.readImage === 'function') {
      const ref = {
        attachmentId: entry.attachment.attachmentId,
        mediaType: entry.attachment.mediaType,
        bytes: entry.attachment.bytes,
        width: entry.attachment.width,
        height: entry.attachment.height,
      }
      if (typeof entry.attachment.name === 'string') ref.name = entry.attachment.name
      if ((entry.attachment.bytes ?? 0) <= maxBytes) {
        try {
          const stored = await attachments.readImage(ref, signal)
          const bytes = stored?.data
          if (bytes !== undefined && bytes !== null && bytes.byteLength <= maxBytes) {
            copy.dataUri = `data:${entry.attachment.mediaType};base64,${Buffer.from(bytes).toString('base64')}`
            embedded += 1
          }
        } catch { /* a missing attachment degrades to a placeholder card */ }
      }
    }
    evidence.push(copy)
  }
  return { ...view, evidence }
}

function buildSnapshot({ state, view, version, now, sessionId, slug, file, lang }) {
  const items = (view.items ?? []).map((item) => ({
    id: item.id,
    statement: item.statement,
    detail: item.detail,
    required: item.required,
    source: item.source,
    status: item.status,
    checks: item.checks,
    checkDetail: item.checkDetail,
    checkAt: item.checkAt,
    notes: item.notes,
    waiver: item.waiver,
    manualConfirm: item.manualConfirm,
    evidence: item.evidence,
  }))
  return {
    schema: 'dsh-walkthrough/1',
    generator: `dsh-walkthrough ${PKG_VERSION}`,
    slug,
    version,
    lang,
    generatedAt: new Date(now).toISOString(),
    sessionId,
    title: state.doc.title,
    goal: state.doc.goal,
    counts: view.counts,
    acceptance: state.doc.acceptance,
    comparison: view.comparison ?? null,
    items,
    evidence: (view.evidence ?? []).map(({ dataUri, ...rest }) => rest),
    versions: [...state.versions, { v: version, at: now, counts: view.counts, file }],
    files: { html: file },
  }
}

/**
 * Mount the walkthrough.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {ReturnType<typeof resolveConfig>} config
 */
export function apply(ctx, config) {
  const resolved = resolveConfig(config)
  const runtime = { enabled: null }
  const enabled = () => runtime.enabled ?? resolved.enabled
  const mask = resolved.redactSecrets ? (text) => redact(text, true) : (text) => text
  const viewBuilder = createViewBuilder(mask)

  if (resolved.autoPrompt) {
    const prompts = ctx.get('systemPrompt')
    if (typeof prompts?.section === 'function') {
      try {
        prompts.section({
          name: 'dsh-walkthrough:usage',
          order: 3150,
          text: () => (enabled() ? WALKTHROUGH_PROMPT : ''),
          retirement: 'The dsh-walkthrough usage guidance no longer applies.',
        })
      } catch (error) {
        ctx.logger?.warn?.(`walkthrough: could not register the prompt guide (${String(error)})`)
      }
    } else {
      ctx.logger?.warn?.('walkthrough: systemPrompt is unavailable; autoPrompt is skipped')
    }
  }

  const projections = ctx.get('sessionProjections')
  let handlePromise = Promise.resolve(null)
  if (projections === undefined) {
    ctx.logger?.warn?.('walkthrough: sessionProjections is missing; the walkthrough projection is unavailable')
  } else {
    handlePromise = Promise.resolve(projections.register({
      key: PROJECTION_KEY,
      stateSchema: StateSchema,
      stateVersion: 2,
      init: (header, inheritedEventCount) => initState(header, inheritedEventCount),
      apply: (state, event) => applyEvent(state, event),
      wire: { viewSchema: ViewSchema, view: viewBuilder, summary: false },
    })).catch((error) => {
      ctx.logger?.warn?.(`walkthrough: projection registration failed (${String(error)})`)
      return null
    })
  }

  const readState = async (session) => {
    const handle = await handlePromise
    if (handle === null) throw new Error('walkthrough: the session projection service is unavailable in this profile')
    if (session === null || session === undefined) throw new Error('walkthrough: no live session for this call')
    return handle.stateOf(session)
  }

  const requireEnabled = () => {
    if (!enabled()) throw new Error('walkthrough is disabled (config enabled=false)')
  }

  /**
   * Run checks, derive statuses, render and write one new version.
   * Returns the fresh view, the written paths and the text a command prints.
   */
  const runRender = async (ctx, session, state, options) => {
    const cwd = options.cwd
    const now = typeof options.now === 'number' ? options.now : Date.now()
    const baseView = viewBuilder(state)
    const lang = pickLang(options.lang, resolved, baseView)
    const { rows, outcomes } = await runChecks(state.doc, { cwd, signal: options.signal, onItem: options.onItem, commandTimeoutMs: resolved.commandTimeoutMs })
    const nextDoc = applyOutcomes(state.doc, outcomes, now)
    const version = state.versions.length + 1
    const slug = slugFor(state.doc, sessionIdOf(session))
    const nextState = { ...state, doc: nextDoc }
    const view = viewBuilder(nextState)
    const pageView = await preparePageView(ctx, view, resolved, options.signal)
    const previousVersion = state.versions.length > 0 ? state.versions[state.versions.length - 1] : null
    const comparison = previousVersion === null
      ? null
      : compareVersions(previousVersion, { v: version, statuses: snapshotStatuses(nextDoc.items) })
    const receiptView = { ...pageView, comparison }
    const rel = path.posix.join(resolved.outputDir.split(path.sep).join('/'), slug, `v${version}`, 'index.html')
    const versionsForPage = [...state.versions, { v: version, at: now, counts: view.counts, file: rel }]
    const html = renderWalkthrough({ ...receiptView, versions: versionsForPage }, {
      version,
      generatedAt: now,
      lang,
      projectName: path.basename(path.resolve(cwd)),
      sessionId: sessionIdOf(session),
      pkgVersion: PKG_VERSION,
    })
    const snapshot = buildSnapshot({ state: nextState, view: receiptView, version, now, sessionId: sessionIdOf(session), slug, file: rel, lang })
    const written = await writeVersion({ cwd, outputDir: resolved.outputDir, slug, version, html, snapshot })
    const rowByItem = new Map(rows.map((row) => [row.id, row]))
    const summaryRows = view.items.map((item) => {
      const row = rowByItem.get(item.id)
      const outcome = outcomes[item.id]
      return {
        id: item.id,
        label: row?.label ?? checkLabel(item.checks[0] ?? { kind: 'manual' }),
        status: item.status,
        outcome: outcome === 'passed' || outcome === 'failed' ? outcome : 'unverified',
        detail: row?.detail ?? item.checkDetail ?? (item.status === 'waived' ? item.waiver?.reason ?? '' : ''),
        ms: row?.ms,
      }
    })
    const recheckText = formatRecheckText({ version, file: written.htmlRel, counts: view.counts, rows: summaryRows })
    return { version, slug, written, view: receiptView, lang, counts: view.counts, outcomes, recheckText }
  }

  const tool = (definition) => ctx.tools.register(defineTool(definition))

  /* ----------------------------- walk_plan ----------------------------- */
  tool({
    name: 'walk_plan',
    description: 'Declare the acceptance checklist for this task. Each item is one promise the user can later verify. Provide a check (command, file-exists, file-contains, http, manual) wherever a deterministic proof exists. This tool records items only: it cannot mark anything passed — status comes from checks that actually run and from human confirmation.',
    parameters: {
      title: { type: 'string', description: 'Short title of this walkthrough (shown on the receipt).' },
      goal: { type: 'string', description: 'One or two sentences: what the user asked for and what "done" means.' },
      mode: { type: 'string', enum: ['merge', 'replace'], description: "'merge' (default) adds items; 'replace' starts from an empty list first." },
      items: {
        type: 'array',
        required: true,
        description: 'Acceptance items. Cap at 40 items total.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'string', description: 'Existing item id to update in place (e.g. "w2"). Omit to add a new item.' },
            statement: { type: 'string', required: true, description: 'One sentence a non-author can verify: what must be true.' },
            detail: { type: 'string', description: 'Optional scope note or edge cases.' },
            required: { type: 'boolean', description: 'Default true. Optional items still show on the receipt but do not block acceptance.' },
            checks: {
              type: 'array',
              description: 'What counts as proof. Up to 6 per item.',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  kind: { type: 'string', enum: ['command', 'file-exists', 'file-contains', 'http', 'manual'], required: true },
                  run: { type: 'string', description: 'command only: shell command to run in the workspace.' },
                  expectExit: { type: 'number', description: 'command only: expected exit code (default 0).' },
                  timeoutMs: { type: 'number', description: 'command/http only: timeout in ms (default 30000).' },
                  path: { type: 'string', description: 'file-exists / file-contains: workspace-relative file path.' },
                  contains: { type: 'string', description: 'file-exists: optional literal substring the file must contain.' },
                  pattern: { type: 'string', description: 'file-contains: JavaScript regular expression.' },
                  url: { type: 'string', description: 'http only: loopback URL that must answer with expectStatus.' },
                  expectStatus: { type: 'number', description: 'http only: expected status code (default 200).' },
                  instructions: { type: 'string', description: 'manual only: what the human should look at.' },
                },
              },
            },
          },
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (args, value) => [{ type: 'text', text: value.text }],
      presentationMeta: (args, value) => value.meta ?? {},
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      requireEnabled()
      const session = sessionOf(ctx, exec)
      const state = await readState(session)
      const before = state.doc.items.length
      const beforeIds = new Map(state.doc.items.map((item) => [item.id, item]))
      const preview = applyPlan(state.doc, args, { at: null })
      const added = preview.doc.items.slice(before).map((item) => ({ id: item.id, statement: item.statement, checks: item.checks.length }))
      const updated = []
      for (const entry of preview.updated) {
        const previous = beforeIds.get(entry.id)
        if (previous === undefined) continue
        const next = preview.doc.items.find((item) => item.id === entry.id)
        if (next === undefined) continue
        const changed = previous.statement !== next.statement
          || previous.detail !== next.detail
          || previous.required !== next.required
          || JSON.stringify(previous.checks) !== JSON.stringify(next.checks)
        if (changed) updated.push({ id: entry.id, statement: entry.statement })
      }
      const counts = countStatuses(preview.doc.items)
      const lines = []
      const title = preview.doc.title !== '' ? ` for “${preview.doc.title}”` : ''
      lines.push(`Acceptance checklist${title}: ${preview.doc.items.length} item${preview.doc.items.length === 1 ? '' : 's'} (${formatCounts(counts)}).`)
      for (const entry of added) lines.push(`+ ${entry.id}  ${entry.statement}${entry.checks > 0 ? `  [${entry.checks} check${entry.checks === 1 ? '' : 's'}]` : '  [no check yet]'}`)
      for (const entry of updated) lines.push(`~ ${entry.id}  ${entry.statement}`)
      if (added.length === 0 && updated.length === 0) lines.push('No item was added or changed (empty request or over the 40-item cap).')
      const withoutCheck = preview.doc.items.filter((item) => item.checks.length === 0).map((item) => item.id)
      if (withoutCheck.length > 0) lines.push(`Items without a check stay unverified until they get one or a human confirms them: ${withoutCheck.join(', ')}.`)
      lines.push('Next: do the work, then call walk_render to run every check and write the receipt.')
      return { ok: true, text: lines.join('\n'), meta: { added: added.map((entry) => entry.id), updated: updated.map((entry) => entry.id), items: preview.doc.items.length } }
    },
  })

  /* ---------------------------- walk_record ---------------------------- */
  tool({
    name: 'walk_record',
    description: 'Attach a note or link already-recorded evidence to one acceptance item. Use this to explain context a reader of the receipt would want next to an item. It does not change any status: only a passing check or a human confirmation does.',
    parameters: {
      itemId: { type: 'string', required: true, description: 'Acceptance item id such as "w1".' },
      note: { type: 'string', description: 'A short note shown under the item on the receipt (≤300 chars).' },
      evidence: { type: 'array', items: { type: 'number' }, description: 'Evidence sequence numbers (the number in ev-<seq>) to link to this item.' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (args, value) => [{ type: 'text', text: value.text }],
      presentationMeta: (args, value) => value.meta ?? {},
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      requireEnabled()
      const session = sessionOf(ctx, exec)
      const state = await readState(session)
      const result = applyRecord(state.doc, args, { at: null })
      if (!result.applied) return { ok: false, text: `walk_record: nothing changed for ${result.itemId || 'that item'} (unknown item id, or no note/evidence supplied).`, meta: { applied: false } }
      const ordered = [...result.doc.items]
      const current = ordered.find((item) => item.id === result.itemId)
      const evidenceCount = current === undefined ? 0 : current.evidenceSeqs.length
      const parts = []
      if (typeof args.note === 'string' && args.note.trim() !== '') parts.push('note added')
      if (Array.isArray(args.evidence) && args.evidence.length > 0) parts.push(`linked ${evidenceCount} evidence record${evidenceCount === 1 ? '' : 's'}`)
      return { ok: true, text: `Recorded on ${result.itemId}: ${parts.join(', ') || 'no change'}.`, meta: { applied: true, itemId: result.itemId } }
    },
  })

  /* ---------------------------- walk_render ---------------------------- */
  tool({
    name: 'walk_render',
    description: 'Run every auto check on the acceptance checklist, derive each item’s status from the recorded results, and write a self-contained walkthrough receipt under .dsh/walkthroughs/. Returns counts, per-item outcomes and the receipt path. Call this when you believe the task is done, and again after fixes.',
    parameters: {
      note: { type: 'string', description: 'Optional one-line context for this version (shown in version history).' },
      lang: { type: 'string', enum: ['en', 'zh'], description: 'Page copy language; omit to follow the walkthrough text.' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (args, value) => [{ type: 'text', text: value.text }],
      presentationMeta: (args, value) => value.meta ?? {},
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      requireEnabled()
      const session = sessionOf(ctx, exec)
      const state = await readState(session)
      if (state.doc.items.length === 0) throw new Error('walk_render: no acceptance items yet — call walk_plan first, or add items with /walkthrough add.')
      const cwd = cwdOf(ctx, session, state)
      const outcome = await runRender(ctx, session, state, { cwd, signal: exec.signal, lang: args.lang })
      const failed = outcome.view.items.filter((item) => item.status === 'failed').map((item) => item.id)
      const unverified = outcome.view.items.filter((item) => item.status === 'unverified').map((item) => item.id)
      const tailLines = []
      if (failed.length > 0) tailLines.push(`Failed: ${failed.join(', ')}. Fix them, or record a waiver with /walkthrough waive <id> <reason>.`)
      if (unverified.length > 0) tailLines.push(`Still unverified: ${unverified.join(', ')}. Add a check, or ask the human to review and /walkthrough confirm <id>.`)
      tailLines.push('The receipt is ready for a human to review in the Walkthrough sidebar tab.')
      const head = `Walkthrough v${outcome.version} rendered → ${outcome.written.htmlRel}`
      return {
        ok: true,
        text: `${head}\n${outcome.recheckText}\n${tailLines.join('\n')}`,
        meta: {
          v: outcome.version,
          file: outcome.written.htmlRel,
          counts: outcome.counts,
          outcomes: outcome.outcomes,
          ...(typeof args.note === 'string' && args.note !== '' ? { note: args.note } : {}),
        },
      }
    },
  })

  /* ---------------------------- walk_status ---------------------------- */
  tool({
    name: 'walk_status',
    description: 'Read the current walkthrough state without changing anything: items, derived statuses, evidence count, versions and what is still missing.',
    parameters: {
      verbose: { type: 'boolean', description: 'Include every check label and last result line.' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (args, value) => [{ type: 'text', text: value.text }],
      presentationMeta: () => ({}),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      requireEnabled()
      const session = sessionOf(ctx, exec)
      const state = await readState(session)
      const view = viewBuilder(state)
      const lines = [`Walkthrough: ${view.title || 'untitled'} — ${formatCounts(view.counts)}`]
      for (const item of view.items) {
        const links = item.evidence.length > 0 ? `  [${item.evidence.join(', ')}]` : ''
        lines.push(`${item.id} ${item.status}  ${item.statement}${links}`)
        if (args.verbose === true) {
          for (const check of item.checks) lines.push(`   - ${checkLabel(check)}`)
          if (item.checkDetail !== null) lines.push(`   · ${item.checkDetail}`)
        }
      }
      lines.push(view.latestVersion > 0 ? `Latest receipt: v${view.latestVersion} → ${view.latestFile}` : 'No receipt rendered yet — call walk_render.')
      if (view.acceptance !== null) lines.push(`Acceptance: v${view.acceptance.version} by human${view.acceptance.note ? ` — ${view.acceptance.note}` : ''}${view.acceptance.current ? '' : ' (stale: a newer version exists)'}`)
      lines.push(`Evidence: ${view.evidence.length} record(s); versions: ${view.versions.length}.`)
      if (args.verbose === true && view.evidence.length > 0) {
        lines.push('Evidence ledger (use these ev ids with walk_record):')
        for (const entry of view.evidence.slice(-20)) {
          const label = entry.kind === 'terminal'
            ? `$ ${entry.command ?? entry.summary} · exit ${entry.exitCode ?? 0}`
            : entry.kind === 'screenshot'
              ? entry.summary
              : entry.path ?? entry.summary
          lines.push(`  ${entry.id}  ${entry.kind}  ${label}`)
        }
      }
      return { ok: true, text: lines.join('\n') }
    },
  })

  /* ----------------------- /walkthrough command ----------------------- */
  ctx.inject(['commands'], (scope) => {
    scope.effect(() => scope.commands.register({
      name: 'walkthrough',
      description: 'Acceptance walkthrough: status, render, recheck, export, add, waive, confirm, accept.',
      input: { hint: '[status|render|recheck|export|add <text>|remove <id>|waive <id> <reason>|unwaive <id>|confirm <id> [note]|unconfirm <id>|accept [note]|on|off]' },
      handler: (invocation) => runCommand(ctx, invocation, { resolved, runtime, enabled, viewBuilder, readState, cwdOf, runRender }),
    }), 'dsh-walkthrough: /walkthrough')
  })
}

const USAGE = 'usage: /walkthrough [status|render|recheck|export|add <statement>|remove <id>|waive <id> <reason>|unwaive <id>|confirm <id> [note]|unconfirm <id>|accept [note]|on|off]'

async function runCommand(ctx, invocation, deps) {
  const { resolved, runtime, enabled, readState, cwdOf, runRender } = deps
  const parsed = parseCommand(typeof invocation.rawInput === 'string' ? invocation.rawInput : '')
  const verb = parsed.verb
  if (verb === 'on' || verb === 'off') {
    runtime.enabled = verb === 'on'
    return { kind: 'success', text: `walkthrough: ${enabled() ? 'enabled' : 'disabled'} for this process.` }
  }
  if (verb === 'help') return { kind: 'success', text: USAGE }
  if (!enabled()) return { kind: 'error', text: 'walkthrough is disabled; run /walkthrough on first.' }

  const session = sessionOf(ctx, invocation)
  let state
  try {
    state = await readState(session)
  } catch (error) {
    return { kind: 'error', text: String(error?.message ?? error) }
  }
  const doc = state.doc
  const fullText = `${parsed.arg} ${parsed.rest}`.trim()

  if (verb === '' || verb === 'status') {
    const note = state.versions.length === 0
      ? 'Next: /walkthrough render'
      : 'Next: /walkthrough recheck | /walkthrough accept [note] | /walkthrough export'
    return { kind: 'success', text: formatStatus(doc, state.evidence, state.versions, { note }) }
  }
  if (verb === 'add') {
    if (fullText === '') return { kind: 'error', text: 'usage: /walkthrough add <statement>' }
    if (doc.items.length >= MAX_ITEMS) return { kind: 'error', text: `walkthrough: the ${MAX_ITEMS}-item cap is reached.` }
    const id = issueItemId(doc).id
    return { kind: 'success', text: `Added ${id}: ${fullText.slice(0, 240)}\nIt stays unverified until a check passes or you run /walkthrough confirm ${id}. Run /walkthrough render to refresh the receipt.` }
  }
  if (isDocVerb(verb)) {
    const item = doc.items.find((entry) => entry.id === parsed.arg)
    if (item === undefined) return { kind: 'error', text: `walkthrough: no item "${parsed.arg}". Run /walkthrough status to see ids.` }
    if (verb === 'waive' && parsed.rest.trim().length < 3) return { kind: 'error', text: 'usage: /walkthrough waive <id> <reason> (a reason of at least 3 characters is required)' }
    const message = verb === 'remove' ? `Removed ${item.id}.`
      : verb === 'waive' ? `Waived ${item.id}: ${parsed.rest.trim()}.`
        : verb === 'confirm' ? `Confirmed ${item.id} by a human reviewer.`
          : verb === 'unconfirm' ? `Removed human confirmation from ${item.id}.`
            : `Removed waiver from ${item.id}.`
    return { kind: 'success', text: `${message} Run /walkthrough render to refresh the receipt.` }
  }
  if (verb === 'recheck' || verb === 'render') {
    if (doc.items.length === 0) return { kind: 'error', text: 'walkthrough: no acceptance items yet. Ask the agent to call walk_plan, or run /walkthrough add <statement>.' }
    try {
      const cwd = cwdOf(ctx, session, state)
      const outcome = await runRender(ctx, session, state, { cwd })
      const failed = outcome.view.items.filter((item) => item.status === 'failed').length
      const tail = failed > 0
        ? `\n${failed} required item(s) failed. Fix them or /walkthrough waive <id> <reason>.`
        : '\nReceipt refreshed. Review it in the Walkthrough sidebar tab, then /walkthrough accept [note].'
      return { kind: 'success', text: `${outcome.recheckText}${tail}` }
    } catch (error) {
      return { kind: 'error', text: `walkthrough: render failed — ${String(error?.message ?? error)}` }
    }
  }
  if (verb === 'export') {
    const latest = state.versions[state.versions.length - 1]
    if (latest === undefined) return { kind: 'error', text: 'walkthrough: nothing to export yet. Run /walkthrough render first.' }
    try {
      const cwd = cwdOf(ctx, session, state)
      const slug = slugFor(doc, sessionIdOf(session))
      const htmlFile = path.join(outputRoot(cwd, resolved.outputDir), slug, `v${latest.v}`, 'index.html')
      const html = await readFile(htmlFile, 'utf8')
      const written = await exportCopy({ cwd, outputDir: resolved.outputDir, slug, version: latest.v, html })
      return { kind: 'success', text: `Exported v${latest.v} → ${written.rel} (single self-contained HTML file; safe to send as-is).` }
    } catch (error) {
      return { kind: 'error', text: `walkthrough: export failed — ${String(error?.message ?? error)}` }
    }
  }
  if (verb === 'accept') {
    const latest = state.versions[state.versions.length - 1]
    if (latest === undefined) return { kind: 'error', text: 'walkthrough: nothing rendered yet. Run /walkthrough recheck first.' }
    const failed = doc.items.filter((item) => item.required && statusOf(item) === 'failed')
    if (failed.length > 0) return { kind: 'error', text: `walkthrough: cannot accept while required items fail: ${failed.map((item) => item.id).join(', ')}. Fix them or waive with a reason.` }
    const counts = countStatuses(doc.items)
    const note = fullText.slice(0, 200)
    try {
      const cwd = cwdOf(ctx, session, state)
      const slug = slugFor(doc, sessionIdOf(session))
      const record = await writeAcceptance({ cwd, outputDir: resolved.outputDir, slug, version: latest.v, note, counts, acceptedAt: Date.now() })
      const warning = counts.unverified > 0 ? ` Note: ${counts.unverified} item(s) remain unverified and were accepted with that gap on the record.` : ''
      return { kind: 'success', text: `Accepted v${latest.v} — ${formatCounts(counts)}. ${acceptanceLine(doc, state.versions)}. Record written to ${record.rel}.${warning}` }
    } catch (error) {
      return { kind: 'error', text: `walkthrough: accept failed — ${String(error?.message ?? error)}` }
    }
  }
  return { kind: 'error', text: USAGE }
}
