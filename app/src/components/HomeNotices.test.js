// ホームのお知らせ: 対応した Worker のときだけ・開くと読んだことになる・登録の失敗で中身を残す（UX-001）
import { it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
const api = vi.hoisted(() => ({ list: null, posts: [] }))
vi.mock('../utils/api.js', async o => ({ ...await o(), apiFetch: vi.fn(async (p, opt) => { if (opt?.method === 'POST') { api.posts.push(JSON.parse(opt.body).notice); return { ok: true } } return api.list }) }))
vi.mock('../composables/useAuth.js', async () => { const { ref } = await import('vue'); return { currentStaff: ref(null), isAuthenticated: ref(true) } })
let app, host
const settle = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r)); await nextTick() } }
async function mount(C, props = {}) { host = document.createElement('div'); document.body.appendChild(host); const r = ref(); app = createApp({ render: () => h(C, { ...props, ref: r }) }); app.mount(host); await settle(); return r }
beforeEach(async () => { api.posts = []; localStorage.clear(); (await import('../composables/storeShopCode.js')).shopCode.value = 'SHOPAA' })
afterEach(() => { app?.unmount(); document.body.innerHTML = '' })
const N = { id: 'n1', title: '年末', body: '17時まで', by: '高木', at: '2026-12-24T03:00:00.000Z', read: false, canRemove: false }

const news = async app => mount((await import('./HomeNews.vue')).default, { app })
it('古い Worker の返事（業務の一覧）では数えない', async () => {
  api.list = []
  const r = await news([])
  expect([r.value.ready, r.value.count]).toEqual([false, 0])
  r.value.show(); await settle()
  expect(host.textContent).toContain('お知らせはありません')
})
it('ベルの数は開いていない分だけ。開くと読んだ印を送り、アプリからの分は端末に覚える', async () => {
  api.list = { actor: 'owner', notices: [N, { ...N, id: 'n2', read: true, canRemove: true }] }
  const r = await news(['a1'])
  expect(r.value.count).toBe(2)
  expect(host.querySelector('.nw')).toBeNull()
  r.value.show(); await settle()
  expect(host.querySelectorAll('article')).toHaveLength(2)
  expect(host.querySelectorAll('footer button')).toHaveLength(1)
  expect(host.querySelector('article i').textContent).toBe('新')
  expect(api.posts).toEqual([{ op: 'read', ids: ['n1'], actor: 'owner' }])
  app.unmount(); host.remove()
  api.list = { actor: 'owner', notices: [] }
  expect((await news(['a1', 'a2'])).value.count, '見た分は数えず、新しい分だけ').toBe(1)
})
it('端末の戻るで閉じる', async () => {
  api.list = []
  const { consumeModalLayerBack } = await import('../composables/nav.js')
  const r = await news([])
  r.value.show(); await settle(); expect(host.querySelector('.nw')).not.toBeNull()
  consumeModalLayerBack(); await settle(); expect(host.querySelector('.nw')).toBeNull()
})
it('登録に失敗したら中身を残し、同じ id で送り直す', async () => {
  const calls = []; const send = vi.fn(async x => { calls.push(x); return calls.length > 1 })
  await mount((await import('./NoticeSheet.vue')).default, { send })
  const form = document.body.querySelector('form'), [t, b] = [form.querySelector('input'), form.querySelector('textarea')]
  expect(form.querySelector('.wf-ok').disabled).toBe(true)
  t.value = '年末'; t.dispatchEvent(new Event('input')); b.value = '17時まで'; b.dispatchEvent(new Event('input')); await settle()
  form.dispatchEvent(new Event('submit')); await settle()
  expect(form.textContent).toContain('登録できませんでした'); expect(t.value).toBe('年末')
  form.dispatchEvent(new Event('submit')); await settle()
  expect(calls[1]).toEqual(calls[0])
})
