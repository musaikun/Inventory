// 品質の測定: 循環依存（ARCH-04）。app/src・worker/src・shared の相対の静的 import だけをたどる
// （動的 import は読み込みの順を作らないので数えない。TS の `import type`・`export type` は消えるので数えない。
// テストのファイルは外す）。同じ環は1件（強連結成分で数える）
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { isSourceFile } from '../sourceFiles.mjs'

const DIRS = ['app/src', 'worker/src', 'shared']
const STATIC_RE = /(?:^|\n)\s*(?:import\s(?!type\s)[^'"]*?from\s*|export\s(?!type\s)[^'"]*?from\s*|import\s*)['"](\.{1,2}\/[^'"]+)['"]/g
const isSource = (n) => isSourceFile(n) && !n.endsWith('.d.ts')

function files(root) {
  const out = []
  const walk = (d) => {
    if (!existsSync(d)) return
    for (const n of readdirSync(d)) {
      if (n === 'node_modules' || n.startsWith('.')) continue
      const p = join(d, n)
      if (statSync(p).isDirectory()) walk(p)
      else if (isSource(n)) out.push(p)
    }
  }
  for (const d of DIRS) walk(join(root, d))
  return out
}

// Vite と同じく、`./foo.js` と書いた import は foo.ts も探す（JS から TS へ改名しても import を書き換えない。§4-3b）
function resolveImport(from, spec) {
  const base = resolve(dirname(from), spec)
  const ts = /\.m?js$/.test(base) ? [base.replace(/\.(m?)js$/, '.$1ts')] : []
  const cands = [base, ...ts, ...['.js', '.mjs', '.ts', '.mts', '.vue'].map((e) => base + e), join(base, 'index.js'), join(base, 'index.ts')]
  for (const c of cands) if (existsSync(c) && statSync(c).isFile()) return c
  return null
}

/** { 環の数, 環（ファイルの一覧） } */
export function findCycles(root) {
  const graph = new Map()
  for (const f of files(root)) {
    const src = readFileSync(f, 'utf8')
    const deps = [...src.matchAll(STATIC_RE)].map((m) => resolveImport(f, m[1])).filter(Boolean)
    graph.set(f, [...new Set(deps)])
  }
  // Tarjan の強連結成分
  let index = 0
  const idx = new Map(), low = new Map(), stack = [], on = new Set(), sccs = []
  const visit = (v) => {
    idx.set(v, index); low.set(v, index); index++
    stack.push(v); on.add(v)
    for (const w of graph.get(v) ?? []) {
      if (!idx.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))) }
      else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)))
    }
    if (low.get(v) === idx.get(v)) {
      const c = []
      let w
      do { w = stack.pop(); on.delete(w); c.push(w) } while (w !== v)
      if (c.length > 1 || (graph.get(v) ?? []).includes(v)) sccs.push(c)
    }
  }
  for (const v of graph.keys()) if (!idx.has(v)) visit(v)
  const rel = (p) => relative(root, p).split(sep).join('/')
  return { n: sccs.length, cycles: sccs.map((c) => c.map(rel).sort()).sort() }
}
