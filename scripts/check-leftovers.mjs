#!/usr/bin/env node
// 残りかすの関門（User 2027-01-01 → docs/standards/code-structure.md「動きを変えるとき」）。誤検知がほぼ無い3つだけを止める:
//   古いモック（vi.mock が、相手がもう export していない名前を返す）・どの製品のコードも読まないファイル（テストだけが読む物を含む）・
//   どこにも出てこない export した値。探し方は scripts/health/leftovers.mjs（数えるだけの4つは CODE-04）
import { findLeftovers } from './health/leftovers.mjs'

const found = findLeftovers(process.cwd())
const ng = [
  ...found.staleMocks.map((x) => `古いモック: ${x.file} の vi.mock('${x.target}') が返す ${x.name} は、相手がもう export していない。モックから消す`),
  ...found.orphanFiles.map((x) => `読まれないファイル: ${x.file}（${x.why}）。要らなければ消す（テストも）`),
  ...found.deadExports.map((x) => `使われない export: ${x.file} の ${x.name}。消す`),
]
if (ng.length) {
  console.error(`残りかすの検査で NG（${ng.length}件）:`)
  for (const l of ng) console.error(`  - ${l}`)
  process.exit(1)
}
console.log(`残りかす OK（数えるだけ: テストだけが使う export ${found.testOnlyExports.length}・重複 ${found.dupBlocks.length}組・使われない CSS ${found.unusedCss.length}・docs にあってコードに無い名前 ${found.docNames.length}）`)
