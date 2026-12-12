// 必須ケースの台帳（ledgers.mjs）。vitest の JSON の形を偽で渡す
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DATA_LEDGER, EXPECTED, caseResults, dataParts, ledgerInputs, readLedger } from './ledgers.mjs'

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
  assert.deepEqual(r.missing, ['do: gone'])
  assert.equal(caseResults({ sections: { tamper: [{ id: 'x', tests: [] }] } }, results, root).cases.x, 'fail')
})

test('DATA-02・10 は区分の全ケース、DATA-03 は保存先の数。台帳から落ちたケースは pass にしない', () => {
  const p = dataParts(ledger, caseResults(ledger, results, root))
  assert.equal(p['DATA-02.run'].pass, false)
  assert.deepEqual(p['DATA-03.run'], { num: 1, den: 3, cases: { d1: 'pass', do: 'fail' }, missing_tests: ['do: gone'] })
  assert.equal(p['DATA-10.run'].pass, false)
})

test('リポジトリの台帳は照合先のケースを全部書いている', () => {
  const repo = join(import.meta.dirname, '../..')
  const L = readLedger(repo, DATA_LEDGER)
  for (const [sec, ids] of Object.entries(EXPECTED[DATA_LEDGER])) assert.deepEqual(L.sections[sec].map((c) => c.id), ids, sec)
  assert.deepEqual(Object.keys(ledgerInputs(repo)), [DATA_LEDGER])
  assert.deepEqual(ledgerInputs('/no-such-dir'), {})
})
