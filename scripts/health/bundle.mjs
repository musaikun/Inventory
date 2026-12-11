// PERF-01: 最初に読む JS の gzip の合計。vite の manifest で入口から静的 import をたどる（動的 import は数えない）。
// 本番の dist を汚さないよう一時の場所へ build する。HEALTH-001 Phase 3
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run } from './collect-repo.mjs'

// manifest → 最初に読む JS の file の一覧（入口と、そこから静的 import で届くもの）
export function initialChunks(manifest) {
  const seen = new Set(), files = []
  const visit = (key) => {
    if (seen.has(key) || !manifest[key]) return
    seen.add(key)
    const c = manifest[key]
    if (c.file?.endsWith('.js')) files.push(c.file)
    for (const k of c.imports ?? []) visit(k)
  }
  for (const [k, c] of Object.entries(manifest)) if (c.isEntry) visit(k)
  return files
}

export function initialJs(root, { build = (out) => run('npx', ['vite', 'build', '--manifest', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], join(root, 'app')) } = {}) {
  const out = mkdtempSync(join(tmpdir(), 'perf01-'))
  try {
    const r = build(out)
    if (r.code !== 0) return { status: 'error', value: { why: `vite build ${r.code}: ${r.out.trim().split('\n').slice(-2).join(' / ').slice(0, 160)}` } }
    const manifest = JSON.parse(readFileSync(join(out, '.vite/manifest.json'), 'utf8'))
    const files = initialChunks(manifest)
    if (!files.length) return { status: 'error', value: { why: 'manifest に入口の JS が無い' } }
    const bytes = files.map((f) => gzipSync(readFileSync(join(out, f))).length)
    const sum = bytes.reduce((a, b) => a + b, 0)
    return { provenance: 'run', value: { v: Math.round(sum / 102.4) / 10, files: files.length, largest_kb: Math.round(Math.max(...bytes) / 102.4) / 10 } }
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}
