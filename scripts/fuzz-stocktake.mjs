// 棚卸の同期のでたらめ操作テストを回す（説明は docs/standards/testing.md「でたらめ操作テスト」）。
//   node scripts/fuzz-stocktake.mjs                     何でもあり300通り（今は崩れる。種類ごとに一番短い手順を出す）
//   node scripts/fuzz-stocktake.mjs --guarded           今守れている範囲（GUARDED）だけ。崩れたら終了コード1
//   node scripts/fuzz-stocktake.mjs --runs 2000 --seed 1 --ops 60
//   node scripts/fuzz-stocktake.mjs --only set,deliver,cut,restore    操作の種類を絞る（--skip で除く）
//   --calm                                              操作のたびに全部届ける（行き違いを起こさない）
import { makeOps, run, shrink, OPS, GUARDED } from './fuzz/stocktake.mjs'

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1] }
const runs = Number(arg('runs', 300)), base = Number(arg('seed', Date.now() % 1e9)), n = Number(arg('ops', 40))
const skip = arg('skip', '').split(','), allow = (arg('only', '') || Object.keys(OPS).join(',')).split(',').filter((k) => !skip.includes(k))

/** 1つの組を回し、崩れた数を返す。崩れた決まりごとに一番短い手順を出す */
async function campaign(name, ops, opts) {
  const started = Date.now(), failed = []
  for (let s = base; s < base + runs; s++) {
    const { problems } = await run(makeOps(s, n, ops), s, opts)
    if (problems.length) failed.push({ seed: s, rule: problems[0].rule })
  }
  console.log(`${name}: ${runs}通り（種 ${base}〜・1回 ${n}操作・${Date.now() - started}ms） → 崩れた ${failed.length}`)
  for (const rule of new Set(failed.map((f) => f.rule))) {
    const f = failed.filter((x) => x.rule === rule)
    let best = null
    for (const { seed } of f.slice(0, 5)) { const list = await shrink(makeOps(seed, n, ops), seed, rule, opts); if (!best || list.length < best.list.length) best = { seed, list } }
    const r = await run(best.list, best.seed, opts)
    console.log(`\n── 「${rule}」が崩れた ${f.length}件（種 ${f.slice(0, 8).map((x) => x.seed).join(', ')}）。一番短い手順（種 ${best.seed}）:`)
    for (const [i, l] of r.log.entries()) console.log(`  ${i + 1}. ${l}`)
    for (const p of r.problems.slice(0, 4)) console.log(`  → ${p.text}`)
  }
  return failed.length
}

let bad = 0
if (process.argv.includes('--guarded')) for (const g of GUARDED) bad += await campaign(g.name, g.ops, { calm: true, ...g })
else bad = await campaign('何でもあり', allow, { calm: process.argv.includes('--calm') })
process.exitCode = bad ? 1 : 0
