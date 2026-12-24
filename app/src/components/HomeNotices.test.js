// ホームのお知らせ: 対応した Worker のときだけ・開くと読んだことになる・登録の失敗で中身を残す（UX-001）
import { it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
const api = vi.hoisted(() => ({ list: null, posts: [] }))
vi.mock('../utils/api.js', async o => ({ ...await o(), apiFetch: vi.fn(async (p, opt) => { if (opt?.method === 'POST') { api.posts.push(JSON.parse(opt.body).notice); return { ok: true } } return api.list }) }))
vi.mock('../composables/useAuth.js', async () => { const { ref } = await import('vue'); return { currentStaff: ref(null), isAuthenticated: ref(true) } })
let app, host
const settle = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r)); await nextTick() } }
async function mount(C, props = {}) { host = document.createElement('div'); document.body.appendChild(host); const r = ref(); app = createApp({ render: () => h(C, { ...props, ref: r }) }); app.mount(host); await settle(); return r }
beforeEach(async () => { api.posts = []; (await import('../composables/storeShopCode.js')).shopCode.value = 'SHOPAA' })
afterEach(() => { app?.unmount(); document.body.innerHTML = '' })
const N = { id: 'n1', title: '年末', body: '17時まで', by: '高木', at: '2026-12-24T03:00:00.000Z', read: false, canRemove: false }

it('古い Worker の返事（業務の一覧）では出さない', async () => {
  api.list = []
  const r = await mount((await import('./HomeNotices.vue')).default, { extra: 0 })
  expect(r.value.ready).toBe(false); expect(host.querySelector('details')).toBeNull()
})
it('読んでいない数を出し、開くと読んだ印を送る', async () => {
  api.list = { actor: 'owner', notices: [N, { ...N, id: 'n2', read: true, canRemove: true }] }
  await mount((await import('./HomeNotices.vue')).default, { extra: 1 })
  const d = host.querySelector('details')
  expect(d.querySelector('summary span').textContent).toBe('2')
  expect(d.querySelectorAll('footer button')).toHaveLength(1)
  d.open = true; await settle()
  expect(api.posts).toEqual([{ op: 'read', ids: ['n1'], actor: 'owner' }])
})
it('登録に失敗したら中身を残し、同じ id で送り直す', async () => {
  const calls = []; const send = vi.fn(async x => { calls.push(x); return calls.length > 1 })
  await mount((await import('./NoticeSheet.vue')).default, { send })
  const form = document.body.querySelector('form'), [t, b] = [form.querySelector('input'), form.querySelector('textarea')]
  expect(form.querySelector('.go').disabled).toBe(true)
  t.value = '年末'; t.dispatchEvent(new Event('input')); b.value = '17時まで'; b.dispatchEvent(new Event('input')); await settle()
  form.dispatchEvent(new Event('submit')); await settle()
  expect(form.textContent).toContain('登録できませんでした'); expect(t.value).toBe('年末')
  form.dispatchEvent(new Event('submit')); await settle()
  expect(calls[1]).toEqual(calls[0])
})
