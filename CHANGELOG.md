# Changelog

## 0.2.0 — 2026-12-27

An experience release: the plugin now shows up on its own, makes proof reachable, and tells the second review story.

- **Auto-prompt guide** (`autoPrompt`, default `true`) — a compact system-prompt section tells the model to call `walk_plan` before verifiable work and `walk_render` before finishing. Pure Q&A is left alone; set it to `false` to stay silent.
- **Empty-state CTA** — "Ask the agent to plan this task" sends one ready-made message; no slash command to remember. The collect phase promotes "Run checks & render receipt".
- **Proof is visible** — passed items expand to show checks, results and linked evidence; the sidebar renders the evidence ledger that the view already carried. `walk_status verbose` lists `ev-N` ids so `walk_record` can reference them. Exact command/path matches now auto-link evidence to the matching check.
- **One-click receipt** — "Open receipt" opens the current page in DSH's document preview; "Export HTML" runs `/walkthrough export`; every version chip opens its own page. A compact "Delivery walkthrough ready" card appears after a turn that rendered a receipt.
- **Changes since v1** — each render stores a status snapshot; the receipt and sidebar show `fixed / regressed / added / removed / changed` against the previous version. Old snapshots are never rewritten.
- **Honest states & copy** — the header chip distinguishes empty / failed / unverified / ready-to-accept / accepted; the Chinese verdict no longer says "通过验收" before acceptance.
- **DSH 0.4.0-rc.1** — engine range now covers the `0.3.0` and `0.4.0` lines; client injection uses the `remote:commands` key required by the 0.4 service-key migration.
- 84 tests, no runtime dependencies, zero telemetry.

## 0.1.0 — 2026-12-26

First public release.

- **Acceptance checklist** — `walk_plan` declares items with deterministic checks (`command`, `file-exists`, `file-contains`, `http` loopback-only, `manual`); `walk_record` links notes and evidence.
- **Status from proof, not prose** — `passed` only from a passing check or a human `/walkthrough confirm`; `failed` cannot be confirmed away; `waived` requires a reason; everything else stays `unverified`.
- **Deterministic evidence ledger** — terminal runs, file edits, delivered files and screenshots are folded from committed tool results with no model involvement.
- **Versioned receipts** — `walk_render` writes `.dsh/walkthroughs/<slug>/vN/index.html` + `walkthrough.json`; self-contained, CSP-locked, no scripts, no network, light/dark, print styles, English or Chinese copy.
- **Review loop** — `/walkthrough` command (`status`, `render`, `recheck`, `export`, `add`, `remove`, `waive`, `unwaive`, `confirm`, `unconfirm`, `accept`, `on`, `off`) plus a native right-sidebar tab, header chip and overlay fallback with "Send back with notes", Accept and Recheck.
- **Acceptance records** — `/walkthrough accept` is bound to a version and written to `acceptance.json`; a later render marks it stale on the page.
- Zero build step, zero runtime dependencies, 73 tests.
