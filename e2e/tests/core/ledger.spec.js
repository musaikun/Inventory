// 根幹: 記録の封（REC-001）。毎時の定期処理が変更の記録に封をし、封は記録の行から計算し直せる。中身を読めるのは管理者だけ
import { test, expect } from '@playwright/test'
import { createHash } from 'node:crypto'
import { api, newStore, newStaff, completeStocktake, WORKER } from './client.js'

const sha = s => createHash('sha256').update(s, 'utf8').digest('hex')
const line = r => JSON.stringify([r.seq, r.shop_code, r.at, r.actor_id ?? null, r.actor_name ?? null, r.target, r.target_id, r.action, r.changes_json])
const runCron = () => fetch(`${WORKER}/__scheduled?cron=${encodeURIComponent('0 * * * *')}`)

test('封は記録の行とつながり、続けて封をすると前の封の続きになる', async () => {
  const { code, token } = await newStore()
  const t = { id: 't_led' + Math.random().toString(36).slice(2, 8), date: '2026-12-03', text: '仕込み', assign: 'anyone', updatedAt: new Date().toISOString() }
  await api('POST', `/store/${code}/tasks`, { token, body: t })
  expect((await runCron()).ok).toBe(true)
  await api('POST', `/store/${code}/tasks`, { token, body: { ...t, text: '下ごしらえ', changed: ['text'], base: { text: t.text } } })
  await runCron()

  const seals = (await api('GET', `/store/${code}/ledger?from=1`, { token })).body.seals
  expect(seals.length).toBeGreaterThanOrEqual(2)
  let prev = ''
  for (const s of seals) {
    const rows = (await api('GET', `/store/${code}/ledger/${s.n}/rows`, { token })).body.rows
    expect(rows.length).toBe(s.rows)
    expect(sha(rows.map(line).join('\n'))).toBe(s.rows_hash)
    expect(s.prev_hash).toBe(prev)
    expect(sha(`${prev}\n${s.n}\n${s.upto_seq}\n${s.rows_hash}`)).toBe(s.hash)
    prev = s.hash
  }
  const latest = (await api('GET', `/store/${code}/ledger`, { token })).body.seals
  expect(latest[0].hash).toBe(prev)

  const staff = await newStaff(code, token, '田中', { groups: ['tasks'] })
  expect((await api('GET', `/store/${code}/ledger`, { token: staff.token })).body.seals[0].hash).toBe(prev)
  expect((await api('GET', `/store/${code}/ledger/1/rows`, { token: staff.token })).status).toBe(403)
})

test('棚卸の完了と入出庫が、中身の指紋と共に記録帳へ入り、封に入る（REC-001 段2）', async () => {
  const { code, token } = await newStore()
  const done = await completeStocktake(code, token, { トマト: 3 })
  expect(done.res.status).toBe(200)
  const mv = await api('POST', `/store/${code}/movements`, { token, body: { id: 'mv_' + Math.random().toString(36).slice(2, 10), date: '2026-12-03', type: 'in', lines: [{ item: 'トマト', qty: 2 }] } })
  expect(mv.status).toBe(200)
  const rows = (await api('GET', `/store/${code}/changes`, { token })).body.changes
  const complete = rows.find(r => r.target === 'session' && r.action === 'complete')
  expect(complete.changes.digest[1]).toMatch(/^[0-9a-f]{64}$/)
  expect(rows.find(r => r.target === 'movement' && r.action === 'create')).toBeTruthy()
  await runCron()
  const seal = (await api('GET', `/store/${code}/ledger`, { token })).body.seals[0]
  expect(seal.upto_seq).toBeGreaterThanOrEqual(Math.max(...rows.map(r => r.seq)))
})
