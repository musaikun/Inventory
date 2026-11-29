// 根幹: 記録の信頼性（消えない・あとから書き換えられない）。画面を通さず API だけで確かめる。
// 守るもの: 完了の確定は最初の1要求だけ（session_completions・migration 0016）、完了した棚卸は書き換え・破棄できない、
// 同じ日の2回が別々に残る（F-001・migration 0012）、別の端末からも同じ記録が読める。
import { test, expect } from '@playwright/test'
import { api, newStore, completeStocktake, completeBodyFor } from './client.js'

test('完了した棚卸は、同じ内容の再送だけが通り、内容を変えた再送・書き換え・破棄は断られる', async () => {
  const { code, token } = await newStore()
  const { sessionId, completeBody, res } = await completeStocktake(code, token, { トマト: 7, なす: 2 })
  expect(res.status).toBe(200)
  expect(res.body.itemCount).toBe(2)

  // 同じ内容の再送（応答が届かなかった端末の送り直し）は、同じ結果を返すだけ
  const again = await api('POST', `/store/${code}/sessions/${sessionId}/complete`, { token, body: completeBody })
  expect(again.status).toBe(200)
  expect(again.body.replay).toBe(true)

  // 数を変えた再送は確定済みとして断る（あとから書き換えられない）
  const changed = completeBodyFor(sessionId, { トマト: 70, なす: 2 }, completeBody.takenAt)
  const conflict = await api('POST', `/store/${code}/sessions/${sessionId}/complete`, { token, body: changed })
  expect(conflict.status).toBe(409)

  // 状態の巻き戻し・破棄もできない
  expect((await api('PUT', `/store/${code}/sessions/${sessionId}`, { token, body: { status: 'active' } })).status).toBe(409)
  expect((await api('DELETE', `/store/${code}/sessions/${sessionId}`, { token, body: {} })).status).toBe(409)

  // 記録は最初の内容のまま
  const lines = await api('GET', `/store/${code}/sessions/${sessionId}/lines`, { token })
  expect(lines.status).toBe(200)
  const qty = Object.fromEntries(lines.body.lines.map((l) => [l.item, l.qty]))
  expect(qty).toEqual({ トマト: 7, なす: 2 })
})

test('同じ日に2回完了しても、2回分が別々に残る', async () => {
  const { code, token } = await newStore()
  const first = await completeStocktake(code, token, { トマト: 7 })
  const second = await completeStocktake(code, token, { トマト: 3 })
  expect(first.res.status).toBe(200)
  expect(second.res.status).toBe(200)

  const hist = await api('GET', `/store/${code}/history`, { token })
  expect(hist.status).toBe(200)
  const bySession = Object.fromEntries(hist.body.map((s) => [s.sessionId, s.items.find((i) => i.item === 'トマト')?.qty]))
  expect(bySession).toEqual({ [first.sessionId]: 7, [second.sessionId]: 3 })
})

test('進行中の棚卸は破棄でき、24時間は元に戻せる（完了したものとは違う）', async () => {
  const { code, token } = await newStore()
  const s = await api('POST', `/store/${code}/sessions`, { token, body: { type: 'stock' } })
  const del = await api('DELETE', `/store/${code}/sessions/${s.body.id}`, { token, body: { draft: { トマト: { qty: 5 } } } })
  expect(del.status).toBe(200)
  const discarded = await api('GET', `/store/${code}/sessions/discarded`, { token })
  expect(JSON.stringify(discarded.body)).toContain(s.body.id)
  const back = await api('POST', `/store/${code}/sessions/${s.body.id}/restore`, { token, body: {} })
  expect(back.status).toBe(200)
})
