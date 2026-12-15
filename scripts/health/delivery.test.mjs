import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deliveryEvidence, flakiness, isFix } from './delivery.mjs'

const H = 3600000
const now = '2026-12-12T12:00:00Z'
const at = (h) => new Date(Date.parse(now) - h * H).toISOString()

// 5回の関門: 1 取り消し・2 再実行で緑（不安定）・3 失敗のまま・4 install で落ちた・5 成功
function fakeApi(runs, extra = {}) {
  return (path) => {
    if (path.includes('/workflows/')) return path.includes('page=1') ? { workflow_runs: runs } : { workflow_runs: [] }
    const m = path.match(/runs\/(\d+)\/(attempts\/1\/jobs|attempts\/1|jobs)/)
    const r = runs.find((x) => String(x.id) === m[1])
    if (m[2] === 'attempts/1') return { conclusion: r.first }
    if (m[2] === 'attempts/1/jobs') return { jobs: [{ conclusion: 'failure', steps: [{ name: r.failStep ?? 'Run E2E (core + smoke)', conclusion: 'failure' }] }] }
    return { jobs: [{ name: 'Deploy develop preview', conclusion: 'success', completed_at: extra.done?.[r.id] ?? r.updated_at }] }
  }
}

test('QA-02: 再実行で緑は不安定・再実行なしは未判定・依存の手順は基盤・取り消しは母数に入れない', () => {
  const runs = [
    { id: 1, run_attempt: 1, conclusion: 'cancelled' },
    { id: 2, run_attempt: 2, conclusion: 'success', first: 'failure' },
    { id: 3, run_attempt: 1, conclusion: 'failure' },
    { id: 4, run_attempt: 1, conclusion: 'failure', failStep: 'Install App' },
    { id: 5, run_attempt: 1, conclusion: 'success' },
  ]
  const r = flakiness({ repo: 'o/r', api: fakeApi(runs), runs })
  assert.deepEqual({ ...r }, { v: 33.3, flaky: 1, undecided: 1, infra: 1, failed: 3, cancelled: 1, runs: 5 })
})

test('CICD-02〜05: SHA を書いた直しが24時間以内なら失敗・直しの deploy までが復旧・fix の割合', () => {
  const runs = [
    { id: 10, head_sha: 'aaaaaaa1', created_at: at(72), updated_at: at(71.9), conclusion: 'success', run_attempt: 1 },
    { id: 11, head_sha: 'bbbbbbb2', created_at: at(70), updated_at: at(69.9), conclusion: 'success', run_attempt: 1 },
    { id: 12, head_sha: 'ccccccc3', created_at: at(50), updated_at: at(49.9), conclusion: 'success', run_attempt: 1 },
    { id: 13, head_sha: 'ddddddd4', created_at: at(2), updated_at: at(1.9), conclusion: 'success', run_attempt: 1 },
  ]
  const sec = (h) => Math.floor((Date.parse(now) - h * H) / 1000)
  const commits = {
    'aaaaaaa1^!': [['aaaaaaa1', sec(72.1), 'feat: 足す']],
    'aaaaaaa1..bbbbbbb2': [['bbbbbbb2', sec(70.1), 'feat: 別の機能']],
    // 失敗とした deploy（bbbbbbb2）の SHA を書いた直しが、その deploy の 20 時間後
    'bbbbbbb2..ccccccc3': [['ccccccc3', sec(50.1), 'fix: bbbbbbb の取りこぼし']],
    // 数字だけの語は SHA と見なさない
    'ccccccc3..ddddddd4': [['ddddddd4', sec(2.1), 'docs: run 1234567 の記録']],
  }
  const git = ([, , range]) => (commits[range] ?? []).map(([h, t, s]) => `${h}\t${t}\t${s}\x1f\x1e`).join('')
  const d = deliveryEvidence({ repo: 'o/r', api: fakeApi(runs), git, now })
  assert.equal(d['CICD-02.weekly'].failed, 1)
  assert.equal(d['CICD-02.weekly'].deploys, 3) // 24時間たっていない ddddddd4 は観測中
  assert.equal(d['CICD-02.weekly'].observing, 1)
  assert.deepEqual(d['CICD-02.weekly'].failed_shas, ['bbbbbbb2'])
  assert.equal(d['CICD-04.weekly'].v, 20)
  assert.equal(d['CICD-05.weekly'].rework, 1)
  assert.equal(d['DX-04.weekly'].n, 4)
  assert.equal(d['CICD-03.weekly'].commits, 4)
})

test('CICD-02: 判定できる反映が無ければ 0% ではなく「反映なし」', () => {
  const runs = [{ id: 1, head_sha: 'aaaaaaa1', created_at: at(2), updated_at: at(1), conclusion: 'success', run_attempt: 1 }]
  const d = deliveryEvidence({ repo: 'o/r', api: fakeApi(runs), git: () => '', now })
  assert.equal(d['CICD-02.weekly'].v, null)
  assert.equal(d['CICD-02.weekly'].none, true)
})

test('直し目的の commit の見分け', () => {
  for (const s of ['fix: 落ちる', 'fix(health): x', 'Revert "feat: y"', '在庫の数を直す: 端数']) assert.ok(isFix(s), s)
  for (const s of ['feat: 足す', 'docs: 修正の手順を書く件について', 'HEALTH-001: 測る']) assert.ok(!isFix(s), s)
})
