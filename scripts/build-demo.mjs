#!/usr/bin/env node
/**
 * Build docs/demo/cart-totals.html by folding a synthetic session through the
 * real projection and rendering it with the real page renderer. No network,
 * no fixture files from real sessions.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { formatRecheckText } from '../src/markdown.js'
import { applyEvent, createViewBuilder, initState } from '../src/project.js'
import { renderWalkthrough } from '../src/render.js'
import { call, command, commandDone, ev, header, result, user } from '../test-support/fixture.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function svgToDataUri(svg) {
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`
}

function checkoutSvg({ total, tax, status, stamp }) {
  const good = status === 'good'
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600">
  <rect width="960" height="600" fill="#f3efe6"/>
  <rect x="28" y="24" width="904" height="552" rx="16" fill="#fffdf8" stroke="#d9cfbb"/>
  <rect x="28" y="24" width="904" height="44" rx="16" fill="#efe7d6"/>
  <circle cx="56" cy="46" r="6" fill="#e5a3a3"/><circle cx="76" cy="46" r="6" fill="#e7c56f"/><circle cx="96" cy="46" r="6" fill="#9dcf9a"/>
  <rect x="124" y="34" width="420" height="24" rx="12" fill="#fffdf8" stroke="#d9cfbb"/>
  <text x="144" y="51" font-family="ui-sans-serif,system-ui" font-size="13" fill="#7a7160">shop.local/checkout</text>
  <text x="72" y="124" font-family="Georgia,serif" font-size="30" font-weight="700" fill="#1c1915">Order summary</text>
  <rect x="72" y="158" width="520" height="330" rx="14" fill="#faf6ec" stroke="#e4dac6"/>
  <text x="100" y="204" font-family="ui-sans-serif,system-ui" font-size="16" fill="#4a4438">Canvas tote × 2</text>
  <text x="520" y="204" text-anchor="end" font-family="ui-monospace,Menlo" font-size="16" fill="#1c1915">$38.00</text>
  <line x1="100" y1="226" x2="564" y2="226" stroke="#e4dac6"/>
  <text x="100" y="262" font-family="ui-sans-serif,system-ui" font-size="16" fill="#4a4438">Subtotal</text>
  <text x="520" y="262" text-anchor="end" font-family="ui-monospace,Menlo" font-size="16" fill="#1c1915">$38.00</text>
  <text x="100" y="300" font-family="ui-sans-serif,system-ui" font-size="16" fill="${good ? '#17803d' : '#b42318'}" font-weight="${good ? '600' : '400'}">Tax (8.25%)</text>
  <text x="520" y="300" text-anchor="end" font-family="ui-monospace,Menlo" font-size="16" fill="${good ? '#17803d' : '#b42318'}">${good ? '$3.14' : '— missing —'}</text>
  <line x1="100" y1="324" x2="564" y2="324" stroke="#d9cfbb" stroke-dasharray="4 4"/>
  <text x="100" y="372" font-family="Georgia,serif" font-size="22" font-weight="700" fill="#1c1915">Total</text>
  <text x="520" y="374" text-anchor="end" font-family="Georgia,serif" font-size="26" font-weight="700" fill="${good ? '#17803d' : '#b42318'}">${total}</text>
  <rect x="100" y="414" width="200" height="44" rx="10" fill="${good ? '#1f6f5c' : '#bfb39c'}"/>
  <text x="200" y="442" text-anchor="middle" font-family="ui-sans-serif,system-ui" font-size="15" font-weight="700" fill="#fffdf8">Place order</text>
  <rect x="632" y="158" width="256" height="150" rx="14" fill="${good ? '#e6f4ea' : '#fdecea'}" stroke="${good ? '#a7d8b5' : '#efb7b0'}"/>
  <text x="656" y="200" font-family="ui-sans-serif,system-ui" font-size="13" font-weight="700" letter-spacing="1.2" fill="${good ? '#17803d' : '#b42318'}">${stamp}</text>
  <text x="656" y="236" font-family="ui-sans-serif,system-ui" font-size="14" fill="#4a4438">${good ? 'Tax line present, total matches' : 'Tax line missing from summary'}</text>
  <text x="656" y="262" font-family="ui-sans-serif,system-ui" font-size="14" fill="#4a4438">${good ? 'Round-half-even: 3.135 → 3.14' : 'Total charged without tax'}</text>
  <text x="72" y="548" font-family="ui-sans-serif,system-ui" font-size="13" fill="#7a7160">captured by dsh-browser · 1280×800 → 960×600</text>
</svg>`
}

const beforeShot = svgToDataUri(checkoutSvg({ total: '$38.00', tax: '0', status: 'bad', stamp: 'V1 · FAILED' }))
const afterShot = svgToDataUri(checkoutSvg({ total: '$41.14', tax: '3.14', status: 'good', stamp: 'V2 · VERIFIED' }))

const DEMO_BASE = Date.UTC(2026, 11, 24, 9, 12, 0)
let state = initState(header({ cwd: '/Users/demo/shop', createdAt: DEMO_BASE }), 0)
const seq = []
const add = (event) => {
  const stamped = { ...event, time: DEMO_BASE + event.seq * 14000 }
  seq.push(stamped)
  state = applyEvent(state, stamped)
}

add(user('Fix the cart total rounding bug and show tax in the checkout summary', 1))
add(ev('turn/start', { turn: 1 }, 2))
add(call('walk_plan', {
  title: 'Cart totals & tax display',
  goal: 'The checkout total applies tax with round-half-even rounding and shows the tax line in the order summary.',
  items: [
    { statement: 'Cart totals round half-cents with bankers’ rounding', checks: [{ kind: 'command', run: 'pnpm vitest run src/cart' }] },
    { statement: 'Tax helper handles 0% and 100% edge cases', checks: [{ kind: 'command', run: 'pnpm vitest run src/tax' }] },
    { statement: 'Order summary renders the tax line between subtotal and total', checks: [{ kind: 'file-contains', path: 'src/checkout/OrderSummary.tsx', pattern: 'taxLine' }] },
    { statement: 'Checkout page shows the tax line in a real browser', detail: 'Verified against the staging build at /checkout.', checks: [{ kind: 'manual', instructions: 'Open /checkout and confirm the tax line under Subtotal.' }] },
    { statement: 'Checkout end-to-end spec passes without console errors', checks: [{ kind: 'command', run: 'pnpm playwright test checkout.spec.ts' }] },
    { statement: 'Keyboard focus order is documented in the README', detail: 'Follow-up: accessibility notes ship in the next PR.' },
  ],
}, 1, 3, 'c-plan-1'))
add(result('c-plan-1', 'planned', 1, 4))
add(call('bash', { command: 'pnpm vitest run src/cart' }, 1, 6, 'bash-cart'))
add(result('bash-cart', ' ✓ src/cart.test.ts (4 tests)\n   ✓ computes tax with round-half-even\n   ✓ rounds 3.135 to 3.14\n Tests  4 passed (4)\n Duration  412ms\n[exit code: 0]', 1, 7))
add(call('edit', { file_path: 'src/checkout/OrderSummary.tsx' }, 1, 8, 'edit-summary'))
add(result('edit-summary', 'Updated src/checkout/OrderSummary.tsx', 1, 9))

// v1 render: before the fix — two failures and one unverified, then the review bounced it back.
add(call('walk_render', { note: 'first pass' }, 1, 10, 'render-1'))
add(result('render-1', 'rendered v1', 1, 11, {
  meta: { v: 1, file: '.dsh/walkthroughs/cart-totals-tax-display-6c0ffee0/v1/index.html', outcomes: { w1: 'passed', w2: 'passed', w3: 'failed', w5: 'failed', w6: 'failed' } },
}))
add(call('bash', { command: 'pnpm vitest run src/tax' }, 2, 12, 'bash-tax'))
add(result('bash-tax', ' ✓ src/tax.test.ts (5 tests)\n   ✓ handles 0 percent\n   ✓ handles 100 percent\n Tests  5 passed (5)\n[exit code: 0]', 2, 13))
add(call('edit', { file_path: 'src/checkout/tax.ts' }, 2, 14, 'edit-tax'))
add(result('edit-tax', 'Updated src/checkout/tax.ts', 2, 15))
add(call('edit', { file_path: 'src/checkout/tax.test.ts' }, 2, 16, 'edit-tax-test'))
add(result('edit-tax-test', 'Updated src/checkout/tax.test.ts', 2, 17))
add(call('browser_screenshot', { url: 'http://localhost:5173/checkout' }, 2, 18, 'shot-1'))
add(result('shot-1', '', 2, 19, { content: [{ type: 'image', attachment: { attachmentId: 'att-checkout-before', mediaType: 'image/png', bytes: 184320, width: 1280, height: 800, name: 'checkout-before.png' } }] }))
add(call('walk_render', { note: 'after tax helper and summary fix' }, 2, 20, 'render-2'))
add(result('render-2', 'rendered v2', 2, 21, {
  meta: { v: 2, file: '.dsh/walkthroughs/cart-totals-tax-display-6c0ffee0/v2/index.html', outcomes: { w1: 'passed', w2: 'passed', w3: 'passed', w5: 'passed', w6: 'failed' } },
}))
add(call('bash', { command: 'pnpm playwright test checkout.spec.ts' }, 2, 22, 'bash-e2e'))
add(result('bash-e2e', ' Running 6 tests using 2 workers\n   ✓ opens the checkout page\n   ✓ renders the tax line under subtotal\n   ✓ total equals subtotal plus tax\n   ✓ keyboard tab order reaches Place order\n 6 passed (7.4s)\n[exit code: 0]', 2, 23))
add(command('cmd-1', 'walkthrough', 'confirm w4 checked staging: tax line and total align', 24))
add(commandDone('cmd-1', 25, 'success', 'Confirmed w4 by a human reviewer.'))
add(command('cmd-2', 'walkthrough', 'waive w6 tracked as a11y follow-up in PR #482', 26))
add(commandDone('cmd-2', 27, 'success', 'Waived w6: tracked as a11y follow-up in PR #482.'))
add(call('browser_screenshot', { url: 'http://localhost:5173/checkout' }, 2, 28, 'shot-2'))
add(result('shot-2', '', 2, 29, { content: [{ type: 'image', attachment: { attachmentId: 'att-checkout-after', mediaType: 'image/png', bytes: 188416, width: 1280, height: 800, name: 'checkout-after.png' } }] }))
add(call('walk_render', { note: 'tax line verified in staging' }, 2, 30, 'render-3'))
add(result('render-3', 'rendered v3', 2, 31, {
  meta: { v: 3, file: '.dsh/walkthroughs/cart-totals-tax-display-6c0ffee0/v3/index.html', outcomes: { w1: 'passed', w2: 'passed', w3: 'passed', w5: 'passed', w6: 'failed' } },
}))
add(command('cmd-3', 'walkthrough', 'accept ships now; a11y note tracked as follow-up', 32))
add(commandDone('cmd-3', 33, 'success', 'Accepted v3'))
add(ev('turn/end', { turn: 2, reason: { kind: 'completed' } }, 34))

// Re-run the final fold so unverified/waived states reflect the last render.
const view = createViewBuilder()(state)

// Attach demo screenshots only to the appears-in-page view (the projection
// itself never carries image bytes).
const demoEvidence = view.evidence.map((entry) => {
  if (entry.kind !== 'screenshot') return entry
  const isBefore = entry.id === 'ev-19'
  return { ...entry, dataUri: isBefore ? beforeShot : afterShot, summary: isBefore ? 'checkout-before.png 1280×800' : 'checkout-after.png 1280×800' }
})

const versions = state.versions.map((entry, index, list) => ({ ...entry, file: entry.file.replace('.dsh/walkthroughs/cart-totals-tax-display-6c0ffee0/', '') }))
void versions
const latest = state.versions[state.versions.length - 1]

const html = renderWalkthrough({ ...view, evidence: demoEvidence }, {
  version: latest.v,
  generatedAt: latest.at,
  lang: 'en',
  projectName: 'shop',
  sessionId: '6c0ffee0-1111-4222-8333-944444444444',
  pkgVersion: '0.1.0',
})

mkdirSync(path.join(root, 'docs', 'demo'), { recursive: true })
writeFileSync(path.join(root, 'docs', 'demo', 'cart-totals.html'), html)

// Also print the recheck text for the docs.
const recheck = formatRecheckText({
  version: latest.v,
  file: latest.file,
  counts: view.counts,
  rows: view.items.map((item) => ({ id: item.id, status: item.status, outcome: item.status === 'passed' ? 'passed' : 'failed', label: item.checks[0] ? (item.checks[0].kind === 'command' ? `$ ${item.checks[0].run}` : item.checks[0].kind) : 'manual', detail: item.checkDetail ?? '', ms: undefined })),
})
console.log('wrote docs/demo/cart-totals.html', html.length, 'bytes')
console.log('counts', JSON.stringify(view.counts), 'evidence', view.evidence.length, 'versions', state.versions.length, 'accepted', JSON.stringify(view.acceptance))
console.log(recheck.split('\n').slice(0, 4).join('\n'))
