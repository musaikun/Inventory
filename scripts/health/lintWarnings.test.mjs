// CODE-02: 推奨ルールの警告数。数える部分は偽に差し替え、基準値の読み方と増加率を見る（関門の docs 検査は app の依存を入れない）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lintWarnings, LINT_BASELINE } from './lintWarnings.mjs'

const fake = (n) => async (_root, pkg) => ({ n: n[pkg] ?? 0, byRule: { 'no-unused-vars': n[pkg] ?? 0 } })
const repo = (base, extra = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'lint-'))
  if (base != null) { mkdirSync(join(root, 'quality')); writeFileSync(join(root, LINT_BASELINE), JSON.stringify({ total: base, ...extra })) }
  return root
}

test('基準値からの増加率（%）。減っていれば0', async () => {
  assert.deepEqual((await lintWarnings(repo(100), fake({ app: 80, worker: 30 }))).value.v, 10)
  assert.deepEqual((await lintWarnings(repo(100), fake({ app: 50, worker: 10 }))).value.v, 0)
  const v = (await lintWarnings(repo(100), fake({ app: 80, worker: 30 }))).value
  assert.deepEqual([v.total, v.app, v.worker, v.top], [110, 80, 30, [['no-unused-vars', 110]]])
})

test('基準値が無ければ測れない（初回の数を返す）', async () => {
  const r = await lintWarnings(repo(null), fake({ app: 1, worker: 2 }))
  assert.equal(r.status, 'error')
  assert.equal(r.value.total, 3)
})

test('関数の大きさ（size）とそれ以外（other）を別々に比べ、悪い方を返す（合計が同じでも気づく）', async () => {
  const mixed = (size, other) => async (_root, pkg) => (pkg === 'app' ? { n: size + other, byRule: { complexity: size, 'no-unused-vars': other } } : { n: 0, byRule: {} })
  // 合計は 100 のまま、関数の大きさが 20 減って別の警告が 20 増えた
  const r = (await lintWarnings(repo(100, { size: 50, other: 50 }), mixed(30, 70))).value
  assert.deepEqual([r.total, r.size, r.other, r.v], [100, 30, 70, 40])
  // 両方減っていれば0
  assert.equal((await lintWarnings(repo(100, { size: 50, other: 50 }), mixed(40, 50))).value.v, 0)
})

test('shared/ も合計に入る（TS-001 段階0a）', async () => {
  const v = (await lintWarnings(repo(100), fake({ app: 80, worker: 20, shared: 10 }))).value
  assert.deepEqual([v.total, v.shared, v.v], [110, 10, 10])
})
