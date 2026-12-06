// 画面とサーバーの約束（D-069・scripts/check-api-contract.mjs）。
// 2026-12-05 の事故（本番の画面がまだ呼ぶ申し送りの経路を、Worker から先に消した）を、
// 読み取りの部品ごとに固定する。今の画面と Worker の突き合わせも、ここで1回通す。
import { describe, expect, it } from 'vitest'
import {
  appLiteralToShape, extractAppCalls, extractWorkerRoutes, regexToShape, findMissing, collect,
} from '../../scripts/check-api-contract.mjs'

describe('画面の呼び出しを経路の形にする', () => {
  it('動く段は *、query を組み立てる式は落とす', () => {
    const src = [
      "const a = _api(`/store/${shopCode.value}/tasks${q}`)",
      "const b = fetch(`${HTTP_BASE}/room/${code}/status${qs ? `?${qs}` : ''}`)",
      "const c = _api(`/store/${code}/sessions/${sessionId}/complete?${who}`)",
      "const d = new WebSocket(`${WS_BASE}/store/${code}/feed?t=${encodeURIComponent(t)}`)",
      "const e = _api('/auth/login', { method: 'POST' })",
    ].join('\n')
    expect(extractAppCalls('x.js', src).map((c) => c.shape)).toEqual([
      '/store/*/tasks',
      '/room/*/status',
      '/store/*/sessions/*/complete',
      '/store/*/feed',
      '/auth/login',
    ])
  })

  it('API でない文字列・追えない式・前方一致の比較用は拾わない', () => {
    expect(appLiteralToShape([{ text: '/privacy' }])).toBeNull()
    expect(appLiteralToShape([{ expr: 'HTTP_BASE' }, { expr: 'path' }])).toBeNull()
    expect(appLiteralToShape([{ expr: 'base' }, { text: '/store/x' }])).toBeNull()
    expect(appLiteralToShape([{ text: '/auth/' }])).toBeNull()
    expect(appLiteralToShape([{ text: 'https://api.open-meteo.com/v1' }])).toBeNull()
  })

  it('呼び出しの行番号を返す', () => {
    const calls = extractAppCalls('y.js', "\n\nx = _api('/auth/me')")
    expect(calls).toEqual([{ file: 'y.js', line: 3, shape: '/auth/me', raw: "'/auth/me'" }])
  })
})

describe('Worker の経路を形にする', () => {
  it('正規表現の組・文字の組は *、すべてを受ける形は経路にしない', () => {
    expect(regexToShape('^\\/staff\\/(st_[0-9a-f]{16})\\/(approve|reject)$')).toBe('/staff/*/*')
    expect(regexToShape('^\\/checklists\\/([\\w-]{1,64})\\/runs\\/(\\d{4}-\\d{2}-\\d{2})\\/mark$')).toBe('/checklists/*/runs/*/mark')
    expect(regexToShape('^\\/store\\/([A-Z]{4,8})(\\/.*)?$')).toBeNull()
  })

  it('path / subpath の比較と match を読む（subpath は /store/* の下）', () => {
    const src = [
      "if (path === '/auth/login' && request.method === 'POST') {}",
      "const storeMatch = path.match(/^\\/store\\/([A-Z]{4,8})(\\/.*)?$/i)",
      "if (subpath === '' && request.method === 'GET') {}",
      "if (subpath === '/tasks') {}",
      "const m = subpath.match(/^\\/tasks\\/([\\w-]{1,64})\\/mark$/)",
    ].join('\n')
    expect(extractWorkerRoutes(src).sort()).toEqual(['/auth/login', '/store/*', '/store/*/tasks', '/store/*/tasks/*/mark'])
  })
})

describe('突き合わせ', () => {
  it('2026-12-05 の型: 画面が呼ぶ申し送りの経路が Worker に無ければ見つける', () => {
    const calls = extractAppCalls('useStore.js', [
      "a = _api(`/store/${shopCode.value}/handoffs?sinceDays=${d}`)",
      "b = _api(`/store/${shopCode.value}/tasks`)",
    ].join('\n'))
    const routes = extractWorkerRoutes("if (subpath === '/tasks') {}")
    expect(findMissing(calls, routes).map((c) => c.shape)).toEqual(['/store/*/handoffs'])
  })

  it('画面の固定の段は、Worker の動く段に合う。逆（画面が動く段・Worker が固定）は合わない', () => {
    const routes = ['/store/*/sessions/*', '/store/*/sessions/discarded']
    const calls = [{ shape: '/store/*/sessions/discarded' }, { shape: '/store/*/sessions/*' }]
    expect(findMissing(calls, routes)).toEqual([])
    expect(findMissing([{ shape: '/store/*/x' }], ['/store/*/y'])).toHaveLength(1)
  })

  it('今の画面が呼ぶ経路は、すべて今の Worker にある', () => {
    const { calls, routes, missing } = collect()
    expect(calls.length).toBeGreaterThan(30)
    expect(routes.length).toBeGreaterThan(30)
    expect(missing).toEqual([])
  })
})
