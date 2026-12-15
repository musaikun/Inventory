import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkValid, mustRules } from './mustRules.mjs'

const root = process.cwd()
test('リポジトリの MUST: 書いた検査は全部関門で走っている', () => {
  const r = mustRules(root)
  assert.deepEqual(r.broken, [])
  assert.ok(r.den >= 20 && r.num / r.den >= 0.8, JSON.stringify(r))
})

test('関門で回っていない script・規則の無い lint・関門の外のテストは数えない', () => {
  assert.equal(checkValid(root, { kind: 'script', ref: 'scripts/upstream-watch.mjs' }), false)   // 週1の見張りだけ（関門の外）
  assert.equal(checkValid(root, { kind: 'script', ref: 'scripts/no-such.mjs' }), false)
  assert.equal(checkValid(root, { kind: 'lint', ref: 'worker/eslint.config.mjs', contains: 'no-such-rule', pkg: 'worker' }), false)
  assert.equal(checkValid(root, { kind: 'test', ref: 'e2e/tests/hide-candidates.spec.js' }), false)
  assert.equal(checkValid(root, null), false)
})
