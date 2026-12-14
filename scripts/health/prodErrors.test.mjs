import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { prodErrorsEvidence, readProd, seriousReason, summarize } from './prodErrors.mjs'

test('重大: 封が合わない・サーバーが投げた・2店以上か20回以上の画面の例外。通信の失敗は数えない', () => {
  assert.equal(seriousReason({ source: 'app', kind: 'ledger', n: 1, shops: 1 }), 'ledger')
  assert.equal(seriousReason({ source: 'worker', kind: 'worker', n: 1, shops: 0 }), 'worker')
  assert.equal(seriousReason({ source: 'app', kind: 'vue', n: 3, shops: 2 }), 'app_wide')
  assert.equal(seriousReason({ source: 'app', kind: 'error', n: 20, shops: 1 }), 'app_wide')
  assert.equal(seriousReason({ source: 'app', kind: 'error', n: 19, shops: 1 }), null)
  assert.equal(seriousReason({ source: 'app', kind: 'api', n: 500, shops: 9 }), null)
})

test('要約は指紋と数だけ（文面・場所を残さない）', () => {
  const s = summarize([
    { fingerprint: 'abcdef0123456789ff', source: 'worker', kind: 'worker', n: 4, shops: 2, message: '秘密の文面', path: '/x' },
    { fingerprint: 'x', source: 'app', kind: 'api', n: 9, shops: 3, message: 'm' },
  ])
  assert.deepEqual(s, { n: 1, requests: 4, kinds: 2, serious: [{ fp: 'abcdef0123456789', why: 'worker', source: 'worker', kind: 'worker', n: 4, shops: 2 }] })
  assert.ok(!JSON.stringify(s).includes('秘密'))
})

test('読む: 鍵が無い・口が 404 なら読めない', async () => {
  assert.equal((await readProd({ key: '' })).ok, false)
  const r = await readProd({ key: 'k', fetchImpl: async () => ({ status: 404, ok: false }) })
  assert.match(r.why, /404/)
  const ok = await readProd({ key: 'k', fetchImpl: async () => ({ status: 200, ok: true, json: async () => ({ rows: [] }) }) })
  assert.equal(ok.ok, true)
  assert.equal(ok.n, 0)
})

test('採点: 収集が古い・要約が無い・読めなかったなら error（合格にしない）', () => {
  const now = '2026-12-14T00:00:00Z'
  const dir = mkdtempSync(join(tmpdir(), 'prod-'))
  const file = join(dir, 'p.json')
  const api = (at) => () => ({ workflow_runs: at ? [{ updated_at: at }] : [] })
  assert.equal(prodErrorsEvidence({ repo: 'o/r', api: api('2026-12-11T00:00:00Z'), now, file }).status, 'error')
  assert.equal(prodErrorsEvidence({ repo: 'o/r', api: api('2026-12-13T12:00:00Z'), now, file }).status, 'error')
  writeFileSync(file, JSON.stringify({ ok: false, why: '鍵 OPS_READ_KEY が無い' }))
  assert.equal(prodErrorsEvidence({ repo: 'o/r', api: api('2026-12-13T12:00:00Z'), now, file }).status, 'error')
  writeFileSync(file, JSON.stringify({ ok: true, n: 1, requests: 2, kinds: 3, serious: [] }))
  const e = prodErrorsEvidence({ repo: 'o/r', api: api('2026-12-13T12:00:00Z'), now, file })
  assert.equal(e.status, undefined)
  assert.equal(e.value.n, 1)
})
