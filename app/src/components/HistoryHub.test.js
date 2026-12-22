// 履歴: 棚卸・発注（破棄は24時間だけ元に戻す）・入出庫を日ごとに新しい順で。削除した業務は元に戻せる。無料プランは棚卸の件数を絞る
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const H = vi.hoisted(() => ({ sessions: [], orders: [], moves: [], snaps: {}, lim: Infinity, deleted: null, restored: [], canRestore: () => true }))
vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useAuth.js', async (orig) => ({ ...(await orig()), getSessions: vi.fn(async () => H.sessions) }))
vi.mock('../composables/useOrders.js', async (orig) => ({ ...(await orig()), useOrders: () => ({ getOrders: () => H.orders }) }))
vi.mock('../composables/useMovements.js', async (orig) => ({ ...(await orig()), useMovements: () => ({ getMovements: () => H.moves }) }))
vi.mock('../composables/useHistory.js', async (orig) => ({ ...(await orig()), useHistory: () => ({ getSnapshotBySessionId: id => H.snaps[id] ?? null }) }))
vi.mock('../utils/planLimits.js', async (orig) => ({ ...(await orig()), historyLimit: () => H.lim, isPro: () => false }))
vi.mock('../composables/useTasks.js', async (orig) => {
  const { ref: r } = await import('vue')
  H.deleted = r([])
  return { ...(await orig()), deletedTasks: H.deleted, canRestoreTask: t => H.canRestore(t), restoreTask: id => { H.restored.push(id); return {} } }
})
vi.mock('./ChangeLog.vue', () => ({ default: { render: () => null } }))
vi.mock('./DoneHistory.vue', () => ({ default: { render: () => null } }))

let app = null, host = null
const tick = async () => { for (let i = 0; i < 6; i++) await nextTick(); await new Promise(r => setTimeout(r, 0)) }
async function mount(props = {}) {
  const { default: Hub } = await import('./HistoryHub.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  const ev = []
  const on = {}
  for (const k of ['Close', 'PickDay', 'ViewSession', 'OpenUpgrade', 'Refresh', 'Restore']) on[`on${k}`] = (...a) => ev.push([k, ...a])
  app = createApp({ render: () => h(Hub, { ...props, ...on }) })
  app.mount(host); await tick()
  return ev
}
afterEach(() => {
  app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = ''
  Object.assign(H, { sessions: [], orders: [], moves: [], snaps: {}, lim: Infinity, restored: [], canRestore: () => true }); H.deleted.value = []
})
const pane = k => document.querySelector(`.hh-pane[data-k="${k}"]`)
const days = k => [...pane(k).querySelectorAll('.hh-day')].map(s => [s.getAttribute('aria-label'), s.querySelectorAll('.hh-recs > *').length])
const iso = (d, t) => new Date(`${d}T${t}:00`).toISOString()
const md = d => { const x = new Date(`${d}T00:00:00`); return `${x.getMonth() + 1}/${x.getDate()}（${'日月火水木金土'[x.getDay()]}）` }

describe('履歴', () => {
  it('開くと読み直しを頼む。棚卸・発注を日ごとに新しい順で。破棄したものは元に戻せる', async () => {
    H.sessions = [
      { id: 's1', status: 'completed', type: 'stock', startedAt: iso('2026-12-01', '10:00'), endedAt: iso('2026-12-01', '11:00') },
      { id: 's2', status: 'completed', startedAt: iso('2026-12-05', '10:00'), endedAt: iso('2026-12-05', '10:30') },
      { id: 's3', status: 'active', startedAt: iso('2026-12-06', '10:00') },
      { id: 's4', status: 'completed', type: 'order', startedAt: iso('2026-12-04', '10:00'), endedAt: iso('2026-12-04', '10:30') },
    ]
    H.orders = [{ id: 'o1', date: '2026-12-01', savedAt: iso('2026-12-01', '12:00'), lines: [{ item: 'トマト', qty: 2 }] }]
    const ev = await mount({ discarded: [{ id: 'd1', type: 'order', itemCount: 3 }, { id: null }], discardRemain: () => 'あと18時間' })
    expect(ev[0]).toEqual(['Refresh'])
    expect(days('stock')).toEqual([['破棄した棚卸・発注', 1], [md('2026-12-05'), 1], [md('2026-12-01'), 2]])
    expect(pane('stock').querySelector('.hh-gone .hh-tx').textContent).toBe('発注3品目 ・ あと18時間で消えます')
    pane('stock').querySelector('.hh-undo').click()
    expect(ev.at(-1)).toEqual(['Restore', { id: 'd1', type: 'order', itemCount: 3 }])
  })

  it('無料プランの件数を超えた棚卸は出さずに数を知らせる', async () => {
    H.lim = 1
    H.sessions = [
      { id: 's1', status: 'completed', startedAt: iso('2026-12-01', '10:00'), endedAt: iso('2026-12-01', '11:00') },
      { id: 's2', status: 'completed', startedAt: iso('2026-12-05', '10:00'), endedAt: iso('2026-12-05', '10:30') },
    ]
    await mount()
    expect(days('stock')).toEqual([[md('2026-12-05'), 1]])
    expect(pane('stock').textContent).toContain('過去 1件の棚卸は無料プランでは表示されません')
  })

  it('記録が無ければ案内。入出庫は消したものを除いて日ごと', async () => {
    H.moves = [
      { id: 'm1', type: 'in', date: '2026-12-03', savedAt: iso('2026-12-03', '09:00'), lines: [{ item: 'トマト', qty: 2 }] },
      { id: 'm2', type: 'out', date: '2026-12-03', savedAt: iso('2026-12-03', '10:00'), lines: [{ item: 'トマト', qty: 1 }] },
      { id: 'm3', type: 'in', date: '2026-12-02', savedAt: iso('2026-12-02', '09:00'), lines: [{ item: '牛乳', qty: 1 }], deletedAt: iso('2026-12-02', '10:00') },
      { id: 'm4', type: 'in', date: '2026-12-07', savedAt: iso('2026-12-07', '09:00'), lines: [{ item: '卵', qty: 1 }] },
    ]
    await mount()
    expect(pane('stock').textContent).toContain('棚卸・発注の記録はまだありません')
    expect(days('moves')).toEqual([[md('2026-12-07'), 1], [md('2026-12-03'), 2]])
  })

  it('再読み込みで開き直したタブから。削除した業務は消した日ごとに、戻せるものは元に戻す', async () => {
    H.deleted.value = [
      { id: 't1', text: '発注書を出す', date: '2026-12-10', deletedAt: iso('2026-12-11', '09:05') },
      { id: 't2', text: 'いつか片付け', date: '', deletedAt: iso('2026-12-11', '08:00') },
      { id: 't3', text: '床を磨く', date: '2026-12-09', deletedAt: iso('2026-12-09', '18:00') },
    ]
    H.canRestore = t => t.id !== 't3'
    await mount({ initialTab: 'deleted' })
    expect(days('deleted')).toEqual([[md('2026-12-11'), 2], [md('2026-12-09'), 1]])
    const rows = [...pane('deleted').querySelectorAll('.hh-gone')].map(r => [r.dataset.id, r.querySelector('small').textContent, !!r.querySelector('.hh-undo')])
    expect(rows).toEqual([
      ['t1', '12/10の業務 ・ 削除 9:05', true], ['t2', '削除 8:00', true], ['t3', '12/9の業務 ・ 削除 18:00', false],
    ])
    pane('deleted').querySelector('[data-id="t1"] .hh-undo').click(); await tick()
    expect(H.restored).toEqual(['t1'])
    expect(document.querySelector('.toast').textContent).toBe('「発注書を出す」を元に戻しました')
  })

  it('戻るで閉じる', async () => {
    const ev = await mount()
    document.querySelector('.hh-back').click()
    expect(ev.at(-1)).toEqual(['Close'])
  })
})
