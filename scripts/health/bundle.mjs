// 本番と同じ形の build を一時の場所に1回して、2つを測る（本番の dist を汚さない）。HEALTH-001 Phase 3・4
//   PERF-01: 最初に読む JS の gzip の合計。vite の manifest で入口から静的 import をたどる（動的 import は数えない）
//   SEC-13: 成果物にある外部の宛先が quality/egress-allow.json の中だけ
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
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

// build の成果物にある外部の宛先（https・wss の host）。http は混在の読み込みで止まり、XML の名前空間などの文字が大半なので見ない
export function externalHosts(texts) {
  const hosts = new Set()
  for (const t of texts) for (const m of t.matchAll(/\b(?:https|wss):\/\/([a-zA-Z0-9.-]+[a-zA-Z0-9])/g)) hosts.add(m[1].toLowerCase())
  return [...hosts].sort()
}
// CSP の通信の指示（connect-src・img-src・script-src）にある host
export function cspHosts(headersText) {
  const csp = headersText.match(/Content-Security-Policy:\s*(.+)/)?.[1] ?? ''
  const hosts = new Set()
  for (const d of csp.split(';')) {
    const [name, ...vals] = d.trim().split(/\s+/)
    if (!['connect-src', 'img-src', 'script-src'].includes(name)) continue
    for (const v of vals) { const m = v.match(/^(?:https|wss):\/\/([^/]+)/); if (m) hosts.add(m[1].toLowerCase()) }
  }
  return [...hosts].sort()
}
// SEC-13: 一覧（quality/egress-allow.json）に無い宛先。CSP の通信先は connect の中だけ
export function egressFindings({ hosts, csp, allow }) {
  const known = new Set([...Object.keys(allow.connect), ...Object.keys(allow.not_contacted)])
  const unknown = hosts.filter((h) => !known.has(h))
  const cspOutside = csp.filter((h) => !(h in allow.connect))
  return { pass: unknown.length === 0 && cspOutside.length === 0, unknown, csp_outside: cspOutside, hosts: hosts.length }
}

const walkFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkFiles(join(dir, e.name)) : [join(dir, e.name)]))

// 本番と同じ形の build を1回して、PERF-01 と SEC-13 を両方出す（Worker の宛先は本番の値を埋める）
export function analyzeBuild(root, { workerUrl = 'https://inventory-sync.yuya-takaki.workers.dev', build = (out) => run('npx', ['vite', 'build', '--manifest', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], join(root, 'app'), { VITE_SYNC_WORKER_URL: workerUrl }) } = {}) {
  const out = mkdtempSync(join(tmpdir(), 'build-'))
  try {
    const r = build(out)
    if (r.code !== 0) {
      const err = { status: 'error', value: { why: `vite build ${r.code}: ${r.out.trim().split('\n').slice(-2).join(' / ').slice(0, 160)}` } }
      return { perf01: err, sec13: err }
    }
    const manifest = JSON.parse(readFileSync(join(out, '.vite/manifest.json'), 'utf8'))
    const files = initialChunks(manifest)
    let perf01
    if (!files.length) perf01 = { status: 'error', value: { why: 'manifest に入口の JS が無い' } }
    else {
      const bytes = files.map((f) => gzipSync(readFileSync(join(out, f))).length)
      const sum = bytes.reduce((a, b) => a + b, 0)
      perf01 = { provenance: 'run', value: { v: Math.round(sum / 102.4) / 10, files: files.length, largest_kb: Math.round(Math.max(...bytes) / 102.4) / 10 } }
    }
    const texts = walkFiles(out).filter((f) => /\.(m?js|html|json|webmanifest)$/.test(f)).map((f) => readFileSync(f, 'utf8'))
    const allow = JSON.parse(readFileSync(join(root, 'quality/egress-allow.json'), 'utf8'))
    const sec13 = { provenance: 'run', value: egressFindings({ hosts: externalHosts(texts), csp: cspHosts(readFileSync(join(out, '_headers'), 'utf8')), allow }) }
    return { perf01, sec13 }
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}
