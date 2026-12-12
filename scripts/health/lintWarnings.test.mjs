// CODE-02: 推奨ルールの警告数。数える部分は偽に差し替え、基準値の読み方と増加率を見る（関門の docs 検査は app の依存を入れない）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lintWarnings, LINT_BASELINE } from './lintWarnings.mjs'

const fake = (n) => async (_root, pkg) => ({ n: n[pkg], byRule: { 'no-unused-vars': n[pkg] } })
const repo = (base) => {
  const root = mkdtempSync(join(tmpdir(), 'lint-'))
  if (base != null) { mkdirSync(join(root, 'quality')); writeFileSync(join(root, LINT_BASELINE), JSON.stringify({ total: base })) }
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
