# Changelog

## 0.1.0 — 2026-12-26

First public release.

- **Acceptance checklist** — `walk_plan` declares items with deterministic checks (`command`, `file-exists`, `file-contains`, `http` loopback-only, `manual`); `walk_record` links notes and evidence.
- **Status from proof, not prose** — `passed` only from a passing check or a human `/walkthrough confirm`; `failed` cannot be confirmed away; `waived` requires a reason; everything else stays `unverified`.
- **Deterministic evidence ledger** — terminal runs, file edits, delivered files and screenshots are folded from committed tool results with no model involvement.
- **Versioned receipts** — `walk_render` writes `.dsh/walkthroughs/<slug>/vN/index.html` + `walkthrough.json`; self-contained, CSP-locked, no scripts, no network, light/dark, print styles, English or Chinese copy.
- **Review loop** — `/walkthrough` command (`status`, `render`, `recheck`, `export`, `add`, `remove`, `waive`, `unwaive`, `confirm`, `unconfirm`, `accept`, `on`, `off`) plus a native right-sidebar tab, header chip and overlay fallback with "Send back with notes", Accept and Recheck.
- **Acceptance records** — `/walkthrough accept` is bound to a version and written to `acceptance.json`; a later render marks it stale on the page.
- Zero build step, zero runtime dependencies, 73 tests.
