// 同期の往復時間（PERF-03・週1・関門ではない）。回帰を見つけるための数で、本番の速さではない。
// 条件を固定する: ローカルの Worker（Miniflare）・ホスト1台とゲスト1台・品目2つ・入力30回。
// 1回 = ゲストが数を送ってから、ホストにその数が届くまで。p50・p95 を .weekly/sync.json へ。
// 1つの接続は2秒に20通まで（worker/src/constants.js の WS_RATE_MAX_MSG）なので、150ms あけて送る（往復の時間には入れない）
import { test, expect } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newStore, roomSocket } from '../tests/core/client.js'

const N = 30
const OUT = join(process.cwd(), '.weekly')
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] }

test('同期の往復時間（ゲストの入力 → ホストに届く）', async () => {
  const { code, token } = await newStore('計測の店')
  const host = await roomSocket(code)
  host.send({ type: 'join', role: 'host', deviceId: 'dev-host', deviceName: 'オーナー', authToken: token })
  await host.waitFor((m) => m.type === 'joined', 'host joined')
  const sessionId = `perf-${Date.now()}`
  host.send({ type: 'session_start', sessionId, inventory: { トマト: { qty: 1, unit: '' }, なす: { qty: 1, unit: '' } }, config: { order: ['トマト', 'なす'] } })
  await host.waitFor((m) => m.type === 'session_started', 'session_started')
  const guest = await roomSocket(code)
  guest.send({ type: 'join', role: 'guest', deviceId: 'dev-guest', deviceName: '計測', joinSessionId: sessionId })
  await guest.waitFor((m) => m.type === 'joined', 'guest joined')

  const ms = []
  for (let i = 1; i <= N; i++) {
    const qty = 100 + i
    const t0 = performance.now()
    guest.send({ type: 'update', ingredient: 'トマト', qty, unit: '', enteredBy: '計測' })
    await host.waitFor((m) => m.type === 'update' && m.ingredient === 'トマト' && m.qty === qty, `update ${qty}`)
    ms.push(Math.round((performance.now() - t0) * 10) / 10)
    await new Promise((r) => setTimeout(r, 150))
  }
  host.close(); guest.close()
  mkdirSync(OUT, { recursive: true })
  const r = { at: new Date().toISOString(), n: N, p50: pct(ms, 50), p95: pct(ms, 95), max: Math.max(...ms), condition: 'local-miniflare host1 guest1 items2' }
  writeFileSync(join(OUT, 'sync.json'), JSON.stringify(r, null, 2) + '\n')
  console.log(`同期の往復時間: p50 ${r.p50}ms・p95 ${r.p95}ms（${N}回）`)
  expect(ms).toHaveLength(N)
})
