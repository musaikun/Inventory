// 済んだ業務を戻す・再対応: 帯の1つめのボタンの出し分け（taskUndo.ts）と、シートの中身
import { it, expect, vi, beforeEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { askText } from '../composables/askConfirm.js'
import { toggleTask, reopenProgress } from '../composables/useTasks.js'
import { undoDoneWork } from '../composables/taskActions.js'
import { undoUse, reworkOps, reworkWord } from '../composables/taskUndo.js'
import TaskRework from './TaskRework.vue'

const { admin, can } = vi.hoisted(() => ({ admin: { value: false }, can: { value: true } }))
vi.mock('../composables/askConfirm.js', () => ({ askText: vi.fn() }))
vi.mock('../composables/taskActions.js', () => ({ undoDoneWork: vi.fn() }))
vi.mock('../composables/storeShopCode.js', () => ({ shopCode: { value: 'SHOPAA' } }))
vi.mock('../composables/useDeviceId.js', () => ({ isMeId: id => id === 'me' }))
vi.mock('../composables/useAuth.js', () => ({ isAdmin: admin, isAuthenticated: { value: true }, currentStaff: { value: { id: 'me' } } }))
vi.mock('../composables/useTasks.js', () => ({ isEvent: () => false, isAutoTask: () => false, canToggleTask: () => can.value, canUndoDone: () => can.value, toggleTask: vi.fn(), reopenProgress: vi.fn() }))

const now = () => new Date().toISOString(), before = '2026-01-05T03:00:00.000Z'
const task = over => ({ id: 't', text: '検品', assign: 'anyone', doneAt: now(), startedAt: null, createdById: 'x', ...over })
const act = vi.fn(), sheet = vi.fn()
const use = over => undoUse(task(over), act, sheet)
beforeEach(() => { admin.value = false; can.value = true; vi.clearAllMocks() })

it('自分の済み: 今日の分は押すだけで戻る（保存のあとの印が付いていても）。前の日の分も戻せる', () => {
  for (const rework of [undefined, null, 'mine']) { const u = use({ rework }); expect(u.label).toBe('済みを戻す'); u.run() }
  expect(toggleTask).toHaveBeenCalledTimes(3)
  use({ rework: 'mine', progress: 'doing' }).run()
  expect(reopenProgress).toHaveBeenCalledOnce()
  use({ rework: 'mine', doneAt: before }).run()
  expect(act).toHaveBeenCalledWith('reopen', '未完了に戻しました')
  use({ doneAt: before }).run()
  expect(undoDoneWork, '再対応の対象でない前の日の分は、理由（任意）を訊く').toHaveBeenCalledOnce()
})
it('戻せない人には「済み」とだけ出し、押せない', () => {
  can.value = false
  expect(use({})).toEqual({ label: '済み', pressed: true })
  expect(use({ rework: 'pending' })).toMatchObject({ label: '済み', sub: '再対応を依頼中' })
  expect(use({ rework: 'pending' }).run).toBeUndefined()
  expect(use({ closedAt: 'd' }).run).toBeUndefined()
})
it('ほかの人の済み: 管理者は理由を付けて戻し、ほかの人は依頼する。終了は登録した人が戻す', () => {
  const other = use({ rework: 'other' })
  expect(other.label).toBe('再対応を依頼'); other.run(); expect(sheet).toHaveBeenCalledOnce()
  use({ closedAt: 'd', createdById: 'me' }).run()
  expect(act).toHaveBeenCalledWith('revive', '元に戻しました')
  admin.value = true
  expect(use({ rework: 'other' }).label).toBe('済みを戻す')
  expect(reworkOps(task({ rework: 'pending' })).map(o => o.op)).toEqual(['adminReopen', 'settleRework'])
})
it('依頼のやり取り: 受けた人は対応する・対応不要、頼んだ人は取り消す・確認・管理者へ', () => {
  const ops = over => reworkOps(task(over)).map(o => o.op)
  expect(use({ rework: 'received' })).toMatchObject({ label: '再対応', sub: '再対応の依頼' })
  expect(ops({ rework: 'received' })).toEqual(['reopen', 'declineRework'])
  expect(ops({ rework: 'received', startedAt: undefined }), '古い Worker').toEqual(['reopen'])
  expect(ops({ rework: 'sent' })).toEqual(['withdrawRework', 'escalateRework'])
  expect(reworkWord(task({ rework: 'sent', reworkAnswer: '確認済み' }))).toBe('対応不要の回答')
})
it('シート: 理由の無い依頼は送らない。理由を訊く操作は、やめたら送らない', async () => {
  const sent = [], root = document.createElement('div')
  const show = t => { const app = createApp({ render: () => h(TaskRework, { task: t, busy: false, onRun: (...a) => sent.push(a) }) }); app.mount(root); return app }
  let app = show(task({ rework: 'other', startedAt: undefined }))
  expect(root.querySelector('input'), '古い Worker では期限を出さない').toBeNull()
  const submit = () => root.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }))
  submit(); await nextTick()
  expect(root.textContent).toContain('理由を入力してください')
  expect(sent).toEqual([])
  const area = root.querySelector('textarea'); area.value = '数を確認'; area.dispatchEvent(new Event('input')); submit()
  expect(sent).toEqual([['requestRework', '再対応を依頼しました', { reason: '数を確認' }]])
  app.unmount()
  app = show(task({ rework: 'received' }))
  ;[...root.querySelectorAll('button')].find(b => b.textContent.startsWith('対応不要')).click()
  askText.mockResolvedValueOnce(null)
  expect(await sent[1][2]()).toBeNull()
  askText.mockResolvedValueOnce('確認済み')
  expect(await sent[1][2]()).toEqual({ reason: '確認済み' })
  app.unmount()
})
