// CODE-02: 推奨ルールの警告数（実のリポジトリを数える。基準値の読み方と、見た目だけの規則を数えないこと）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lintWarnings } from './lintWarnings.mjs'

test('警告を数え、基準値からの増加率を出す（見た目だけの vue の規則は数えない）', async () => {
  const r = await lintWarnings(process.cwd())
  assert.equal(r.status, undefined, JSON.stringify(r.value))
  const { v, total, base, app, worker, top } = r.value
  assert.equal(total, app + worker)
  assert.ok(base > 0 && v >= 0)
  assert.ok(!top.some(([k]) => ['vue/max-attributes-per-line', 'vue/html-indent'].includes(k)))
})
