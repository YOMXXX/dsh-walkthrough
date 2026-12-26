import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { artifactPaths, exportCopy, outputRoot, slugFor, writeAcceptance, writeVersion } from '../src/store.js'

const root = mkdtempSync(path.join(os.tmpdir(), 'dsw-store-'))
test.after(() => rmSync(root, { recursive: true, force: true }))

test('slugFor is stable, filesystem-safe and bounded', () => {
  const slug = slugFor({ title: 'Fix the Cart / Totals! 修复购物车' }, 'session-11111111-2222')
  assert.match(slug, /^fix-the-cart-totals-[0-9a-f]{8}$/)
  assert.equal(slugFor({ title: 'Fix the Cart / Totals! 修复购物车' }, 'session-11111111-2222'), slug)
  assert.notEqual(slug, slugFor({ title: 'Fix the Cart / Totals! 修复购物车' }, 'session-99999999-0000'))
  assert.match(slugFor({ title: '修复' }, 'x'), /^walkthrough-[0-9a-f]{8}$/)
  assert.ok(slug.length < 60)
})

test('outputRoot refuses directories outside the workspace', () => {
  assert.equal(outputRoot(root), path.join(root, '.dsh', 'walkthroughs'))
  assert.equal(outputRoot(root, 'reports/walkthroughs'), path.join(root, 'reports', 'walkthroughs'))
  assert.throws(() => outputRoot(root, '../escape'), /escapes the workspace/)
  assert.throws(() => outputRoot(root, '/tmp/elsewhere'), /escapes the workspace/)
})

test('writeVersion writes the version, json snapshot and latest manifest', async () => {
  const written = await writeVersion({
    cwd: root,
    outputDir: '.dsh/walkthroughs',
    slug: 'demo-abcd1234',
    version: 1,
    html: '<!DOCTYPE html><title>v1</title>',
    snapshot: { schema: 'dsh-walkthrough/1', version: 1, title: 'Demo' },
  })
  assert.equal(written.htmlRel, '.dsh/walkthroughs/demo-abcd1234/v1/index.html')
  assert.equal(readFileSync(written.htmlFile, 'utf8'), '<!DOCTYPE html><title>v1</title>')
  const versionJson = JSON.parse(readFileSync(written.jsonFile, 'utf8'))
  assert.equal(versionJson.version, 1)
  const manifest = JSON.parse(readFileSync(written.manifest, 'utf8'))
  assert.equal(manifest.html, 'v1/index.html')

  const second = await writeVersion({
    cwd: root,
    outputDir: '.dsh/walkthroughs',
    slug: 'demo-abcd1234',
    version: 2,
    html: '<!DOCTYPE html><title>v2</title>',
    snapshot: { schema: 'dsh-walkthrough/1', version: 2 },
  })
  assert.equal(JSON.parse(readFileSync(second.manifest, 'utf8')).html, 'v2/index.html')
  assert.equal(existsSync(artifactPaths(root, '.dsh/walkthroughs', 'demo-abcd1234', 1).htmlFile), true)
})

test('writeAcceptance records who accepted which version', async () => {
  const record = await writeAcceptance({ cwd: root, outputDir: '.dsh/walkthroughs', slug: 'demo-abcd1234', version: 2, note: 'lgtm', counts: { passed: 2, failed: 0, unverified: 0, waived: 0, total: 2 }, acceptedAt: 1_700_000_000_000 })
  assert.equal(record.rel, '.dsh/walkthroughs/demo-abcd1234/acceptance.json')
  const stored = JSON.parse(readFileSync(record.file, 'utf8'))
  assert.equal(stored.version, 2)
  assert.equal(stored.note, 'lgtm')
  assert.equal(stored.acceptedAt, new Date(1_700_000_000_000).toISOString())
})

test('exportCopy places a single html file at the workspace root', async () => {
  const copied = await exportCopy({ cwd: root, outputDir: '.dsh/walkthroughs', slug: 'demo-abcd1234', version: 2, html: '<!DOCTYPE html><title>export</title>' })
  assert.equal(copied.rel, 'walkthrough-demo-abcd1234.html')
  assert.equal(readFileSync(copied.file, 'utf8'), '<!DOCTYPE html><title>export</title>')
})

test('writeVersion creates nested directories when missing', async () => {
  const nested = path.join(root, 'new-workspace')
  mkdirSync(nested, { recursive: true })
  writeFileSync(path.join(nested, '.keep'), '')
  const written = await writeVersion({ cwd: nested, outputDir: 'reports/wt', slug: 'x-00000000', version: 3, html: 'hi', snapshot: { version: 3 } })
  assert.equal(written.htmlRel, 'reports/wt/x-00000000/v3/index.html')
  assert.equal(existsSync(written.htmlFile), true)
})
