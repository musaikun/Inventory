// 同じブラウザの2つのタブ。タブ = モジュールを読み直した別の実体で、localStorage だけを共有する
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { mergeQueuedInventory } from './inventoryTabs.js'

async function openTab(session = 's1') {
  vi.resetModules()
  const m = await import('./useInventory.js')
  m.setOpenSession(() => session)
  return { ...m, ...m.useInventory() }
}
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEYS.inventory))
const tick = () => new Promise(r => setTimeout(r, 3))
beforeEach(() => localStorage.clear())

describe('同じ棚卸を開いた2つのタブの在庫', () => {
  it('後から書いたタブが、別のタブの入力を消さない（知らせが届く前でも）', async () => {
    const a = await openTab(), b = await openTab()
    a.setItem('なす', 4, '本')
    b.setItem('トマト', 9, '個')
    expect(Object.keys(stored().data).sort()).toEqual(['なす', 'トマト'].sort())
    expect(b.inventory['なす'].qty).toBe(4)
    expect(b.inventory['なす'].localEntry).toBeUndefined()
  })

  it('自分の入力が相手のタブを回って戻っても「このタブで入れた」印は残る', async () => {
    const a = await openTab(), b = await openTab()
    a.setItem('なす', 4, '本')
    b.applyRemoteUpdate('なす', 4, '本', '', Date.now() + 50)   // ルームが受けた時刻で当たる
    a.absorbOtherTab()
    expect(a.inventory['なす'].localEntry).toBe(true)
    b.applyRemoteUpdate('なす', 6, '本', '', Date.now() + 100)
    a.absorbOtherTab()
    expect(a.inventory['なす'].qty).toBe(6)
    expect(a.inventory['なす'].localEntry).toBeUndefined()
  })

  it('同じ品目は新しい方。未入力に戻したものは生き返らない', async () => {
    const a = await openTab(), b = await openTab()
    a.setItem('なす', 1, '本'); b.absorbOtherTab()
    await tick()
    b.setItem('なす', 5, '本'); a.absorbOtherTab()
    expect(a.inventory['なす'].qty).toBe(5)
    await tick()
    a.removeItem('なす'); b.absorbOtherTab()
    expect(b.inventory['なす']).toBeUndefined()
    b.setItem('トマト', 1, '個')
    expect(stored().data['なす']).toBeUndefined()
  })

  it('「あとで数える」と備考も届く。外した印は戻らない', async () => {
    const a = await openTab(), b = await openTab()
    a.setRecountFlag('なす', true, 'A'); a.applyNote('なす', '奥に1箱', 'A'); b.absorbOtherTab()
    expect(b.recountFlags['なす']).toBeTruthy()
    expect(b.itemNotes['なす'].text).toBe('奥に1箱')
    b.setRecountFlag('なす', false); a.absorbOtherTab()
    expect(a.recountFlags['なす']).toBeUndefined()
  })

  it('同時に書いて片方の書き込みが消えても、知らせを受けた方が書き直す', async () => {
    const a = await openTab(), b = await openTab()
    a.setItem('なす', 4, '本')
    const fromA = localStorage.getItem(STORAGE_KEYS.inventory)
    localStorage.clear()                       // b は a の書き込みを見ずに書いた
    b.setItem('トマト', 9, '個')
    b.absorbOtherTab(fromA)
    expect(Object.keys(stored().data)).toHaveLength(2)
    a.absorbOtherTab()
    const settled = localStorage.getItem(STORAGE_KEYS.inventory)
    b.absorbOtherTab()
    expect(localStorage.getItem(STORAGE_KEYS.inventory), '揃ったら書き直し合わない').toBe(settled)
  })

  it('別の棚卸・始め直し・完了は取り込まない', async () => {
    const a = await openTab('s1'), b = await openTab('s2')
    a.setItem('なす', 4, '本'); b.absorbOtherTab()
    expect(b.inventory['なす']).toBeUndefined()
    const c = await openTab('s1')
    c.setItem('トマト', 9, '個')
    a.reset(); c.absorbOtherTab()
    expect(c.inventory['トマト'].qty).toBe(9)
    a.setItem('にら', 1, '束'); a.completeSession(); c.absorbOtherTab()
    expect(c.inventory['にら']).toBeUndefined()
  })
})

describe('送れていない保存の控え', () => {
  async function openQueue() {
    vi.resetModules()
    const { shopCode } = await import('./storeShopCode.js')
    shopCode.value = 'ABCDEF'
    return import('./storeQueue.js')
  }
  const keys = () => (JSON.parse(localStorage.getItem(STORAGE_KEYS.pendingSaves))?.items ?? []).map(i => i.resourceId).sort()

  it('別のタブの控えを消さない。起動したタブが引き取り、送れたら残さない', async () => {
    const a = await openQueue(), b = await openQueue()
    a.enqueue('movement', 'ABCDEF', 'm1', 1, { id: 'm1' }); a.persistPending()
    b.enqueue('movement', 'ABCDEF', 'm2', 1, { id: 'm2' }); b.persistPending()
    expect(keys()).toEqual(['m1', 'm2'])
    b.ack('movement', 'ABCDEF', 'm2', 1); b.persistPending()
    expect(keys()).toEqual(['m1'])
    localStorage.setItem(STORAGE_KEYS.shopCode, 'ABCDEF')
    const c = await openQueue()
    expect([...c.queue.values()].map(e => e.resourceId)).toEqual(['m1'])
    c.ack('movement', 'ABCDEF', 'm1', 1); c.persistPending()
    expect(localStorage.getItem(STORAGE_KEYS.pendingSaves)).toBeNull()
  })

  it('同じ棚卸の在庫は品目ごとに1つにし、違う棚卸なら新しい方だけにする', () => {
    const older = { sessionId: 's1', inventory: { なす: { qty: 4, updatedAt: 5 }, にら: { qty: 1, updatedAt: 1 } }, savedAt: 5 }
    const newer = { sessionId: 's1', inventory: { トマト: { qty: 9, updatedAt: 6 } }, removedAt: { にら: 3 }, savedAt: 6 }
    expect(mergeQueuedInventory(older, newer)).toMatchObject({
      inventory: { トマト: { qty: 9 }, なす: { qty: 4 } }, removedAt: { にら: 3 }, savedAt: 6 })
    expect(mergeQueuedInventory(older, newer).inventory['にら']).toBeUndefined()
    expect(mergeQueuedInventory(older, { ...newer, sessionId: 's2' }).inventory['なす']).toBeUndefined()
  })
})
