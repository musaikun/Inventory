// 長押しのメニューの操作: 日付を変える・定期にする・削除と「元に戻す」（UX-001・User 2026-12-28）
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const cl = vi.hoisted(() => ({ save: vi.fn(), remove: vi.fn() }))
vi.mock('../composables/useChecklists.js', async o => ({ ...await o(), canEditChecklists: { value: true }, saveChecklist: cl.save, removeChecklist: cl.remove }))
vi.mock('../composables/useAuth.js', async o => ({ ...await o(), can: () => true, isAdmin: { value: true }, currentStaff: { value: null } }))
import TaskMenu from './TaskMenu.vue'
import UndoBar from './UndoBar.vue'
import { addTask, taskById, updateProgress } from '../composables/useTasks.js'
import { canMoveDay, canRepeat, moveDay, repeatChoices } from '../composables/taskActions.js'
import { useHold } from '../composables/useHold.js'

let app, host
const ev = { close: vi.fn(), edit: vi.fn(), open: vi.fn() }
const flush = async () => { for (let i = 0; i < 6; i++) { await Promise.resolve(); await nextTick() } }
const press = async label => {
  vi.advanceTimersByTime(5)
  const b = [...document.querySelectorAll('button')].find(x => [label, `→${label}`].includes(x.textContent.trim()))
  b.dispatchEvent(new Event('pointerdown', { bubbles: true })); b.click(); await flush()
}
async function mount(t) {
  host = document.createElement('div'); document.body.append(host)
  app = createApp({ render: () => [h(TaskMenu, { taskId: t.id, onClose: ev.close, onEdit: ev.edit, onOpen: ev.open }), h(UndoBar)] }); app.mount(host); await flush()
}
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(new Date(2026, 11, 28, 10)); vi.clearAllMocks(); cl.save.mockResolvedValue({ id: 'cl_1' }); cl.remove.mockResolvedValue({}) })
afterEach(() => { app?.unmount(); host?.remove(); app = null; vi.useRealTimers() })

describe('長押しのメニュー', () => {
  it('明日を押すと変わる。元に戻すと日付も時刻も戻る', async () => {
    const t = addTask('2026-12-28', 'ビールの発注', { mode: 'anyone' }, '15:00')
    await mount(t)
    await press('明日')
    expect([taskById(t.id).date, taskById(t.id).dueTime]).toEqual(['2026-12-29', '15:00'])
    expect(ev.close).toHaveBeenCalled()
    await press('元に戻す')
    expect([taskById(t.id).date, taskById(t.id).dueTime]).toEqual(['2026-12-28', '15:00'])
  })
  it('いつかの業務を明日にしたあとでも、いつかに戻せる。先の業務は今日にできる（User 2027-01-01）', async () => {
    const t = addTask('', '換気扇の掃除', { mode: 'anyone' })
    await mount(t); await press('明日')
    expect(taskById(t.id).date).toBe('2026-12-29')
    await press('いつか'); expect(taskById(t.id).date).toBe('')
    const n = addTask('2026-12-31', '棚卸の準備', { mode: 'anyone' })
    expect(moveDay(n, '2026-12-28')).toBe('')
    expect(taskById(n.id).date).toBe('2026-12-28')
  })
  it('定期にすると元の業務は残らない。元に戻すと、業務が戻って定期が消える', async () => {
    const t = addTask('2026-12-31', '棚の清掃', { mode: 'anyone' }, '09:00')
    await mount(t)
    await press('繰り返しにする')
    await press('毎週 木曜')
    expect(cl.save).toHaveBeenCalledWith(expect.objectContaining({ name: '棚の清掃', repeat: 'weekly', repeatDays: '4', startDate: '2026-12-31', dueTimes: ['09:00'], assign: 'anyone' }))
    expect(taskById(t.id).deletedAt).toBeTruthy()
    await press('元に戻す')
    expect(taskById(t.id).deletedAt).toBeNull()
    expect(cl.remove).toHaveBeenCalledWith('cl_1')
  })
  it('定期を保存できなければ、元の業務はそのままで理由を出す', async () => {
    cl.save.mockRejectedValueOnce(new Error('x'))
    const t = addTask('2026-12-28', '床の清掃', { mode: 'anyone' })
    await mount(t)
    await press('繰り返しにする'); await press('毎日')
    expect(taskById(t.id).deletedAt ?? null).toBeNull()
    expect(document.querySelector('.tq [role=alert]').textContent).not.toBe('')
    expect(ev.close).not.toHaveBeenCalled()
  })
  it('過ぎた業務は今日からの定期に。進行中・全員完了・管理者だけは定期にできない', () => {
    const past = addTask('2026-12-20', '請求書', { mode: 'anyone' })
    expect(repeatChoices(past).map(c => c.label)).toEqual(['毎日', '毎週 月曜', '毎月 28日'])
    const all = addTask('2026-12-28', '避難訓練', { mode: 'all' })
    const prog = addTask('2026-12-28', '修理', { mode: 'anyone' }, null, { progress: 'doing' })
    const secret = addTask('2026-12-28', '面談', { mode: 'anyone' }, null, { visibility: 'admins' })
    expect([all, prog, secret].map(canRepeat)).toEqual([false, false, false])
    expect([past, prog].map(canMoveDay)).toEqual([true, false])
    updateProgress(past.id, { deadline: '2026-12-28' })
    expect(moveDay(taskById(past.id), '2026-12-29')).toContain('終わる日（今日）')
    expect(taskById(past.id).date).toBe('2026-12-20')
  })
  it('削除も元に戻せる。長押しの指を離した click では何も押さない', async () => {
    const t = addTask('2026-12-28', '掲示', { mode: 'anyone' })
    await mount(t)
    vi.advanceTimersByTime(5)
    const del = [...document.querySelectorAll('.tm button')].find(b => b.textContent.includes('削除する'))
    del.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); await flush()
    expect(taskById(t.id).deletedAt ?? null).toBeNull()
    await press('削除する')
    expect(taskById(t.id).deletedAt).toBeTruthy()
    await press('元に戻す')
    expect(taskById(t.id).deletedAt).toBeNull()
  })
})
describe('行の長押し', () => {
  const e = (x = {}) => ({ isPrimary: true, button: 0, clientX: 0, clientY: 0, target: document.body, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...x })
  it('押し続けると開き、続く click を止める。動いたら開かない', () => {
    const open = vi.fn(), g = useHold(open, () => true)
    g.pointerdown(e()); g.pointermove(e({ clientY: 20 })); vi.advanceTimersByTime(600)
    expect(open).not.toHaveBeenCalled()
    g.pointerdown(e()); vi.advanceTimersByTime(460); g.contextmenu(e())
    expect(open).toHaveBeenCalledOnce()
    const c = e(); g.clickCapture(c); expect(c.stopPropagation).toHaveBeenCalled()
    const c2 = e(); g.clickCapture(c2); expect(c2.stopPropagation).not.toHaveBeenCalled()
  })
})
