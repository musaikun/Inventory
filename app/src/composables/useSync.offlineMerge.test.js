import { describe, it, expect } from 'vitest'
import { resolveOfflineItem } from './useSync.js'

// disc = 切断時刻。updatedAt > disc を「オフライン中に変更」とみなす。
const DISC = 1000

describe('resolveOfflineItem（オフライン再接続の品目解決）', () => {
  it('自分だけ変更（相手は未変更）→ local（再送信）', () => {
    const local  = { qty: 5, unit: '個', updatedAt: 2000 }
    const server = { qty: 5, unit: '個', updatedAt: 400 }
    expect(resolveOfflineItem(local, server, DISC)).toBe('local')
  })

  it('自分がオフラインで追加（サーバーに無い）→ local', () => {
    const local = { qty: 3, unit: '本', updatedAt: 1500 }
    expect(resolveOfflineItem(local, undefined, DISC)).toBe('local')
  })

  it('相手だけ変更（自分は未変更）→ server', () => {
    const local  = { qty: 5, unit: '個', updatedAt: 500 }
    const server = { qty: 8, unit: '個', updatedAt: 2000 }
    expect(resolveOfflineItem(local, server, DISC)).toBe('server')
  })

  it('両方が変更して値が違う → conflict', () => {
    const local  = { qty: 5, unit: '個', updatedAt: 2000 }
    const server = { qty: 8, unit: '個', updatedAt: 1500 }
    expect(resolveOfflineItem(local, server, DISC)).toBe('conflict')
  })

  it('両方が変更しても値が同じなら conflict にしない（local扱い）', () => {
    const local  = { qty: 5, unit: '個', updatedAt: 2000 }
    const server = { qty: 5, unit: '個', updatedAt: 1500 }
    expect(resolveOfflineItem(local, server, DISC)).toBe('local')
  })

  it('どちらも未変更でサーバーに値あり → server（冪等適用）', () => {
    const local  = { qty: 5, unit: '個', updatedAt: 500 }
    const server = { qty: 5, unit: '個', updatedAt: 400 }
    expect(resolveOfflineItem(local, server, DISC)).toBe('server')
  })

  it('相手が削除＆自分は未変更 → null（据え置き・誤消し防止）', () => {
    const local = { qty: 5, unit: '個', updatedAt: 500 }
    expect(resolveOfflineItem(local, undefined, DISC)).toBe(null)
  })

  it('両方に無い → null', () => {
    expect(resolveOfflineItem(undefined, undefined, DISC)).toBe(null)
  })
})

// SYNC-005: 相手が変えたかは、ルームの版（rev）で見る。時計のずれに左右されない
describe('resolveOfflineItem（版で見る）', () => {
  const DISC = 1000

  it('サーバーの時計が切断時刻より「前」に見えても、版が進んでいれば相手の変更として conflict', () => {
    const local  = { qty: 5, unit: '個', updatedAt: 2000 }
    const server = { qty: 8, unit: '個', updatedAt: 100, rev: 7 }   // 時計では「未変更」に見える
    expect(resolveOfflineItem(local, server, DISC, 6)).toBe('conflict')
  })

  it('サーバーの時計が「後」に見えても、版が進んでいなければ相手は変えていない → local', () => {
    const local  = { qty: 5, unit: '個', updatedAt: 2000 }
    const server = { qty: 8, unit: '個', updatedAt: 99999, rev: 6 }
    expect(resolveOfflineItem(local, server, DISC, 6)).toBe('local')
  })

  it('版を覚えていない（再読み込み・古い Worker）ときは時刻で比べる', () => {
    const local  = { qty: 5, unit: '個', updatedAt: 2000 }
    expect(resolveOfflineItem(local, { qty: 8, unit: '個', updatedAt: 1500, rev: 3 }, DISC, null)).toBe('conflict')
    expect(resolveOfflineItem(local, { qty: 8, unit: '個', updatedAt: 1500 }, DISC, 2)).toBe('conflict')
  })
})
