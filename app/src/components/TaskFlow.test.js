// 詳細の「作業の流れ」（開始・差し戻し・対応不要）。UX-001
import { it, expect, vi, beforeEach } from 'vitest'
import { createApp, reactive, nextTick } from 'vue'
import { askText } from '../composables/askConfirm.js'
import { apiFetch } from '../utils/api.js'
import TaskFlow from './TaskFlow.vue'

const { admin } = vi.hoisted(() => ({ admin: { value: false } }))
vi.mock('../composables/askConfirm.js', () => ({ askText: vi.fn() }))
vi.mock('../utils/api.js', () => ({ apiFetch: vi.fn(async () => ({ ok: true })), ApiError: Error }))
vi.mock('../composables/storeShopCode.js', () => ({ shopCode: { value: 'SHOPAA' } }))
vi.mock('../composables/taskActions.js', () => ({ undoDoneWork: vi.fn() }))
vi.mock('../composables/useDeviceId.js', () => ({ isMeId: id => id === 'me' }))
vi.mock('../composables/useAuth.js', () => ({ isAdmin: admin, isAuthenticated: { value: true }, currentStaff: { value: { id: 'me' } } }))
vi.mock('../composables/useTasks.js', () => ({ isTaskSyncing: () => false, pullTasks: vi.fn(async () => true), isEvent: () => false, isAutoTask: () => false, canToggleTask: () => true, canUndoDone: () => true, toggleTask: vi.fn(), reopenProgress: vi.fn(), canProgress: t => t.assigneeId === 'me', updateProgress: vi.fn(), taskById: () => ({ startedAt: 's' }), isAssignedToMe: t => t.assigneeId === 'me' }))

const base = { id: 't', text: '検品', date: '2026-12-28', updatedAt: 'v1', assign: 'person', assigneeId: 'me', createdById: 'x', startedAt: null, returnedBy: null, closedAt: null, reopenReason: null }
function show(more, part) {
  const task = reactive({ ...base, ...more }), root = document.createElement('div'), app = createApp(TaskFlow, { task, canEdit: true, part })
  app.mount(root)
  const names = () => [...root.querySelectorAll('button')].map(b => b.textContent.trim())
  const press = t => [...root.querySelectorAll('button')].find(b => b.textContent.trim() === t).click()
  return { task, root, app, names, press }
}
const body = () => JSON.parse(apiFetch.mock.calls.at(-1)[1].body)
beforeEach(() => { admin.value = false; vi.clearAllMocks() })

it('古い Worker（新しい項目が無い）では何も出さない', () => {
  const { app, names } = show({ startedAt: undefined })
  expect(names()).toEqual([])
  app.unmount()
})
it('担当は開始と差し戻し。理由をやめたら送らない', async () => {
  const { app, names, press } = show()
  expect(names()).toEqual(['作業を開始', '登録した人に差し戻す'])
  askText.mockResolvedValueOnce(null)
  press('登録した人に差し戻す')
  await nextTick(); await nextTick(); await nextTick()
  expect(apiFetch).not.toHaveBeenCalled()
  await vi.waitFor(async () => { press('作業を開始'); await nextTick(); expect(apiFetch).toHaveBeenCalledOnce() })
  expect(body()).toMatchObject({ claimTaskId: 't', expectedAt: 'v1', assignmentAction: 'start' })
  app.unmount()
})
it('いつか（日付なし）の業務には「作業を開始」を出さない', () => {
  const { app, names } = show({ date: '' })
  expect(names()).toEqual(['登録した人に差し戻す'])
  app.unmount()
})
it('登録した人は対応不要で終了でき、終えると理由だけが出る（戻すのは詳細の帯）', async () => {
  const { app, task, names, press, root } = show({ createdById: 'me', assigneeId: 'y' })
  expect(names()).toEqual(['対応不要で終了'])
  askText.mockResolvedValueOnce('')
  press('対応不要で終了')
  await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledOnce())
  expect(body()).toMatchObject({ assignmentAction: 'close', reason: '' })
  Object.assign(task, { doneAt: 'd', closedAt: 'd', closeReason: '不要になった' })
  await nextTick()
  expect(root.textContent).toContain('不要になった')
  expect(names()).toEqual([])
  app.unmount()
})

it('詳細では、開始は上に、差し戻しと終了は「その他の操作」の担当と終了に分ける', () => {
  const of = part => { const x = show({ createdById: 'me' }, part), n = x.names(); x.app.unmount(); return n }
  const top = of('top'), assign = of('assign'), more = of('more')
  expect(top).toEqual(['作業を開始'])
  expect(more).toEqual(['対応不要で終了'])
  expect([...top, ...assign, ...more].sort(), '分けても操作は減らない').toEqual(of(undefined).sort())
})
it('差し戻しは担当の組にだけ出る', () => {
  for (const [part, n] of [['top', 0], ['assign', 1], ['more', 0]]) { const x = show({}, part); expect(x.names().filter(t => t === '登録した人に差し戻す'), part).toHaveLength(n); x.app.unmount() }
})

it('始めると閉じてホームへ移し、始めたあとは誰がいつからかと取り消しを出す。取り消しは対応する Worker だけ', async () => {
  const { taskStop } = await import('../composables/taskFeatures.js'), { startedId } = await import('../composables/startedWork.js'), { undoBar } = await import('../composables/undoBar.js')
  taskStop.value = true; startedId.value = ''
  const a = show()
  a.press('作業を開始')
  await vi.waitFor(() => expect(startedId.value).toBe('t'))
  expect([undoBar.value.text, !!undoBar.value.back]).toEqual(['作業を開始しました', true])
  a.app.unmount()
  const b = show({ startedAt: new Date(Date.now() - 30 * 60_000).toISOString() }, 'top')
  expect(b.root.textContent).toContain('あなたが進行中・30分前から')
  b.press('開始を取り消す'); await vi.waitFor(() => expect(body()).toMatchObject({ assignmentAction: 'stop' }))
  taskStop.value = false; await nextTick(); expect(b.names()).toEqual(['待ちにする'])
  b.app.unmount()
  const c = show({ startedAt: new Date().toISOString(), assigneeId: 'y', assigneeName: '佐藤' }, 'top')
  expect(c.root.textContent).toContain('佐藤が進行中'); c.app.unmount()
})

it('始めた業務は、何を待っているかを書くと待ちになり、同じ場所のボタンで作業に戻せる', async () => {
  const { updateProgress } = await import('../composables/useTasks.js')
  const a = show({ startedAt: new Date().toISOString() }, 'top')
  askText.mockResolvedValueOnce(null); a.press('待ちにする'); await nextTick(); await nextTick()
  expect(updateProgress).not.toHaveBeenCalled()
  askText.mockResolvedValueOnce('業者の見積もり'); a.press('待ちにする')
  await vi.waitFor(() => expect(updateProgress).toHaveBeenCalledWith('t', { waitNote: '業者の見積もり' }))
  a.task.waitNote = '業者の見積もり'; await nextTick()
  expect(a.root.textContent).toContain('待ち 業者の見積もり')
  a.press('進行中に戻す'); expect(updateProgress).toHaveBeenLastCalledWith('t', { waitNote: null }); a.app.unmount()
  const c = show({ startedAt: 's', assigneeId: 'y' }, 'top')
  expect(c.names(), '担当でも直せる人でもなければ出さない').toEqual([]); c.app.unmount()
})
