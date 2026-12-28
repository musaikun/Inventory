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
// API は完全な SHA だけを受けるので、短い SHA・branch の名前も git で直す
const ref = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--limit') || 'HEAD'
const sha = execFileSync('git', ['rev-parse', `${ref}^{commit}`], { encoding: 'utf8' }).trim()

const gh = (path) => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8' }))
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const BAD = new Set(['failure', 'cancelled', 'timed_out', 'startup_failure'])

/** 同じ workflow・同じ branch で、後から始まった run があれば、その commit の短い SHA */
function supersededBy(run) {
  try {
    const later = (gh(`repos/${REPO}/actions/workflows/${run.workflow_id}/runs?branch=${run.head_branch}&per_page=5`).workflow_runs ?? [])
      .find(x => x.created_at > run.created_at && x.head_sha !== run.head_sha)
    return later ? later.head_sha.slice(0, 8) : null
  } catch { return null }
}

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
  // develop では新しい push が来ると前の run を取り消す（concurrency）。それは失敗ではなく、新しい commit に引き継がれた
  const next = state === 'cancelled' ? supersededBy(r) : null
  if (next) {
    console.log(`→   ${r.name}: 新しい commit（${next}）の run に引き継がれた。node scripts/wait-ci.mjs ${next} で見る`)
    continue
  }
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
