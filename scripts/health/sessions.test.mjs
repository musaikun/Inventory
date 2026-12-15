import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judge, sessionRecords } from './sessions.mjs'

test('command・結果・commit を本文から見る', () => {
  assert.deepEqual(judge('- 検証: `cd worker && npm test` 1035 passed', true), { commit: true, command: true, result: true })
  assert.deepEqual(judge('- 検証: app vitest 269 files / 2417 passed', false), { commit: false, command: true, result: true })
  assert.deepEqual(judge('- 検証: worker 全件、docs検査\ncommit 3677ed7', false), { commit: true, command: false, result: false })
  assert.equal(judge('- 検証: E2E test:gate 42＋2・status=0\n検証 OK', true).result, true)
})

test('直近30日の記録を数える（リポジトリ）', () => {
  const r = sessionRecords(process.cwd())
  assert.ok(r.den > 0 && r.num <= r.den)
  assert.equal(r.den - r.num, r.lacking.length)
})
