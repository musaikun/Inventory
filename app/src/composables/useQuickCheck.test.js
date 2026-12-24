// 「元に戻す」は、いつも直前に完了した業務のもの（UX-01 の回復）
import { it, expect, vi, afterEach } from 'vitest'
import { createApp } from 'vue'
const H = vi.hoisted(() => ({ list: [], toggle: null }))
vi.mock('./useTasks.js', async () => {
  const { ref } = await import('vue')
  H.list = ref([{ id: 'a', doneAt: null }])
  H.toggle = vi.fn(id => { const t = H.list.value.find(x => x.id === id); t.doneAt = t.doneAt ? null : 'now'; return true })
  return { aliveTasks: H.list, toggleTask: H.toggle, canToggleTask: () => true, isMarkedByMe: () => false, canProgress: () => false, finishProgress: vi.fn(), reopenProgress: vi.fn() }
})
let app
afterEach(() => app?.unmount())
async function setup() {
  const { useQuickCheck } = await import('./useQuickCheck.js')
  let q
  app = createApp({ setup() { q = useQuickCheck(() => {}); return () => null } }); app.mount(document.createElement('div'))
  return q
}
it('自分のみを完了し始めたら前の分は消え、保存できたらその業務の「元に戻す」になる', async () => {
  const q = await setup()
  await q.quickCheck({ key: 'a', title: '清掃', ref: { type: 'task', id: 'a' } })
  expect(q.undoOf.value.title).toBe('清掃')
  let save; const back = vi.fn()
  const p = q.checkOther('私用', () => new Promise(r => { save = r }), back)
  expect(q.undoOf.value).toBeNull()
  save(true); await p
  expect(q.undoOf.value.title).toBe('私用')
  q.undoCheck()
  expect(back).toHaveBeenCalledOnce()
  expect(H.list.value[0].doneAt).toBe('now')
  expect(q.undoOf.value).toBeNull()
})
it('保存できなければ「元に戻す」は出さない', async () => {
  const q = await setup()
  await q.checkOther('私用', async () => false, vi.fn())
  expect(q.undoOf.value).toBeNull()
})
