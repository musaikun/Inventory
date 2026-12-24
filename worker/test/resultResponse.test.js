// 使い回す定数の返事でも、何度返しても状態の番号が変わらない（2回目から 200 になっていた）
import { it, expect } from 'vitest'
import { resultResponse } from '../src/httpResponse.js'

it('同じ返事を2回返しても 409 のまま。元の値は変えない', async () => {
  const conflict = { _status: 409, error: 'x' }
  for (let i = 0; i < 2; i++) {
    const r = resultResponse(conflict, '', '*')
    expect(r.status).toBe(409)
    expect(await r.json()).toEqual({ error: 'x' })
  }
  expect(conflict._status).toBe(409)
  expect(await resultResponse([1], '', '*').json()).toEqual([1])
})
