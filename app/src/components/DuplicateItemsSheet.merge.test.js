// 重複の候補: 理由の札を出し、まとめる画面で残す方を選び、まとめた結果を返す。単位が違えば止める
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

const H = vi.hoisted(() => ({ config: null, merged: [], notDup: [] }))
vi.mock('../composables/useConfig.js', () => ({
  useConfig: () => ({
    config: H.config,
    mergeItems: (x) => { H.merged.push(x); return { ok: true, keep: x.name, undo: 'u' } },
    markNotDuplicate: (a, b) => H.notDup.push([a, b]),
  }),
  itemIdOf: n => `it_${n}`,
}))

let app = null, host = null
const tick = async () => { for (let i = 0; i < 4; i++) await nextTick() }
async function mount(props = {}) {
  const { default: Sheet } = await import('./DuplicateItemsSheet.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  const ev = []
  app = createApp({ render: () => h(Sheet, { stockOf: () => 0, baseShort: n => (n === 'トマト' ? '棚卸 12/1' : ''), unitOf: () => '個', ...props, onMerged: x => ev.push(x) }) })
  app.mount(host); await tick()
  return ev
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = ''; H.merged = []; H.notDup = [] })

describe('重複の候補', () => {
  it('コードが同じ組を出し、まとめると棚卸の記録がある方を残す', async () => {
    H.config = reactive({ order: ['トマト', 'とまと'], units: { トマト: '個', とまと: '個' }, codes: { トマト: '1', とまと: '1' }, hiddenItems: [], notDuplicates: [], prices: {}, images: {} })
    const ev = await mount()
    expect(document.querySelector('.dup-why').textContent).toBe('コード 1 が同じ')
    document.querySelector('.dup-btn.pri').click(); await tick()
    expect(document.querySelector('#dup-name').value).toBe('トマト')
    document.querySelector('.dup-acts .dup-btn.pri').click(); await tick()
    expect(H.merged).toEqual([{ keep: 'トマト', drop: 'とまと', name: 'トマト' }])
    expect(ev).toEqual([{ keep: 'トマト', drop: 'とまと', undo: 'u' }])
  })

  it('単位が違えばまとめるを押せない・別の品目で外す', async () => {
    H.config = reactive({ order: ['牛乳', 'ぎゅうにゅう'], units: { 牛乳: '本', ぎゅうにゅう: 'L' }, codes: { 牛乳: '9', ぎゅうにゅう: '9' }, hiddenItems: [], notDuplicates: [], prices: {}, images: {} })
    await mount()
    document.querySelector('.dup-btn.ghost').click(); await tick()
    expect(H.notDup).toEqual([['牛乳', 'ぎゅうにゅう']])
    document.querySelector('.dup-btn.pri').click(); await tick()
    expect(document.querySelector('.dup-warn').textContent).toContain('単位が違う')
    expect(document.querySelector('.dup-acts .dup-btn.pri').disabled).toBe(true)
  })
})
