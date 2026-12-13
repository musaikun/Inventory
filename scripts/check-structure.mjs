#!/usr/bin/env node
// コードの形の検査（HARN-001）。CI の関門。
//
// 1) ファイルの行数: 新しいファイルは MAX_LINES 行まで。もう超えているファイルは
//    scripts/structure-baseline.json に今の行数を記録し、それより増やさない（減らすのは自由）。
//    大きなファイルは、人にも AI にも読み違え・壊しの元になる。少しずつ小さくする。
// 2) 依存の向き: shared/ は app・worker を読まない。app と worker は互いを読まない（決まりは shared/ に置く）。
//    test は除く（app の test が Worker の定数と照らすのは正しい使い方）。
// 3) 新しい製品コードは TS（TS-001・D-073。App.vue の分割＝段階A が済んだ 2026-12-13 から）:
//    app/src・worker/src・shared の新しい .js／.mjs と、<script lang="ts"> の無い新しい SFC を止める。
//    今ある分は scripts/js-baseline.json に載せ、TS へ移したら外す（増やす更新はしない）。
//    test・test-stubs・設定ファイル（*.config.*）は JS のまま。
//
//   node scripts/check-structure.mjs           … 検査
//   node scripts/check-structure.mjs --update  … 減ったファイルの記録を今の行数へ下げる（増やす更新はしない。
//                                               減ったのに下げないと NG = 一度減らした大きさへは戻れない）
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SOURCE_RE, isSourceFile, isTestFile } from './sourceFiles.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const MAX_LINES = 500
const BASELINE = 'scripts/structure-baseline.json'
const JS_BASELINE = 'scripts/js-baseline.json'
const PRODUCT_DIRS = ['app/src/', 'worker/src/', 'shared/']
const DIRS = ['app/src', 'worker/src', 'shared', 'scripts']
// 拡張子の決まりは sourceFiles.mjs（.ts も同じく数える。TS-001 段階0a）
const isSource = isSourceFile
const isTest = isTestFile

const files = []
const walk = (d) => {
  for (const n of readdirSync(join(root, d)).sort()) {
    if (n === 'node_modules' || n.startsWith('.')) continue
    const p = `${d}/${n}`
    if (statSync(join(root, p)).isDirectory()) walk(p)
    else if (SOURCE_RE.test(p)) files.push(p)
  }
}
DIRS.forEach(walk)

const lines = (p) => { const t = readFileSync(join(root, p), 'utf8'); return t.split('\n').length - (t.endsWith('\n') ? 1 : 0) }
const baseline = JSON.parse(readFileSync(join(root, BASELINE), 'utf8'))
const errors = []
const shrunk = []

// 1) 行数
for (const p of files.filter(isSource)) {
  const n = lines(p)
  const cap = baseline[p] ?? MAX_LINES
  if (n > cap) {
    errors.push(baseline[p]
      ? `${p}: ${n}行（記録 ${cap}行より増えた。増やさず、分けて小さくする）`
      : `${p}: ${n}行（上限 ${MAX_LINES}行。役目ごとにファイルを分ける）`)
  } else if (baseline[p] && n < baseline[p]) shrunk.push([p, n])
}
for (const p of Object.keys(baseline)) {
  if (!files.includes(p)) shrunk.push([p, null])
}

// 2) 依存の向き
const area = (p) => p.startsWith('shared/') ? 'shared' : p.startsWith('app/') ? 'app' : p.startsWith('worker/') ? 'worker' : null
const ALLOWED = { shared: ['shared'], app: ['app', 'shared'], worker: ['worker', 'shared'] }
const IMPORT_RE = /(?:^|\n)\s*(?:import\s[^'"]*?from\s*|import\s*\(\s*|export\s[^'"]*?from\s*|import\s*)['"](\.{1,2}\/[^'"]+)['"]/g
// 行の途中の import('…')（動的 import と、TS の型の位置の `import('…').Type`）も依存として見る
const INLINE_IMPORT_RE = /\bimport\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]/g
const importSpecs = (text) => [...new Set([...text.matchAll(IMPORT_RE), ...text.matchAll(INLINE_IMPORT_RE)].map((m) => m[1]))]
for (const p of files.filter((p) => !isTest(p))) {
  const from = area(p)
  if (!from) continue
  const text = readFileSync(join(root, p), 'utf8')
  for (const m of importSpecs(text).map((spec) => [null, spec])) {
    const target = relative(root, resolve(join(root, dirname(p)), m[1])).replace(/\\/g, '/')
    const to = area(target)
    if (to && !ALLOWED[from].includes(to)) errors.push(`${p}: ${from} から ${to} を読んでいる（${m[1]}）。共通の決まりは shared/ に置く`)
  }
}

// 3) 新しい製品コードは TS
const isProduct = (p) => PRODUCT_DIRS.some((d) => p.startsWith(d)) && isSource(p) &&
  !p.includes('/test-stubs/') && !/\.config\.[cm]?[jt]s$/.test(p)
const isJsLike = (p) => /\.m?js$/.test(p) ||
  (p.endsWith('.vue') && !/<script\b[^>]*\blang=["']ts["']/.test(readFileSync(join(root, p), 'utf8')))
const jsBaseline = JSON.parse(readFileSync(join(root, JS_BASELINE), 'utf8'))
const jsNow = files.filter((p) => isProduct(p) && isJsLike(p))
for (const p of jsNow.filter((p) => !jsBaseline.includes(p))) {
  errors.push(`${p}: 新しい製品コードは TS で書く（.ts・<script setup lang="ts"> → docs/standards/code-structure.md の4）`)
}
const jsGone = jsBaseline.filter((p) => !jsNow.includes(p))

if (process.argv.includes('--update')) {
  if (jsGone.length) {
    writeFileSync(join(root, JS_BASELINE), JSON.stringify(jsBaseline.filter((p) => jsNow.includes(p)), null, 2) + '\n')
    console.log(`JS の記録から外した ${jsGone.length}件`)
  }
  for (const [p, n] of shrunk) {
    if (n === null || n <= MAX_LINES) delete baseline[p]
    else baseline[p] = n
  }
  writeFileSync(join(root, BASELINE), JSON.stringify(baseline, null, 2) + '\n')
  console.log(`記録を更新（下げた・外した ${shrunk.length}件）`)
}

// 減ったのに記録が古いままだと、また元の大きさまで増やせてしまう。同じ commit で記録を下げる
if (shrunk.length && !process.argv.includes('--update')) {
  errors.push(...shrunk.map(([p, n]) => `${p}: ${n === null ? '無くなった' : `${n}行に減った`}のに記録が ${baseline[p]}行のまま。node scripts/check-structure.mjs --update を回して記録も commit する`))
}
if (jsGone.length && !process.argv.includes('--update')) {
  errors.push(...jsGone.map((p) => `${p}: TS へ移した（または消した）のに ${JS_BASELINE} に残っている。node scripts/check-structure.mjs --update を回して記録も commit する`))
}
if (errors.length) {
  console.error('コードの形の検査で NG:\n' + errors.map((e) => '  - ' + e).join('\n'))
  process.exit(1)
}
console.log(`コードの形 OK（${files.filter(isSource).length} files・上限 ${MAX_LINES}行・記録済みの大きなファイル ${Object.keys(baseline).length}件・TS でない製品コード ${jsNow.length}件）`)
