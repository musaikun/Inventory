// スタッフを止める前の引き継ぎ（UX-001）
import { it, expect, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { apiFetch } from '../utils/api.js'
import { setRoutineOption } from '../composables/useChecklists.js'
import StaffHandoff from './StaffHandoff.vue'

const { tasks, lists } = vi.hoisted(() => ({ tasks: { value: [] }, lists: { value: [] } }))
vi.mock('../utils/api.js', () => ({ apiFetch: vi.fn(async () => ({ ok: true })) }))
vi.mock('../composables/storeShopCode.js', () => ({ shopCode: { value: 'SHOPAA' } }))
vi.mock('../composables/useTasks.js', () => ({ aliveTasks: tasks, isAutoTask: () => false, isEvent: t => t.category === 'event', isTaskSyncing: () => false, pullTasks: vi.fn(async () => true) }))
vi.mock('../composables/useChecklists.js', () => ({ checklists: lists, pullChecklists: vi.fn(async () => true), setRoutineOption: vi.fn(async () => ({})) }))
const t = (id, more = {}) => ({ id, text: id, updatedAt: 'v', assign: 'person', assigneeId: 'a', ...more })

it('担当の未完了だけを1人へまとめて送り、失敗が残ったら false', async () => {
  tasks.value = [t('t1'), t('t2'), t('done', { doneAt: 'd' }), t('other', { assigneeId: 'b' }), t('ev', { category: 'event' })]
  lists.value = [{ id: 'c1', name: '開店', repeat: 'daily', assign: 'person', assigneeId: 'a' }]
  const root = document.createElement('div'), app = createApp(StaffHandoff, { from: { id: 'a', name: 'A' }, people: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] })
  const vm = app.mount(root)
  await vi.waitFor(() => expect(root.textContent).toContain('3件'))
  await vi.waitFor(() => expect(root.textContent).not.toContain('確認しています'))
  expect([...root.querySelectorAll('option')].map(o => o.textContent)).toEqual(['あとで決める', 'B'])
  const sel = root.querySelector('select')
  sel.value = 'b'; sel.dispatchEvent(new Event('change'))
  await nextTick()
  apiFetch.mockRejectedValueOnce(new Error('409'))
  expect(await vm.run()).toBe(false)
  await nextTick()
  expect(root.textContent).toContain('3件のうち1件')
  expect(JSON.parse(apiFetch.mock.calls[1][1].body)).toEqual({ claimTaskId: 't2', expectedAt: 'v', assignmentAction: 'force', targetId: 'b' })
  expect(setRoutineOption).toHaveBeenCalledWith('c1', { assign: 'person', assigneeId: 'b', assigneeName: 'B' })
  expect(await vm.run()).toBe(true)
  app.unmount()
})
