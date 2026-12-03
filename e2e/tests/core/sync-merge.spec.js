// 根幹: 店で同時に触っても、他の人の変更が黙って消えない（SYNC-1・User決定 2026-12-03）。
// 業務（やること）は「変えた項目だけ（changed）＋変える前に見ていた値（base）」を送り、サーバーが今の1件に重ねる。
// 順番はサーバーの時刻。画面を通さず API だけで確かめる。
import { test, expect } from '@playwright/test'
import { api, newStore } from './client.js'

const task = (o = {}) => ({ id: 't_sync' + Math.random().toString(36).slice(2, 8), date: '2026-12-03', text: 'ゴミ出し', assign: 'anyone', updatedAt: new Date().toISOString(), ...o })
const read = async (code, token, id) => (await api('GET', `/store/${code}/tasks`, { token })).body.find(t => t.id === id)

test('別の端末が別の項目を同時に直すと、両方残る。同じ項目は後の方を残し conflicts で知らせる', async () => {
  const { code, token } = await newStore()
  const t = task()
  expect((await api('POST', `/store/${code}/tasks`, { token, body: t })).status).toBe(200)

  // A は日付を、B は（日付の変更を知らない画面で）文面を直す
  const a = await api('POST', `/store/${code}/tasks`, { token, body: { ...t, date: '2026-12-05', changed: ['date'], base: { date: t.date } } })
  expect(a.status).toBe(200)
  const b = await api('POST', `/store/${code}/tasks`, { token, body: { ...t, text: '燃えるゴミ出し', changed: ['text'], base: { text: t.text } } })
  expect(b.status).toBe(200)
  expect(b.body.task.date).toBe('2026-12-05')
  const now = await read(code, token, t.id)
  expect([now.date, now.text]).toEqual(['2026-12-05', '燃えるゴミ出し'])

  // C は「ゴミ出し」を見たまま文面を直す → B の変更とぶつかる
  const c = await api('POST', `/store/${code}/tasks`, { token, body: { ...t, text: '粗大ゴミ出し', changed: ['text'], base: { text: t.text } } })
  expect(c.body.conflicts).toEqual(['text'])
  expect((await read(code, token, t.id)).text).toBe('粗大ゴミ出し')
})

test('古い画面からの保存で「済み」は取り消されない。端末の時計が未来でも順番はサーバーの時刻', async () => {
  const { code, token } = await newStore()
  const t = task()
  await api('POST', `/store/${code}/tasks`, { token, body: t })
  const done = await api('POST', `/store/${code}/tasks`, { token, body: { ...t, doneAt: new Date().toISOString(), changed: ['doneAt'] } })
  expect(done.status).toBe(200)
  // 済みを知らない画面から、時計の進んだ端末が日付を直す（以前は丸ごとの上書きで済みが消えた）
  const late = await api('POST', `/store/${code}/tasks`, { token, body: { ...t, doneAt: null, date: '2026-12-04', updatedAt: '2030-01-01T00:00:00.000Z', changed: ['date'] } })
  expect(late.status).toBe(403)   // 完了したものは直せない（済みはそのまま）
  const now = await read(code, token, t.id)
  expect(now.doneAt).toBeTruthy()
  expect(now.date).toBe('2026-12-03')
})

test('消されたものを直す送信は捨て、deleted で知らせる', async () => {
  const { code, token } = await newStore()
  const t = task()
  await api('POST', `/store/${code}/tasks`, { token, body: t })
  await api('POST', `/store/${code}/tasks`, { token, body: { ...t, deletedAt: new Date().toISOString(), changed: ['deletedAt'] } })
  const edit = await api('POST', `/store/${code}/tasks`, { token, body: { ...t, text: '燃えるゴミ出し', changed: ['text'], base: { text: t.text } } })
  expect(edit.status).toBe(200)
  expect(edit.body).toMatchObject({ stale: true, deleted: true })
})
