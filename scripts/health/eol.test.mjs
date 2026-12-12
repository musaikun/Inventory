import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eolResult, nodeCycles } from './eol.mjs'

test('CI の node-version と extraNodeCycles を読む', () => {
  const c = nodeCycles(process.cwd(), ['22'])
  assert.ok(c.includes('22') && c.length >= 2, JSON.stringify(c))
})

test('保守終了を過ぎた版・表に無い版を数える', () => {
  const cycles = nodeCycles(process.cwd(), ['22'])
  const now = Date.parse('2026-12-12')
  const ok = eolResult(process.cwd(), cycles.map((c) => ({ cycle: c, eol: '2099-01-01' })), now)
  assert.equal(ok.pass, true)
  const bad = eolResult(process.cwd(), cycles.slice(1).map((c, i) => ({ cycle: c, eol: i === 0 ? '2026-01-01' : '2099-01-01' })), now)
  assert.equal(bad.pass, false)
  assert.equal(bad.unknown.length, 1)
  assert.equal(bad.past.length, cycles.length > 1 ? 1 : 0)
})
