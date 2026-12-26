import test from 'node:test'
import assert from 'node:assert/strict'
import { renderTextSummary, renderWalkthrough } from '../src/render.js'

function sampleView(overrides = {}) {
  return {
    v: 1,
    title: 'Fix cart totals',
    goal: 'The cart must add tax correctly and stay documented.',
    counts: { passed: 1, failed: 1, unverified: 1, waived: 1, total: 4 },
    items: [
      {
        id: 'w1',
        statement: 'Unit tests pass',
        detail: 'Run the checkout suite',
        required: true,
        source: 'model',
        status: 'passed',
        checks: [{ kind: 'command', run: 'pnpm test' }],
        checkDetail: 'exit 0',
        checkAt: 5,
        notes: [{ text: 'took 120ms', at: 5 }],
        evidence: ['ev-21'],
        manualConfirm: null,
        waiver: null,
      },
      {
        id: 'w2',
        statement: 'README documents the tax rule',
        detail: '',
        required: true,
        source: 'human',
        status: 'failed',
        checks: [{ kind: 'file-exists', path: 'README.md', contains: 'tax' }],
        checkDetail: 'does not contain “tax”',
        checkAt: 5,
        notes: [],
        evidence: [],
        manualConfirm: null,
        waiver: null,
      },
      {
        id: 'w3',
        statement: 'Looks right in the browser',
        detail: '',
        required: true,
        source: 'model',
        status: 'unverified',
        checks: [{ kind: 'manual', instructions: 'open the checkout page' }],
        checkDetail: null,
        checkAt: null,
        notes: [],
        evidence: ['ev-30'],
        manualConfirm: null,
        waiver: null,
      },
      {
        id: 'w4',
        statement: 'Legacy import keeps working',
        detail: '',
        required: false,
        source: 'model',
        status: 'waived',
        checks: [],
        checkDetail: null,
        checkAt: null,
        notes: [],
        evidence: [],
        manualConfirm: null,
        waiver: { reason: 'legacy path is deprecated', at: 6 },
      },
    ],
    evidence: [
      { id: 'ev-21', seq: 21, at: 1_000_021_000, turn: 1, tool: 'bash', kind: 'terminal', summary: 'pnpm test', command: 'pnpm test', exitCode: 0, excerpt: '12 passed <ok> & done' },
      { id: 'ev-22', seq: 22, at: 1_000_022_000, turn: 1, tool: 'edit', kind: 'diff', summary: 'edit src/cart.ts', path: 'src/cart.ts', op: 'edit', paths: [{ path: 'src/cart.ts', op: 'edit' }] },
      { id: 'ev-23', seq: 23, at: 1_000_023_000, turn: 1, tool: 'present', kind: 'file', summary: 'deliver report.pdf', path: 'report.pdf', op: 'deliver', paths: [{ path: 'report.pdf', op: 'deliver' }] },
      { id: 'ev-30', seq: 30, at: 1_000_030_000, turn: 2, tool: 'browser', kind: 'screenshot', summary: 'checkout.png 1280×720', attachment: { attachmentId: 'a1', mediaType: 'image/png', bytes: 100, width: 1280, height: 720, name: 'checkout.png' }, dataUri: 'data:image/png;base64,AAAA' },
      { id: 'ev-31', seq: 31, at: 1_000_031_000, turn: 2, tool: 'browser', kind: 'screenshot', summary: 'no-bytes.png 10×10', attachment: { attachmentId: 'a2', mediaType: 'image/png', bytes: 0, width: 10, height: 10 } },
    ],
    versions: [
      { v: 1, at: 1_000_040_000, counts: { passed: 1, failed: 1, unverified: 1, waived: 1, total: 4 }, file: '.dsh/walkthroughs/cart-abcd1234/v1/index.html' },
    ],
    acceptance: null,
    latestVersion: 1,
    latestFile: '.dsh/walkthroughs/cart-abcd1234/v1/index.html',
    canAccept: false,
    phase: 'review',
    updatedAt: 1_000_040_000,
    ...overrides,
  }
}

const OPTIONS = { version: 1, generatedAt: 1_000_050_000, lang: 'en', projectName: 'shop', sessionId: 'session-11111111', pkgVersion: '0.1.0' }

test('the page is self-contained: CSP, inline CSS, no scripts, no remote resources', () => {
  const html = renderWalkthrough(sampleView(), OPTIONS)
  assert.match(html, /^<!DOCTYPE html>/)
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">/)
  assert.equal(/<script/i.test(html), false)
  assert.equal(/<link\b/i.test(html), false)
  assert.equal(/<iframe/i.test(html), false)
  assert.equal(/(?:src|href)\s*=\s*["']https?:/i.test(html), false)
  assert.equal(/url\(\s*['"]?https?:/i.test(html), false)
  assert.match(html, /<style>[\s\S]*\.verdict[\s\S]*<\/style>/)
  assert.match(html, /data:image\/png;base64,AAAA/)
  assert.match(html, /no-bytes\.png 10×10/)
})

test('all dynamic text is escaped', () => {
  const evil = sampleView({
    title: '<img src=x onerror=alert(1)>',
    goal: 'Ship </p><script>alert(2)</script>',
  })
  evil.items[0].statement = 'Tests <b>pass</b> & "green"'
  evil.items[0].checkDetail = '<svg onload=alert(3)>'
  evil.evidence[0].excerpt = '<script>alert(4)</script> & exit'
  evil.items[0].waiver = null
  evil.items[3].waiver = { reason: '</div><script>x</script>', at: 6 }
  const html = renderWalkthrough(evil, OPTIONS)
  assert.equal(html.includes('<img src=x onerror'), false)
  assert.equal(html.includes('<script>alert'), false)
  assert.equal(html.includes('<svg onload'), false)
  assert.equal(html.includes('<b>pass</b>'), false)
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'))
  assert.ok(html.includes('&lt;script&gt;alert(4)&lt;/script&gt; &amp; exit'))
  assert.ok(html.includes('Tests &lt;b&gt;pass&lt;/b&gt; &amp; &quot;green&quot;'))
})

test('verdict, checklist, evidence, gaps and versions render the real data', () => {
  const html = renderWalkthrough(sampleView(), OPTIONS)
  assert.match(html, /1<span class="of"> \/ 4<\/span>/)
  assert.match(html, /seg-passed" style="width:25%"/)
  assert.match(html, /seg-failed" style="width:25%"/)
  assert.match(html, /seg-unverified" style="width:25%"/)
  assert.match(html, /seg-waived" style="width:25%"/)
  assert.match(html, /Unit tests pass/)
  assert.match(html, /README documents the tax rule/)
  assert.match(html, /does not contain “tax”/)
  assert.match(html, /\$ pnpm test/)
  assert.match(html, /\/ \/checkout|manual: open the checkout page/)
  assert.match(html, /legacy path is deprecated/)
  assert.match(html, /12 passed &lt;ok&gt; &amp; done/)
  assert.match(html, /src\/cart\.ts/)
  assert.match(html, /report\.pdf/)
  assert.match(html, /Not verified &amp; open risks/)
  assert.match(html, /id="gaps"[\s\S]*README documents the tax rule[\s\S]*Looks right in the browser[\s\S]*Legacy import keeps working/)
  assert.match(html, /v1[\s\S]*\.dsh\/walkthroughs\/cart-abcd1234\/v1\/index\.html/)
  assert.match(html, /dsh-walkthrough 0\.1\.0/)
  assert.equal(/href="http/.test(html), false)
})

test('Chinese copy is used when lang is zh', () => {
  const html = renderWalkthrough(sampleView(), { ...OPTIONS, lang: 'zh' })
  assert.match(html, /<html lang="zh-CN">/)
  assert.match(html, /验收清单/)
  assert.match(html, /证据台账/)
  assert.match(html, /未验证与遗留风险/)
  assert.match(html, /通过验收/)
})

test('acceptance banner distinguishes current and stale acceptance', () => {
  const current = renderWalkthrough(sampleView({ acceptance: { version: 1, at: 1, note: 'lgtm', current: true } }), OPTIONS)
  assert.match(current, /class="accepted "/)
  assert.match(current, /Accepted by a human reviewer · v1 · lgtm/)
  const stale = renderWalkthrough(sampleView({ latestVersion: 2, acceptance: { version: 1, at: 1, note: '', current: false } }), OPTIONS)
  assert.match(stale, /class="accepted stale"/)
  assert.match(stale, /Accepted on an earlier version/)
  assert.match(stale, /验收已过期|ACCEPTANCE STALE/)
})

test('empty and green states use the honest empty copy', () => {
  const empty = renderWalkthrough({ v: 1, title: '', goal: '', counts: { passed: 0, failed: 0, unverified: 0, waived: 0, total: 0 }, items: [], evidence: [], versions: [], acceptance: null, latestVersion: 0 }, OPTIONS)
  assert.match(empty, /Untitled walkthrough/)
  assert.match(empty, /No acceptance items were recorded/)
  assert.match(empty, /No tool evidence was captured/)
  const green = renderWalkthrough(sampleView({
    counts: { passed: 4, failed: 0, unverified: 0, waived: 0, total: 4 },
    items: sampleView().items.map((item) => ({ ...item, status: 'passed', waiver: null })),
  }), OPTIONS)
  assert.match(green, /Every acceptance item is green or explicitly waived/)
})

test('renderTextSummary is short and localised', () => {
  assert.equal(renderTextSummary(sampleView(), { lang: 'en' }), '1/4 passed · 1 failed · 1 unverified · 1 waived')
  assert.match(renderTextSummary(sampleView(), { lang: 'zh' }), /1\/4 通过/)
})
