#!/usr/bin/env node
// push した commit の CI が全部終わるまで待ち、workflow ごとに1行で出す（User 2026-12-28）。
// 1回の実行の中で待つ（呼ぶ側が何度も見に来ない）。決め打ちで長く待たず、終わったらすぐ返す。
//
//   node scripts/wait-ci.mjs            HEAD の commit
//   node scripts/wait-ci.mjs <sha>      その commit
//   --limit <分>                        待つ上限（既定 9分。超えたら終わっていない物を出して終了コード 2）
//
// 1つでも failure・cancelled・timed_out なら終了コード 1。落ちた run は job と step の名前も出す
import { execFileSync } from 'node:child_process'

const REPO = 'musaikun/Inventory'
const args = process.argv.slice(2)
const limitMin = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : 9
const sha = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--limit')
  || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()

const gh = (path) => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8' }))
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const BAD = new Set(['failure', 'cancelled', 'timed_out', 'startup_failure'])

const start = Date.now()
let runs = []
let quietSince = 0
for (;;) {
  try { runs = gh(`repos/${REPO}/actions/runs?head_sha=${sha}&per_page=100`).workflow_runs ?? [] } catch { /* 一時的な失敗は次で読み直す */ }
  const open = runs.filter(r => r.status !== 'completed')
  // run が出そろうまで少し間がある。全部終わった状態が 20秒続いたら終わりとする
  if (runs.length && !open.length) {
    if (!quietSince) quietSince = Date.now()
    else if (Date.now() - quietSince >= 20_000) break
  } else quietSince = 0
  if (Date.now() - start > limitMin * 60_000) break
  await sleep(10_000)
}

const sec = Math.round((Date.now() - start) / 1000)
console.log(`CI ${sha.slice(0, 8)}（${sec}秒待った）`)
// 同じ workflow が2回（push と再実行）あるときは新しい方を見る
const latest = new Map()
for (const r of runs) {
  const prev = latest.get(r.name)
  if (!prev || r.created_at > prev.created_at) latest.set(r.name, r)
}
let bad = 0, open = 0
for (const r of [...latest.values()].sort((a, b) => a.name.localeCompare(b.name))) {
  const state = r.status === 'completed' ? r.conclusion : r.status
  console.log(`${BAD.has(state) ? 'FAIL' : r.status === 'completed' ? 'OK  ' : '... '} ${r.name}: ${state}`)
  if (r.status !== 'completed') open++
  if (BAD.has(state)) {
    bad++
    try {
      for (const j of gh(`repos/${REPO}/actions/runs/${r.id}/jobs`).jobs ?? []) {
        if (!BAD.has(j.conclusion)) continue
        const steps = (j.steps ?? []).filter(s => BAD.has(s.conclusion)).map(s => s.name).join('・')
        console.log(`     job「${j.name}」${steps ? ` step「${steps}」` : ''}  run ${r.id}`)
      }
    } catch { /* job が読めなくても結果は出す */ }
  }
}
if (!runs.length) console.log('run が見つからない（push していない・まだ始まっていない）')
process.exit(bad ? 1 : open || !runs.length ? 2 : 0)
