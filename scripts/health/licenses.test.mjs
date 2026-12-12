import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allowedSpdx, checkLicenses } from './licenses.mjs'

const allow = ['MIT', 'Apache-2.0', 'ISC']
test('SPDX の式: OR は1つ、AND は全部、括弧', () => {
  assert.ok(allowedSpdx('MIT', allow))
  assert.ok(!allowedSpdx('GPL-3.0-only', allow))
  assert.ok(allowedSpdx('(MPL-2.0 OR Apache-2.0)', allow))
  assert.ok(!allowedSpdx('(Apache-2.0 AND GPL-2.0)', allow))
  assert.ok(allowedSpdx('(Apache-2.0 AND MIT)', allow))
  assert.ok(allowedSpdx('GPL-2.0 OR (ISC AND MIT)', allow))
  assert.ok(!allowedSpdx('', allow))
  assert.ok(!allowedSpdx(undefined, allow))
})

test('リポジトリの本番の依存は許可の一覧の中', () => {
  const r = checkLicenses(process.cwd())
  assert.ok(r.checked > 50)
  assert.ok(r.pass, JSON.stringify({ outside: r.outside, unknown: r.unknown }))
})
