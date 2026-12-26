/**
 * Deterministic check runners. Every check is declared on the acceptance item
 * (`command`, `file-exists`, `file-contains`, `http`, `manual`) and executed
 * by the host — never by the model. Results are plain data; no LLM is asked
 * whether something passed.
 */
import { spawn } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { collapse, formatMs, tail } from './text.js'

export const MAX_OUTPUT_BYTES = 64 * 1024

/** Whether a check kind runs automatically (manual checks never do). */
export function isAutoCheck(check) {
  return check !== null && typeof check === 'object' && check.kind !== 'manual'
}

/**
 * Resolve a declared path inside the workspace root. Absolute paths outside
 * the root and `..` escapes are rejected instead of being probed.
 */
export function resolveInWorkspace(cwd, declared) {
  if (typeof cwd !== 'string' || cwd === '') return { path: null, reason: 'workspace directory is unknown' }
  const root = path.resolve(cwd)
  const raw = String(declared ?? '').trim()
  if (raw === '') return { path: null, reason: 'path is empty' }
  const resolved = path.resolve(root, raw)
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return { path: null, reason: 'path escapes the workspace' }
  return { path: resolved, reason: null }
}

/** Run a shell command with a hard timeout and a bounded capture. */
export function spawnCommand(command, options = {}) {
  const cwd = options.cwd
  const timeoutMs = typeof options.timeoutMs === 'number' && options.timeoutMs > 0 ? options.timeoutMs : 30000
  const startedAt = Date.now()
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(command, { cwd, shell: process.platform === 'win32' ? true : '/bin/sh', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      resolve({ exitCode: null, timedOut: false, aborted: false, output: '', error: error.message, ms: Date.now() - startedAt })
      return
    }
    let output = ''
    let truncated = false
    let settled = false
    let timedOut = false
    let aborted = false
    const collect = (chunk) => {
      if (output.length >= MAX_OUTPUT_BYTES) { truncated = true; return }
      output += chunk.toString('utf8')
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)
    const timer = setTimeout(() => {
      timedOut = true
      try { child.kill('SIGKILL') } catch { /* already gone */ }
    }, timeoutMs)
    const onAbort = () => {
      aborted = true
      try { child.kill('SIGKILL') } catch { /* already gone */ }
    }
    if (options.signal?.aborted === true) onAbort()
    else options.signal?.addEventListener?.('abort', onAbort, { once: true })
    const finish = (exitCode, error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      options.signal?.removeEventListener?.('abort', onAbort)
      if (output.length > MAX_OUTPUT_BYTES) {
        output = output.slice(0, MAX_OUTPUT_BYTES)
        truncated = true
      }
      resolve({ exitCode, timedOut, aborted, truncated, output, error: error ?? null, ms: Date.now() - startedAt })
    }
    child.on('error', (error) => finish(null, error.message))
    child.on('close', (code) => finish(typeof code === 'number' ? code : null, null))
  })
}

async function runCommandCheck(check, options) {
  const timeoutMs = typeof check.timeoutMs === 'number' ? check.timeoutMs : (typeof options.commandTimeoutMs === 'number' ? options.commandTimeoutMs : 30000)
  const result = await spawnCommand(check.run, { cwd: options.cwd, timeoutMs, signal: options.signal })
  const expectExit = typeof check.expectExit === 'number' ? check.expectExit : 0
  if (result.timedOut) return { passed: false, detail: `timed out after ${formatMs(timeoutMs)}`, ms: result.ms }
  if (result.aborted) return { passed: false, detail: 'cancelled', ms: result.ms }
  if (result.error !== null) return { passed: false, detail: collapse(result.error).slice(0, 160), ms: result.ms }
  if (result.exitCode === expectExit) return { passed: true, detail: `exit ${result.exitCode}`, ms: result.ms }
  const lastLine = collapse(tail(result.output, 400).split('\n').filter((line) => line.trim() !== '').pop() ?? '')
  const why = result.exitCode === null ? 'killed by signal' : `exit ${result.exitCode} (expected ${expectExit})`
  return { passed: false, detail: lastLine === '' ? why : `${why}: ${lastLine.slice(0, 120)}`, ms: result.ms }
}

async function runFileExistsCheck(check, cwd) {
  const startedAt = Date.now()
  const resolved = resolveInWorkspace(cwd, check.path)
  if (resolved.path === null) return { passed: false, detail: resolved.reason, ms: Date.now() - startedAt }
  let info
  try {
    info = await stat(resolved.path)
  } catch {
    return { passed: false, detail: `missing: ${check.path}`, ms: Date.now() - startedAt }
  }
  if (!info.isFile()) return { passed: false, detail: `not a file: ${check.path}`, ms: Date.now() - startedAt }
  if (typeof check.contains === 'string' && check.contains !== '') {
    const text = await readText(resolved.path)
    if (text === null) return { passed: false, detail: 'file unreadable', ms: Date.now() - startedAt }
    if (!text.includes(check.contains)) return { passed: false, detail: `does not contain “${check.contains.slice(0, 60)}”`, ms: Date.now() - startedAt }
  }
  return { passed: true, detail: `present: ${check.path}`, ms: Date.now() - startedAt }
}

async function readText(file) {
  try {
    const info = await stat(file)
    if (info.size > 4 * 1024 * 1024) return null
    return await readFile(file, 'utf8')
  } catch {
    return null
  }
}

async function runFileContainsCheck(check, cwd) {
  const startedAt = Date.now()
  const resolved = resolveInWorkspace(cwd, check.path)
  if (resolved.path === null) return { passed: false, detail: resolved.reason, ms: Date.now() - startedAt }
  let pattern
  try {
    pattern = new RegExp(check.pattern, 'm')
  } catch {
    return { passed: false, detail: 'invalid pattern', ms: Date.now() - startedAt }
  }
  const text = await readText(resolved.path)
  if (text === null) return { passed: false, detail: `missing or unreadable: ${check.path}`, ms: Date.now() - startedAt }
  return pattern.test(text)
    ? { passed: true, detail: `matched /${check.pattern.slice(0, 50)}/`, ms: Date.now() - startedAt }
    : { passed: false, detail: `no match for /${check.pattern.slice(0, 50)}/`, ms: Date.now() - startedAt }
}

/** Whether an HTTP check URL stays on the loopback interface. */
export function isLoopbackUrl(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return host === 'localhost' || host === '127.0.0.1' || host === '::1'
}

async function runHttpCheck(check, options) {
  const startedAt = Date.now()
  if (!isLoopbackUrl(check.url)) return { passed: false, detail: 'only loopback URLs are allowed', ms: Date.now() - startedAt }
  const timeoutMs = typeof check.timeoutMs === 'number' ? check.timeoutMs : 10000
  const expectStatus = typeof check.expectStatus === 'number' ? check.expectStatus : 200
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  options.signal?.addEventListener?.('abort', onAbort, { once: true })
  try {
    const response = await options.fetch(check.url, { method: 'GET', signal: controller.signal, redirect: 'manual' })
    const ms = Date.now() - startedAt
    return response.status === expectStatus
      ? { passed: true, detail: `HTTP ${response.status}`, ms }
      : { passed: false, detail: `HTTP ${response.status} (expected ${expectStatus})`, ms }
  } catch (error) {
    const aborted = controller.signal.aborted
    return { passed: false, detail: aborted ? `timed out after ${formatMs(timeoutMs)}` : `request failed: ${collapse(String(error?.message ?? error)).slice(0, 120)}`, ms: Date.now() - startedAt }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener?.('abort', onAbort)
  }
}

/** Run one declared check. */
export async function runOneCheck(check, options = {}) {
  if (!check || typeof check.kind !== 'string') return { passed: false, detail: 'unknown check', ms: 0 }
  if (check.kind === 'command') return runCommandCheck(check, options)
  if (check.kind === 'file-exists') return runFileExistsCheck(check, options.cwd)
  if (check.kind === 'file-contains') return runFileContainsCheck(check, options.cwd)
  if (check.kind === 'http') return runHttpCheck(check, { ...options, fetch: options.fetch ?? globalThis.fetch })
  return { passed: false, detail: 'manual checks need a human', ms: 0 }
}

/**
 * Run every auto check on the document, sequentially, and fold the results
 * into one row per item that actually has auto checks.
 *
 * @param {object} doc
 * @param {{ cwd: string, signal?: AbortSignal, fetch?: typeof fetch, onItem?: Function }} options
 */
export async function runChecks(doc, options = {}) {
  const rows = []
  const outcomes = {}
  const cwd = options.cwd
  for (const item of doc.items) {
    const auto = item.checks.filter(isAutoCheck)
    if (auto.length === 0) continue
    const startedAt = Date.now()
    let passed = true
    let detail = ''
    let ms = 0
    for (const check of auto) {
      if (options.signal?.aborted === true) {
        passed = false
        detail = 'cancelled'
        break
      }
      const result = await runOneCheck(check, { cwd, signal: options.signal, fetch: options.fetch, commandTimeoutMs: options.commandTimeoutMs })
      ms += result.ms
      options.onItem?.(item, check, result)
      if (!result.passed) {
        passed = false
        detail = result.detail
        break
      }
      detail = result.detail
    }
    const status = passed ? 'passed' : 'failed'
    const outcome = status
    outcomes[item.id] = outcome
    const label = auto.length === 1 ? describe(auto[0]) : `${auto.length} checks`
    rows.push({
      id: item.id,
      status,
      outcome,
      label: label,
      detail: passed && auto.length > 1 ? `${auto.length}/${auto.length} checks passed` : detail,
      ms: ms || Date.now() - startedAt,
    })
  }
  return { rows, outcomes }
}

/** Short verb label for a check kind. */
export function describe(check) {
  if (check.kind === 'command') return collapse(check.run).slice(0, 90)
  if (check.kind === 'file-exists') return `file exists: ${check.path}`
  if (check.kind === 'file-contains') return `file contains: ${check.path}`
  if (check.kind === 'http') return `http: ${check.url}`
  return 'manual'
}
