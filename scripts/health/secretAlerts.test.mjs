import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readSecretAlerts, secretAlertsEvidence, summarizeAlerts } from './secretAlerts.mjs'

const res = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body })

test('要約は番号と種類だけ（秘密の値・場所を残さない）', () => {
  const s = summarizeAlerts([
    { number: 3, secret_type: 'github_personal_access_token', secret: '値', locations_url: 'u' },
    { number: 1, secret_type: 'aws_access_key_id', secret: '値' },
    { number: 3, secret_type: 'github_personal_access_token' },
  ])
  assert.deepEqual(s, { n: 2, alerts: [1, 3], types: { aws_access_key_id: 1, github_personal_access_token: 2 } })
  assert.ok(!JSON.stringify(s).includes('値'))
})

test('読む: 鍵が無い・404・401 は読めない（0件と読まない）', async () => {
  assert.equal((await readSecretAlerts({ token: '', repo: 'o/r' })).ok, false)
  assert.match((await readSecretAlerts({ token: 't', repo: 'o/r', fetchImpl: async () => res(404) })).why, /404/)
  assert.match((await readSecretAlerts({ token: 't', repo: 'o/r', fetchImpl: async () => res(401) })).why, /401/)
  assert.equal((await readSecretAlerts({ token: 't', repo: 'o/r', fetchImpl: async () => res(200, { message: 'x' }) })).ok, false)
})

test('読む: 開いた alert をページごとに読み、鍵は Authorization にだけ入れる', async () => {
  const seen = []
  const page1 = Array.from({ length: 100 }, (_, i) => ({ number: i + 1, secret_type: 't' }))
  const r = await readSecretAlerts({
    token: 'tok', repo: 'o/r',
    fetchImpl: async (url, init) => { seen.push({ url, auth: init.headers.Authorization }); return res(200, seen.length === 1 ? page1 : [{ number: 101, secret_type: 't' }]) },
  })
  assert.equal(r.ok, true)
  assert.equal(r.n, 101)
  assert.equal(seen.length, 2)
  assert.ok(seen.every((s) => s.url.includes('/repos/o/r/secret-scanning/alerts?state=open') && !s.url.includes('tok') && s.auth === 'Bearer tok'))
})

test('採点: file が無い・読めなかったら error。0件なら pass・あれば fail', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ssa-'))
  const file = join(dir, 'a.json')
  assert.equal(secretAlertsEvidence({ file }).status, 'error')
  writeFileSync(file, JSON.stringify({ ok: false, why: '鍵 SECRET_SCAN_READ_TOKEN が無い' }))
  assert.equal(secretAlertsEvidence({ file }).status, 'error')
  writeFileSync(file, JSON.stringify({ ok: true, at: '2026-12-22T00:00:00Z', n: 0, alerts: [], types: {} }))
  assert.deepEqual(secretAlertsEvidence({ file }), { provenance: 'read', value: { pass: true, n: 0, alerts: [], types: {}, read_at: '2026-12-22T00:00:00Z' } })
  writeFileSync(file, JSON.stringify({ ok: true, at: '2026-12-22T00:00:00Z', n: 1, alerts: [7], types: { t: 1 } }))
  assert.equal(secretAlertsEvidence({ file }).value.pass, false)
})
