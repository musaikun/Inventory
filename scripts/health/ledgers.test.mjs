// 必須ケースの台帳（ledgers.mjs）。vitest の JSON の形を偽で渡す
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { AUTHZ_LEDGER, DATA_LEDGER, EXPECTED, REVOCATIONS, authzExpected, authzParts, caseResults, dataParts, ledgerInputs, readLedger } from './ledgers.mjs'

const root = '/r'
const ledger = {
  sections: {
    tamper: [{ id: 'valid', tests: [{ file: 'worker/test/a.test.js', title: 'A' }] }, { id: 'modify', tests: [{ file: 'worker/test/a.test.js', title: 'B' }, { file: 'worker/test/a.test.js', title: 'C' }] }],
    deletion: [{ id: 'd1', tests: [{ file: 'worker/src/d.test.js', title: 'D' }] }, { id: 'do', tests: [{ file: 'worker/src/d.test.js', title: 'gone' }] }],
  },
}
const results = [
  { name: join(root, 'worker/test/a.test.js'), assertionResults: [{ title: 'A', status: 'passed' }, { title: 'B', status: 'passed' }, { title: 'C', status: 'failed' }] },
  { name: join(root, 'worker/src/d.test.js'), assertionResults: [{ title: 'D', status: 'passed' }] },
]

test('ケースは書いたテストが全部 pass で pass。1つでも fail・見つからないなら fail', () => {
  const r = caseResults(ledger, results, root)
  assert.deepEqual(r.cases, { valid: 'pass', modify: 'fail', d1: 'pass', do: 'fail' })
  assert.deepEqual(r.missing, [{ id: 'do', title: 'gone' }])
  assert.equal(caseResults({ sections: { tamper: [{ id: 'x', tests: [] }] } }, results, root).cases.x, 'fail')
})

test('DATA-02・10 は区分の全ケース、DATA-03 は保存先の数。台帳から落ちたケースは pass にしない', () => {
  const p = dataParts(ledger, caseResults(ledger, results, root))
  assert.equal(p['DATA-02.run'].pass, false)
  assert.deepEqual(p['DATA-03.run'], { num: 1, den: 3, cases: { d1: 'pass', do: 'fail' }, missing_tests: [{ id: 'do', title: 'gone' }] })
  assert.equal(p['DATA-10.run'].pass, false)
})

test('リポジトリの台帳は照合先のケースを全部書いている', () => {
  const repo = join(import.meta.dirname, '../..')
  const L = readLedger(repo, DATA_LEDGER)
  for (const [sec, ids] of Object.entries(EXPECTED[DATA_LEDGER])) assert.deepEqual(L.sections[sec].map((c) => c.id), ids, sec)
  assert.deepEqual(Object.keys(ledgerInputs(repo)), [DATA_LEDGER, AUTHZ_LEDGER])
  assert.deepEqual(ledgerInputs('/no-such-dir'), {})
})

test('認可の照合先は Worker の全経路・RoomDO のメッセージ・取り消しの種類。リポジトリの台帳に全部ある', () => {
  const repo = join(import.meta.dirname, '../..')
  const L = readLedger(repo, AUTHZ_LEDGER)
  const exp = authzExpected(repo, L)
  assert.ok(exp.read.length + exp.write.length > 50)
  assert.ok(exp.websocket.includes('msg:join') && exp.websocket.includes('/room/*/*'))
  assert.deepEqual(exp.revocation, REVOCATIONS)
  assert.ok(exp.store_boundary.every((id) => /^b:\/(store|img|room)\//.test(id)))
  const allPass = Object.fromEntries(Object.values(exp).flat().map((id) => [id, 'pass']))
  const p = authzParts(exp, L, { cases: allPass, missing: [] })
  assert.deepEqual(p['SEC-04.ledger'], { pass: true, absent: [] })
  assert.equal(p['SEC-04.run'].num, p['SEC-04.run'].den)
  assert.equal(p['SEC-16.run'].pass, true)
})

test('台帳に無い経路は write に入って absent。1件の fail で SEC-16 は落ちる', () => {
  const repo = join(import.meta.dirname, '../..')
  const L = readLedger(repo, AUTHZ_LEDGER)
  const holed = { sections: { ...L.sections, read: L.sections.read.slice(1) } }
  const exp = authzExpected(repo, holed)
  assert.ok(exp.write.includes(L.sections.read[0].id))
  const cases = Object.fromEntries(Object.values(exp).flat().map((id) => [id, 'pass']))
  const p = authzParts(exp, holed, { cases: { ...cases, staff_stop: 'fail' }, missing: [] })
  assert.deepEqual(p['SEC-04.ledger'].absent, [L.sections.read[0].id])
  assert.equal(p['SEC-16.run'].pass, false)
})
