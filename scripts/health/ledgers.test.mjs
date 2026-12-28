// 必須ケースの台帳（ledgers.mjs）。vitest の JSON の形を偽で渡す
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { SYNC_LEDGER, e2eCaseResults, syncParts, AUTHZ_LEDGER, DATA_LEDGER, EXPECTED, REVOCATIONS, authzExpected, authzParts, caseResults, dataParts, ledgerInputs, readLedger, ledgerGate } from './ledgers.mjs'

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

test('同期の台帳: 関門の E2E の記録から名前でケースを読む。最後の行で決め、無い名前は missing', () => {
  const repo = join(import.meta.dirname, '../..')
  const L = readLedger(repo, SYNC_LEDGER)
  const all = Object.values(L.sections).flat().flatMap((c) => c.tests)
  const line = (t, mark, n) => `  ${mark}  ${n} [chromium] › ${t.file.replace('e2e/', '')}:10:1 › ${t.title} (12ms)`
  const green = all.map((t, n) => line(t, '✓', n)).join('\n')
  const ok = syncParts(L, e2eCaseResults(L, '\x1b[32m' + green))
  assert.equal(ok['DATA-08.push'].pass, true)
  assert.equal(ok['DATA-09.push'].pass, true)
  const flaky = green + '\n' + line(all[0], '✘', 99) + '\n' + line(all[0], '✓', 100)
  assert.equal(syncParts(L, e2eCaseResults(L, flaky))['DATA-08.push'].pass, true, 'やり直しで通れば最後の行')
  const broken = syncParts(L, e2eCaseResults(L, green.split('\n').slice(1).join('\n')))
  assert.deepEqual([broken['DATA-08.push'].pass, broken['DATA-08.push'].missing_tests.length], [false, 1])
  const holed = { sections: { ...L.sections, converge: L.sections.converge.slice(1) } }
  assert.deepEqual(syncParts(holed, e2eCaseResults(holed, green))['DATA-09.push'].absent, ['same_item'])
})

test('SEC-05・SDD-02: Worker の全経路がケースになり、通った経路 / 全経路', async () => {
  const { bodySections, bodyParts, bodyTitle, BODY_TEST } = await import('./ledgers.mjs')
  const B = bodySections(process.cwd())
  assert.ok(B.body_limit.length > 40)
  assert.deepEqual(B.body_limit[0].tests, [{ file: BODY_TEST, title: bodyTitle(B.body_limit[0].id.slice(5)) }])
  const ids = B.body_limit.map((c) => c.id)
  const cases = Object.fromEntries(ids.map((id, i) => [id, i === 0 ? 'fail' : 'pass']))
  const v = bodyParts(B, { cases, missing: [{ id: ids[0], title: 'x' }] })['SEC-05.monthly']
  assert.deepEqual([v.num, v.den, v.failed, v.missing_tests], [ids.length - 1, ids.length, [ids[0]], 1])
  // SDD-02 は部屋の経路を action ごとに分ける
  const docIds = B.api_doc.map((c) => c.id)
  assert.ok(docIds.includes('doc:/room/*/ws') && !docIds.includes('doc:/room/*/*'))
  const d = bodyParts(B, { cases: Object.fromEntries(docIds.map((id) => [id, 'pass'])), missing: [] })['SDD-02.push']
  assert.deepEqual([d.num, d.den], [docIds.length, docIds.length])
})

test('関門: 台帳に書いた Worker のテストが結果に無い・通っていないと止める', () => {
  const repo = join(import.meta.dirname, '../..')
  const all = []
  for (const p of [AUTHZ_LEDGER, DATA_LEDGER]) for (const cs of Object.values(readLedger(repo, p).sections)) for (const c of cs) for (const t of c.tests) all.push(t)
  const results = (drop, fail) => [...new Set(all.map((t) => t.file))].map((f) => ({ name: join(repo, f),
    assertionResults: all.filter((t) => t.file === f && t.title !== drop).map((t) => ({ title: t.title, status: t.title === fail ? 'failed' : 'passed' })) }))
  assert.deepEqual(ledgerGate(repo, results()), [])
  const t = 'GET /store/*/reminders は鍵が無ければ断る'
  assert.ok(ledgerGate(repo, results(t)).some((p) => p.includes('/store/*/reminders') && p.includes('が無い')))
  assert.ok(ledgerGate(repo, results(null, t)).some((p) => p.includes('通っていない')))
})
