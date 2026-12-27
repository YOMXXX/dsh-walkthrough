# dsh-walkthrough — implementation notes

For maintainers. User-facing docs: [README.md](../README.md).

## 1. Design constraints

| Constraint | How it is met |
|------------|---------------|
| The model cannot certify itself | No tool can write `checkOutcome`, `manualConfirm` or `waiver`. Status exists only in `statusOf()`, derived from recorded facts. |
| No custom session events | Only `user/message`, `tool/call`, `tool/result`, `command/run`, `command/done` are consumed. Reloads, forks and replays fold identically; uninstalling leaves nothing behind. |
| Zero-LLM judging | Folding, evidence extraction, check execution and rendering are pure or deterministic I/O. |
| Artifact-first | Every render writes `vN/index.html` + `vN/walkthrough.json`; `walkthrough.json` at the slug root is the latest manifest; `acceptance.json` records sign-off. |
| Zero build, zero runtime deps | No `dependencies`, no build script; the browser half is one `client.js`. |
| Degrade, never throw | Fold, schema parsers, evidence extraction, renderer and client components all treat malformed input as "no change / empty state". |

## 2. Module map

| File | Responsibility |
|------|----------------|
| `index.js` | Cordis entry: `Config`/`resolveConfig`, projection registration, four tools, `/walkthrough`, `runRender`, screenshot embedding, tool/command copy. |
| `src/project.js` | `initState` / `applyEvent` fold; `createViewBuilder` (memoized by state reference). |
| `src/items.js` | Document (`title/goal/items/issued/acceptance`), check normalisation, `applyPlan` / `applyRecord` / `applyOutcomes` / `applyDocCommand` / `applyAccept`, `statusOf`, `countStatuses`, `parseCommand`, `issueItemId`. |
| `src/evidence.js` | Argument parsing, file-op extraction, `extractEvidence`, attachment normalisation, bounded dedupe. |
| `src/checks.js` | Runners for the five check kinds, `resolveInWorkspace`, `spawnCommand`, `isLoopbackUrl`, `runChecks`. |
| `src/render.js` | `renderWalkthrough(view, options) → html` with inline CSS and `COPY.en` / `COPY.zh`. |
| `src/store.js` | `slugFor`, `outputRoot`, atomic `writeVersion`, `writeAcceptance`, `exportCopy`. |
| `src/markdown.js` | `checkLabel`, `formatCounts`, `stateLine` / `parseStateLine`, `formatRecheckText` / `parseRecheckText`, `formatStatus`. |
| `src/schema.js` | Hand-written `StateSchema` / `ViewSchema` parsers that clamp unknown or hostile values. |
| `src/text.js` | Escaping, ANSI stripping, truncation, secret redaction, `exitCodeOf`, `shortHash`, `slugify`, `detectLocale`, `formatMs`. |
| `client.js` | `window.__ModuleLoader__.load`: sidebar tab, header chip, overlay fallback; pure helpers exported through `__test`. |

## 3. The fold

`applyEvent(state, event)` must return the **same state reference** for events it does not care about.

| Event | Handling |
|-------|----------|
| `user/message` (`source.kind === 'user'`) | Seed `doc.title` / `doc.goal` from the first human prompt while they are empty. |
| `tool/call` | Record into `pendingCalls` (cap 64): own tools, shell, file tools, `present`, and any object-argument call (its result may carry an image). |
| `tool/result` | Resolve and drop the pending call. Own tools on success: `walk_plan` → `applyPlan`; `walk_record` → `applyRecord`; `walk_render` → read `event.data.meta` (`{v, file, outcomes, note}`) → `applyOutcomes` + append version. Other tools → `extractEvidence` + `pushEvidence`. Failed results never become evidence. |
| `command/run` (`walkthrough`) | Parsed into `pendingCommands`. |
| `command/done` | Only on `kind === 'success'`: document verbs → `applyDocCommand`; `accept` → `applyAccept`; `recheck`/`render` → `parseRecheckText(text)` → outcomes + version record. |
| Anything else | Return `state` untouched. |

**Why commands fold on `command/done`:** the handler validates against the current projection before acting. Folding on `command/run` would let the handler see its own mutation; parsing on `run` and applying on successful `done` mirrors `tool/call` → `tool/result`.

**Why `walk_plan` folds on `tool/result`:** arguments are captured on the call, applied only after a successful result. The handler runs the same pure `applyPlan` to preview ids, and with `isConcurrencySafe: () => false` the state baseline at execute time matches the baseline at result fold time — ids agree.

**Where check results live:**
- `walk_render` puts `{v, file, counts, outcomes, note}` into `output.presentationMeta`, persisted on `tool/result.meta`; the fold reads it without touching disk or re-running checks.
- `/walkthrough recheck` has no meta channel, so `formatRecheckText` ends with a human-readable `state: w1=passed,w2=failed,…` line plus `version:` / `file:` lines. Writer and parser live together in `markdown.js`.

**Monotonic ids:** the document carries `issued`; `issueItemId(doc)` returns `max(issued, highest wN present) + 1`. Removing the last item never lets a new item reuse its id. `mode: 'replace'` clears `items` but keeps `issued`.

## 4. Status derivation

```
waived       ← item.waiver present
failed       ← else checkOutcome === 'failed'
passed       ← else checkOutcome === 'passed' or manualConfirm present
unverified   ← everything else
```

- `failed` outranks `manualConfirm`: a failed check is fixed and re-rendered, or waived with a reason.
- Several auto checks on one item must all pass; the first failure becomes `checkDetail`.
- Items whose checks are all `manual` (or absent) produce no auto outcome; they rely on human confirmation, a waiver, or stay unverified.
- `canAccept = latest version exists && no required item is failed`.

## 5. Evidence extraction

| Source | Kind | Fields |
|--------|------|--------|
| `bash` / `pwsh` success | `terminal` | `command`, `exitCode` (0 when the trailing marker is absent), `excerpt` (marker stripped, ≤ 520 chars) |
| `edit` / `write` / `apply_patch` / `str_replace_editor` / `notebook_edit` | `diff` | `path`, `op`, `paths[]` (`apply_patch` bodies parsed for Add/Update/Delete/Move) |
| `present` | `file` | `paths[]`, `op: 'deliver'` |
| Any result content block `type: 'image'` | `screenshot` | only `attachmentId / mediaType / bytes / width / height / name` |

Evidence ids are `ev-<result-sequum>`; dedupe is by id; the fold keeps the latest 160 records. Raw excerpts live in the projection state; `createViewBuilder(mask)` applies `redact()` when producing the client view, and `preparePageView` strips excerpts when `includeExcerpts` is off and embeds screenshots (≤ 8 per page, capped by `maxScreenshotKb`).

## 6. Check runners

- `resolveInWorkspace` resolves against the workspace root and rejects anything outside it (no probing).
- `spawnCommand` merges stdout/stderr, truncates at 64 KB, kills on timeout (`SIGKILL`) or abort, settles once, never rejects.
- `http` validates `isLoopbackUrl` first, uses `redirect: 'manual'`, an inner `AbortController` for its timeout, and bridges the outer signal.
- Timeouts: declared `timeoutMs` is clamped to `[500, 120000]` for commands and `[500, 60000]` for HTTP. Missing values fall back to `config.commandTimeoutMs` (default 30000) for commands and 10000 for HTTP.
- `runChecks(doc, options)` runs items and checks sequentially, returns `rows` (one per item with auto checks) and `outcomes`.

## 7. Renderer

- `<head>`: charset, viewport, CSP meta (`default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`), generator meta, inline `<style>`.
- Sections: cover → verdict card (fraction, stacked bar, legend, acceptance ribbon) → 01 checklist → 02 evidence ledger → 03 not verified & risks → 04 how to re-verify + version table → footer.
- Copy: `pickLang` picks explicit `lang` > `defaultLang` > CJK ratio ≥ 0.3 of title/goal/items.
- Security: every dynamic string through `escapeHtml`; screenshot URIs must start with `data:image/`; no scripts, no external resources. Colours are CSS variables with `prefers-color-scheme: dark` and `@media print` overrides. No entrance animations (print/screenshot safe).

## 8. Storage

- `<slug> = slugify(title || 'walkthrough') + '-' + first 8 hex of FNV-1a(sessionId)`.
- `writeVersion` writes `vN/index.html`, `vN/walkthrough.json`, then the root manifest atomically (temp + rename).
- `writeAcceptance` writes `acceptance.json` with version, ISO timestamp, note and counts.
- `exportCopy` writes `<workspace>/walkthrough-<slug>.html`.

## 9. Client wiring

- Module shape: `window.__ModuleLoader__.load({ id, factory(require) })`, React from the host, returns `{ inject, apply, __test }`.
- `inject: ['slots', 'locale', 'sessions', 'remote', 'remote.commands']`.
- Registers: locale dictionary + style tag; native sidebar tab type (`sidebarRightTabs.register`) with `sidebar.right.pane.tab` / `.title` keyed slots; header chip in `conversation.session.header.utilities`; overlay fallback in `shell.overlay`.
- Data via `props.useProjection('walkthrough', v => v)`; `props.sessionId` comes from the session-scoped slot.
- Actions: `ctx.sessions.binding(sessionId).session.prompt([{ type: 'text', text }], 'queue')`; commands via `ctx.remote.commands.execute(sessionId, line, [])`. Result shapes are parsed tolerantly.
- Every component sits behind a `Guarded` error boundary.

## 10. Failure modes

| Situation | Behaviour |
|-----------|-----------|
| `sessionProjections` absent | warn; tools and command fail with a clear message. |
| Projection registration rejects | warn; calls report the handler is unavailable. |
| No live session in a tool call | `walkthrough: no live session for this call` (ordinary tool error). |
| Command timeout / abort | `failed` with `timed out after …` / `cancelled`. |
| Attachment unreadable / too big | placeholder card with dimensions. |
| `outputDir` escapes workspace | `walkthrough: outputDir "…" escapes the workspace`. |
| Client slot missing or component throws | empty copy or `null`; the rest of the UI keeps working. |

## 11. Compatibility & test map

- `engines.dsh: ^0.3.0-rc.2 || ^0.4.0-rc.1`; built against DSH `0.3.0` / `0.4.0` APIs (`defineTool` with `output.render` / `presentationMeta` / `isConcurrencySafe`, projection `register`, `commands.register`, optional `attachments.readImage`, client `slots` / `locale` / `sessions` / `remote:commands` / `sidebarRightTabs`). Tested on `0.3.0-rc.5` and `0.4.0-rc.1`.
- No `appendPluginRecord` and no custom events.
- Tests: `items`, `evidence`, `checks`, `markdown`, `project`, `render`, `store`, `plugin` (fake-host end-to-end), `client`, `compare` — 84 cases via `node --test --import ./test-support/register.mjs`.

## 12. Known trade-offs

- `walk_render` outcomes travel through `tool/result.meta`; if a future host stops persisting meta, switch to the recheck text-line channel.
- Version counts are re-derived from the folded document rather than trusted from meta.
- `enabled: false` leaves tools registered (calls return a clear disabled error) instead of hot-unregistering.

## 13. v0.2.0 additions

- **autoPrompt** (default `true`) registers the optional `systemPrompt` section `dsh-walkthrough:usage`; its text function returns an empty string when the runtime is disabled. A missing `systemPrompt` service warns and is skipped.
- **Version snapshots**: every render/recheck stores `state.versions[i].statuses` (`snapshotStatuses`); projection `stateVersion` is 2. The pure `compareVersions(prev, current)` in `src/compare.js` computes `fixed / regressed / added / removed / changed`; the wire view and optional `walkthrough.json.comparison` carry it. Missing snapshots yield `null`; historical snapshots are never rewritten by later confirmations.
- **Evidence binding**: `bindEvidenceByExactMatch` links a terminal record only when its command text equals a command check's `run`, and a file/diff record only when its path equals a file check's `path`. `walk_status(verbose)` lists the latest 20 `ev-N` records so `walk_record` can reference them.
- **Client**: empty-state nudge CTA; expandable passed items with checks/evidence; evidence ledger from the existing view data; Open receipt via `sidebarRight.openResource(receiptAddress(...))`; Export via `/walkthrough export`; clickable version chips; a `conversation.chat.turnTail` "walkthrough ready" card using the slot's `openFile`; five chip states; the sidebar `comparison` block.
- **Copy**: the Chinese verdict is now neutral (`项已通过`); acceptance stays on the acceptance ribbon/chip only. Added `test/compare.test.mjs` and new plugin/client/version-delta coverage — 84 tests.
