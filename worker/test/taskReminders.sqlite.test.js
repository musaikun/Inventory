// 業務のリマインド: 本人だけ・これからの日時だけ・時間が来たら一度だけ届く（UX-001・0070）
import { it, expect, vi, beforeEach } from 'vitest'
import { createD1 } from './d1Harness.js'
import { listReminders, saveReminder, takeDueReminders } from '../src/taskReminders.js'
import { sendDueReminders } from '../src/pushHandler.js'
import { sendWebPush } from '../src/webPush.js'
import worker from '../src/index.js'
vi.mock('../src/webPush.js', () => ({ sendWebPush: vi.fn(async () => 201) }))

const code = 'SHOPAA', a = { shopCode: code, staffId: 'a' }, owner = { shopCode: code, staffId: null, isAdmin: true }
const T0 = Date.parse('2026-12-28T06:00:00.000Z'), at = m => new Date(T0 + m * 60_000).toISOString()
let h
beforeEach(() => {
  sendWebPush.mockClear()
  h = createD1(); h.seedStore(code)
  h.sqlite.exec(`INSERT INTO staff (id,shop_code,name,role,status,created_at,updated_at) VALUES ('a','${code}','佐藤','staff','active','2026','2026')`)
  for (const [id, vis, done] of [['t1', null, null], ['t2', null, null], ['secret', 'admins', null], ['done', null, '2026-12-28']])
    h.sqlite.prepare("INSERT INTO tasks (id,shop_code,task_date,body,visibility,done_at,created_at,updated_at) VALUES (?,?,'2026-12-28',?,?,?,'2026','2026')").run(id, code, `業務${id}`, vis, done)
  for (const who of ['a', 'owner']) h.sqlite.prepare('INSERT INTO push_subscriptions (shop_code,endpoint,p256dh,auth,actor_id) VALUES (?,?,?,?,?)').run(code, `https://p.example/${who}`, 'k', 'k', who)
})
const save = (taskId, when, ctx = a) => saveReminder(h.db, code, ctx, { taskId, at: when }, T0)
const mine = async ctx => (await listReminders(h.db, code, ctx)).reminders
const env = () => ({ DB: h.db, VAPID_PUBLIC_KEY: 'k', VAPID_PRIVATE_KEY: 'k' })

it('本人の分だけ持ち、入れ直すと1件のまま。取り消せる', async () => {
  expect(await save('t1', at(30))).toEqual({ ok: true, at: at(30) })
  await save('t1', at(60))
  expect(await mine(a)).toEqual([{ taskId: 't1', at: at(60) }])
  expect(await mine(owner)).toEqual([])
  await save('t1', null, owner)
  expect(await mine(a), '他の人からは消せない').toHaveLength(1)
  await save('t1', null)
  expect(await mine(a)).toEqual([])
})
it('過ぎた日時・遠すぎる日時・終えた業務・見えない業務・他店は断る', async () => {
  for (const [id, when] of [['t1', at(0)], ['t1', at(-1)], ['t1', '明日'], ['t1', undefined], ['t1', at(401 * 1440)]]) expect((await save(id, when))._status, String(when)).toBe(400)
  for (const id of ['done', 'secret', 'none']) expect((await save(id, at(5)))._status, id).toBe(409)
  expect((await save('secret', at(5), owner)).ok).toBe(true)
  expect((await save('t1', at(5), { ...a, shopCode: 'SHOPBB' }))._status).toBe(403)
  expect((await save('t1', at(5), null))._status).toBe(403)
})
it('時間が来たら本人の端末にだけ、一度だけ届く', async () => {
  await save('t1', at(10)); await save('t2', at(11))
  expect(await sendDueReminders(env(), T0 + 9 * 60_000)).toBe(0)
  expect(await sendDueReminders(env(), T0 + 10 * 60_000)).toBe(1)
  expect(await sendDueReminders(env(), T0 + 10 * 60_000)).toBe(0)
  expect(sendWebPush).toHaveBeenCalledOnce()
  const sent = JSON.stringify(sendWebPush.mock.calls[0])
  expect(sent).toContain('https://p.example/a'); expect(sent).toContain('リマインド：業務t1')
  expect(await mine(a)).toEqual([{ taskId: 't2', at: at(11) }])
})
it('あとで終えた・見えなくなった業務、停止した人、止まっていて古くなったものは届けない', async () => {
  await save('t1', at(1)); h.sqlite.exec("UPDATE tasks SET done_at='x' WHERE id='t1'")
  await save('t2', at(1)); h.sqlite.exec("UPDATE tasks SET visibility='admins' WHERE id='t2'")
  expect(await takeDueReminders(h.db, T0 + 60_000)).toEqual([])
  h.sqlite.exec("UPDATE tasks SET visibility=NULL WHERE id='t2'"); await save('t2', at(1)); h.sqlite.exec("UPDATE staff SET status='stopped'")
  expect(await takeDueReminders(h.db, T0 + 60_000)).toEqual([])
  h.sqlite.exec("UPDATE staff SET status='active'"); await save('t2', at(1))
  expect(await takeDueReminders(h.db, T0 + 13 * 3600_000)).toEqual([])
  expect(await mine(a)).toEqual([])
})
it('送る準備が無い環境では取り出さない。毎分の cron はリマインドだけを動かす', async () => {
  await save('t1', at(1))
  expect(await sendDueReminders({ DB: h.db }, T0 + 60_000)).toBe(0)
  expect(await mine(a)).toHaveLength(1)
  h.sqlite.prepare('UPDATE task_reminders SET at=?').run(new Date(Date.now() - 60_000).toISOString())
  const jobs = []
  await worker.scheduled({ cron: '* * * * *' }, env(), { waitUntil: p => jobs.push(p) })
  await Promise.all(jobs)
  expect(jobs).toHaveLength(1)
  expect(sendWebPush).toHaveBeenCalledOnce()
})
it('毎分の読みは時刻の索引だけを使う', () => {
  const p = h.sqlite.prepare('EXPLAIN QUERY PLAN SELECT rowid FROM task_reminders WHERE at<=? ORDER BY at LIMIT 50').all('x').map(r => r.detail).join(' ')
  expect(p).toContain('idx_task_reminders_at'); expect(p).not.toContain('SCAN')
})

it('自分のみの業務にも入れられる。本人の分だけで、済んだ日・済んだ業務・停止した人には届けない', async () => {
  const own = (id, repeat, done = '{}') => h.sqlite.prepare("INSERT INTO personal_tasks (shop_code,actor_id,id,body,start_day,frequency,completed_json,updated_at) VALUES (?,'a',?,?,'2026-12-28',?,?,'2026')").run(code, id, `私用${id}`, repeat, done)
  own('p1', 'once'); own('p2', 'daily'); own('p3', 'once', '{"2026-12-28":true}')
  expect((await save('p1', at(1))).ok).toBe(true); expect((await save('p2', at(1))).ok).toBe(true)
  expect((await save('p3', at(1)))._status).toBe(409)
  expect((await save('p1', at(1), owner))._status).toBe(409)
  h.sqlite.exec(`UPDATE personal_tasks SET completed_json='{"2026-12-28":true}' WHERE id='p2'`)
  expect((await takeDueReminders(h.db, T0 + 60_000)).map(x => [x.actor, x.text])).toEqual([['a', '私用p1']])
  await save('p2', at(1440)); expect(await takeDueReminders(h.db, T0 + 1440 * 60_000), '次の日の分は届く').toHaveLength(1)
  await save('p1', at(1)); h.sqlite.exec("UPDATE staff SET status='stopped'")
  expect(await takeDueReminders(h.db, T0 + 60_000)).toEqual([])
})
