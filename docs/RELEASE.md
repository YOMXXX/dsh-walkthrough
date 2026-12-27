# Release checklist

## 1. Local checks

```sh
npm test                 # 84 tests green, no dependencies
npm run pack:check       # tarball whitelist: has index/client/src/locale/docs, leaks nothing
node scripts/build-demo.mjs
```

- [ ] `npm test` all green
- [ ] `npm run pack:check` prints the required files and rejects `test/`, `test-support/`, `.github/`, `scripts/`, `docs/demo/`, `docs/RELEASE.md`, `docs/pr-body.md`, `docs/awesome-entry.yml`
- [ ] `docs/demo/cart-totals.html` and `docs/preview.svg` regenerated / reviewed

## 2. Publish to npm (needs your account)

```sh
npm login            # one-time
npm whoami
npm publish          # public, no build step, no install scripts
npm view dsh-walkthrough version dist-tags.latest
```

`npm publish` cannot be undone; `npm unpublish` is restricted after 72 hours. Wrong version? Publish a patch.

## 3. Verify like a user

```sh
dsh plugin --profile web add dsh-walkthrough
```

In a clean DSH 0.3.0-rc.2+ or 0.4.0-rc.1+ profile:

1. Enable the plugin; confirm four tools appear (`walk_plan`, `walk_record`, `walk_render`, `walk_status`) and `/walkthrough` is listed.
2. Ask the agent to `walk_plan` two items (one with a `command` check, one `manual`), do the work, then `walk_render`. Confirm `v1/index.html` + `v1/walkthrough.json` exist under `.dsh/walkthroughs/` and open the page.
3. Open the Walkthrough sidebar tab from the header chip; confirm pills and counts match.
4. Write a note and click **Send back with notes**; confirm the agent receives one user message quoting the flagged items.
5. `/walkthrough confirm <manual-id>`, then `/walkthrough accept`; confirm `acceptance.json` exists.
6. `/walkthrough recheck`; confirm `v2/` appears and the acceptance banner on `v2` flips to stale. `/walkthrough export`; confirm `walkthrough-<slug>.html` at the workspace root.
7. Disable the plugin; confirm tools/commands are gone and nothing was written outside `.dsh/walkthroughs/` and the exported copy.

## 4. Get listed in the awesome list / market

The market reads `https://awesome-dsh-plugin.com/plugins.json` generated from [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin). Submission is one YAML file (`docs/awesome-entry.yml`); the READMEs there are generated.

1. The public repository must be at least one day old and declare `dsh.bundle` (it does).
2. Add `data/plugins/YOMXXX__dsh-walkthrough.yml`.
3. Open the PR with the body in `docs/pr-body.md`.
4. After merge, the site and the market pick it up within about a day.

## 5. Later versions

1. Bump `version`, add a `CHANGELOG.md` section.
2. `npm test`, `npm run pack:check`, `npm publish`, `gh release create v<version>`.
3. The market picks up the new npm version automatically.
