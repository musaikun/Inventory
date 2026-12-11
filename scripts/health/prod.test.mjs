// 本番を外から読むだけの証拠（collect-prod.mjs）と死活の成功率（collect-github.mjs の uptimeEvidence）。偽の fetch・API で
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { headerFindings, collectProd } from './collect-prod.mjs'
import { uptimeEvidence } from './collect-github.mjs'

const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; frame-ancestors 'none'"
const good = { 'content-security-policy': CSP, 'strict-transport-security': 'max-age=31536000', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' }

test('SEC-06: そろえば足りないもの無し。wasm-unsafe-eval は unsafe-eval と数えない', () => {
  assert.deepEqual(headerFindings(good), [])
  assert.deepEqual(headerFindings({ ...good, 'strict-transport-security': undefined }), ['strict-transport-security'])
  assert.deepEqual(headerFindings({ ...good, 'strict-transport-security': 'max-age=0' }), ['strict-transport-security'])
  assert.deepEqual(headerFindings({ ...good, 'content-security-policy': "script-src 'self' 'unsafe-eval'" }), ['csp:frame-ancestors', "csp:no-'unsafe-eval'"])
  assert.deepEqual(headerFindings({}), ['content-security-policy', 'strict-transport-security', 'x-content-type-options', 'referrer-policy'])
})

const target = { app: 'https://app.test', worker: 'https://w.test', stranger: 'https://evil.test' }
const resp = (status, headers = {}, url = '') => ({ ok: status < 400, status, url, headers: new Headers(headers) })
function fakeFetch({ leak = false, down = false, legal = 200 } = {}) {
  return async (url, init = {}) => {
    if (url === 'https://app.test/') return resp(200, good)
    if (url.startsWith('https://w.test/')) {
      if (down) return resp(404)
      const origin = init.headers.Origin
      return resp(204, origin === target.app || leak ? { 'access-control-allow-origin': origin } : {})
    }
    const page = url.split('/').pop().replace('.html', '')
    return resp(legal, {}, `https://app.test/${page}`)
  }
}
const parts = async (o) => Object.fromEntries((await collectProd({ sha: 's', now: 'n', target, fetchFn: fakeFetch(o) })).evidence.map((e) => [e.part, e]))

test('本番の読み取り: そろっていれば3つとも合格', async () => {
  const ev = await parts()
  assert.equal(ev['SEC-06.daily'].value.pass, true)
  assert.equal(ev['SEC-07.daily'].value.pass, true)
  assert.equal(ev['OBS-05.daily'].value.pass, true)
})

test('本番の読み取り: 許可外に返す → 不合格。Worker が落ちて誰にも返さない → 合格にせず検査の失敗。規約が404 → 不合格', async () => {
  assert.equal((await parts({ leak: true }))['SEC-07.daily'].value.pass, false)
  assert.equal((await parts({ down: true }))['SEC-07.daily'].status, 'error')
  const ev = (await parts({ legal: 404 }))['OBS-05.daily']
  assert.equal(ev.value.pass, false)
  assert.deepEqual(ev.value.failed, ['privacy.html:404', 'terms.html:404', 'support.html:404'])
})

test('OBS-01: 成功率は成功÷（成功＋失敗）。取り消し・来なかった回は欠測に分ける', () => {
  const runs = [...Array(9).fill('success'), 'failure', 'cancelled'].map((conclusion) => ({ conclusion }))
  const r = uptimeEvidence({ repo: 'o/r', now: '2026-12-11T00:00:00Z', api: () => ({ workflow_runs: runs }), days: 3 })
  assert.deepEqual(r.value, { v: 90, success: 9, failure: 1, missing: 2, since: '2026-12-08' })
})
