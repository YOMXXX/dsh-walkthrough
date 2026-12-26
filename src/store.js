/**
 * Artifact storage: versioned walkthrough directories under the workspace.
 *
 * Layout (all paths relative to the workspace root):
 *   .dsh/walkthroughs/<slug>/v<N>/index.html        self-contained receipt
 *   .dsh/walkthroughs/<slug>/v<N>/walkthrough.json  machine-readable snapshot
 *   .dsh/walkthroughs/<slug>/walkthrough.json       latest manifest
 *   .dsh/walkthroughs/<slug>/acceptance.json        human acceptance record
 *   walkthrough-<slug>.html                         exported copy (on demand)
 */
import { mkdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { shortHash, slugify } from './text.js'

export const DEFAULT_OUTPUT_DIR = '.dsh/walkthroughs'

/** Resolve the configured output directory safely inside the workspace. */
export function outputRoot(cwd, outputDir = DEFAULT_OUTPUT_DIR) {
  const root = path.resolve(cwd)
  const declared = typeof outputDir === 'string' && outputDir.trim() !== '' ? outputDir.trim() : DEFAULT_OUTPUT_DIR
  const resolved = path.resolve(root, declared)
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(`walkthrough: outputDir "${declared}" escapes the workspace`)
  }
  return resolved
}

/** Stable directory name for one session's walkthrough. */
export function slugFor(doc, sessionId) {
  const title = typeof doc?.title === 'string' && doc.title !== '' ? doc.title : 'walkthrough'
  return `${slugify(title, 'walkthrough')}-${shortHash(String(sessionId ?? '')).slice(0, 8)}`
}

export function artifactPaths(cwd, outputDir, slug, version) {
  const root = outputRoot(cwd, outputDir)
  const base = path.join(root, slug)
  const dir = path.join(base, `v${version}`)
  const htmlFile = path.join(dir, 'index.html')
  const jsonFile = path.join(dir, 'walkthrough.json')
  const manifest = path.join(base, 'walkthrough.json')
  const acceptance = path.join(base, 'acceptance.json')
  return { root, base, dir, htmlFile, jsonFile, manifest, acceptance }
}

async function atomicWrite(file, content) {
  await mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`
  await writeFile(temp, content, 'utf8')
  await rename(temp, file)
}

/** Write one rendered version and promote it to the latest manifest. */
export async function writeVersion({ cwd, outputDir, slug, version, html, snapshot }) {
  const paths = artifactPaths(cwd, outputDir, slug, version)
  await atomicWrite(paths.htmlFile, html)
  await atomicWrite(paths.jsonFile, `${JSON.stringify(snapshot, null, 2)}\n`)
  await atomicWrite(paths.manifest, `${JSON.stringify({ ...snapshot, html: `v${version}/index.html` }, null, 2)}\n`)
  return {
    dir: paths.dir,
    htmlFile: paths.htmlFile,
    jsonFile: paths.jsonFile,
    manifest: paths.manifest,
    htmlRel: path.relative(cwd, paths.htmlFile).split(path.sep).join('/'),
    jsonRel: path.relative(cwd, paths.jsonFile).split(path.sep).join('/'),
  }
}

/** Record a human acceptance against a rendered version. */
export async function writeAcceptance({ cwd, outputDir, slug, version, note, counts, acceptedAt }) {
  const paths = artifactPaths(cwd, outputDir, slug, version)
  const record = {
    version,
    acceptedAt: new Date(acceptedAt ?? Date.now()).toISOString(),
    note: typeof note === 'string' ? note : '',
    counts,
  }
  await atomicWrite(paths.acceptance, `${JSON.stringify(record, null, 2)}\n`)
  return { file: paths.acceptance, rel: path.relative(cwd, paths.acceptance).split(path.sep).join('/'), record }
}

/** Copy the latest receipt to a single file at the workspace root. */
export async function exportCopy({ cwd, outputDir, slug, version, html }) {
  const paths = artifactPaths(cwd, outputDir, slug, version)
  const target = path.join(path.resolve(cwd), `walkthrough-${slug}.html`)
  await atomicWrite(target, html)
  return { file: target, rel: path.relative(cwd, target).split(path.sep).join('/'), source: paths.htmlFile }
}
