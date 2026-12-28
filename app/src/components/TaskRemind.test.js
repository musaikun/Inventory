// リマインド: 候補・日時の指定・取り消し・通知がオフのときの案内（UX-001・User 2026-12-28）
import { it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
const api = vi.hoisted(() => ({ posts: [], fail: null, list: [] }))
const push = vi.hoisted(() => ({ on: null, sub: vi.fn() }))
vi.mock('../utils/api.js', async o => ({ ...await o(), apiFetch: vi.fn(async (path, x) => {
  if (!path.endsWith('/reminders')) return {}
  if (x?.method !== 'POST') return { ok: true, reminders: api.list }
  if (api.fail) throw api.fail
  api.posts.push(JSON.parse(x.body)); return { ok: true }
}) }))
vi.mock('../composables/usePush.js', async o => { const { ref } = await import('vue'); push.on = ref(true); return { ...await o(), pushSubscribed: push.on, pushSupported: true, subscribePush: push.sub, isIosBrowserTab: () => false } })
import TaskQuick from './TaskQuick.vue'
import UndoBar from './UndoBar.vue'
import { addTask } from '../composables/useTasks.js'
import { reminderOk } from '../composables/taskFeatures.js'
import { remindChoices, whenText } from '../composables/useReminders.js'

let app, host
const done = vi.fn(), text = () => document.body.textContent
const tick = async () => { for (let i = 0; i < 8; i++) { await Promise.resolve(); await nextTick() } }
const press = async s => { vi.advanceTimersByTime(5); [...document.querySelectorAll('button')].find(b => b.textContent.includes(s)).click(); await tick() }
async function mount(t) { host = document.createElement('div'); document.body.append(host); app = createApp({ render: () => [h(TaskQuick, { task: t, onDone: done }), h(UndoBar)] }); app.mount(host); await tick() }
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(new Date(2026, 11, 28, 10, 2))
  vi.clearAllMocks(); Object.assign(api, { posts: [], fail: null, list: [] }); reminderOk.value = true; push.on.value = true
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; vi.useRealTimers() })

it('候補はこれからの日時だけ。時刻のある業務は、その30分前とその時刻が先', () => {
  const now = new Date(2026, 11, 28, 10, 2)
  const c = t => remindChoices(t, now).map(x => `${x.label} ${whenText(x.at, now)}`)
  expect(c({ date: '2026-12-28', dueTime: '15:00' })).toEqual(['30分前 今日 14:30', 'その時刻 今日 15:00', '1時間後 今日 11:05'])
  expect(c({ date: '2026-12-28', dueTime: '10:20' })).toEqual(['その時刻 今日 10:20', '1時間後 今日 11:05', '明日の朝 明日 9:00'])
  expect(c({ date: '', dueTime: null })).toEqual(['1時間後 今日 11:05', '明日の朝 明日 9:00'])
})
it('候補を押すと入り、元に戻すと消える', async () => {
  const t = addTask('2026-12-28', '発注', { mode: 'anyone' }, '15:00')
  await mount(t); await press('リマインド'); await press('30分前')
  expect(api.posts).toEqual([{ taskId: t.id, at: new Date(2026, 11, 28, 14, 30).toISOString() }])
  expect(done).toHaveBeenCalled(); expect(text()).toContain('今日 14:30にリマインドします')
  await press('元に戻す')
  expect(api.posts[1]).toEqual({ taskId: t.id, at: null })
  expect(host.querySelector('.tq-on')).toBeNull()
})
it('入っているリマインドを見せ、取り消せる。日時も指定でき、過ぎた日時は断る', async () => {
  const t = addTask('2026-12-28', '電話', { mode: 'anyone' })
  api.list = [{ taskId: t.id, at: new Date(2026, 11, 29, 9).toISOString() }]
  await mount(t); expect(host.querySelector('.tq-on').textContent).toBe('明日 9:00にリマインドします')
  await press('リマインド')
  const input = host.querySelector('input'); const set = async v => { input.value = v; input.dispatchEvent(new Event('input')); await tick(); await press('決定') }
  await set('2026-12-28T09:00'); expect(host.querySelector('[role=alert]').textContent).toContain('これから'); expect(api.posts).toEqual([])
  await press('リマインドを取り消す'); expect(api.posts).toEqual([{ taskId: t.id, at: null }])
})
it('保存できなければ理由を出す。通知がオフなら、オンにする案内を残す。未対応のサーバーでは出さない', async () => {
  const t = addTask('2026-12-28', '掃除', { mode: 'anyone' })
  api.fail = new Error('x'); push.on.value = false
  await mount(t); await press('リマインド'); await press('明日の朝')
  expect(host.querySelector('[role=alert]').textContent).not.toBe('')
  api.fail = null; await press('明日の朝')
  expect(done).not.toHaveBeenCalled(); expect(text()).toContain('この端末の通知がオフ')
  await press('通知をオンにする'); expect(push.sub).toHaveBeenCalled()
  reminderOk.value = false; await tick(); expect(text()).not.toContain('通知をオンにする')
})
