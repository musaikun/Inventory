// やることの1件の作り方・直し方の決まり（REF-001。分ける前に今の動きを留める）:
// 文面・担当・種類・見せる人・進行中・期限・備考・時刻・手順の整え方、並び順、最後に動いた日、サーバーの一覧の取り込み
import { describe, it, expect, beforeEach, vi } from 'vitest'

const H = vi.hoisted(() => ({ saved: [], hook: null, remote: [], admin: null }))
vi.mock('./useStore.js', () => ({
  loadTasksFromD1: vi.fn(async () => H.remote),
  saveTaskToD1: vi.fn(async t => { H.saved.push(t); return true }),
  setTaskResultHook: vi.fn(fn => { H.hook = fn }),
  markTaskInD1: vi.fn(), loadTaskNotesFromD1: vi.fn(), addTaskNoteToD1: vi.fn(),
}))
vi.mock('./usePush.js', () => ({ ownPushEndpoint: vi.fn(async () => null) }))
vi.mock('./useAuth.js', async (orig) => {
  const { ref } = await import('vue')
  H.admin ??= ref(true)
  return { ...(await orig()), isAdmin: H.admin }
})
let T
const flush = () => new Promise(r => setTimeout(r, 0))
const D = '2026-10-05'

beforeEach(async () => {
  localStorage.clear(); vi.resetModules(); H.saved.length = 0; H.remote = []
  if (H.admin) H.admin.value = true
  localStorage.setItem('_device_name', '高木')
  T = await import('./useTasks.js')
})

describe('作るときの整え方', () => {
  it('文面は前後の空白を落とし、200文字まで', () => {
    expect(T.addTask(D, 'あ'.repeat(250)).text).toHaveLength(T.TASK_TEXT_MAX)
    expect(T.TASK_TEXT_MAX).toBe(200)
  })
  it('担当: 知らない形は「誰でも」。特定の人は ID が無ければ「誰でも」、名前が無ければ空', () => {
    expect(T.addTask(D, 'a', { mode: 'xx' })).toMatchObject({ assign: 'anyone', assigneeId: null, assigneeName: null })
    expect(T.addTask(D, 'b', { mode: 'person' })).toMatchObject({ assign: 'anyone', assigneeId: null, assigneeName: null })
    expect(T.addTask(D, 'c', { mode: 'person', id: 'st1', name: '佐藤' })).toMatchObject({ assign: 'person', assigneeId: 'st1', assigneeName: '佐藤' })
    expect(T.addTask(D, 'd', { mode: 'person', id: 'st1' })).toMatchObject({ assigneeName: '' })
    expect(T.addTask(D, 'e', { mode: 'all', id: 'st1', name: '佐藤' })).toMatchObject({ assign: 'all', assigneeId: null, assigneeName: null })
    expect(T.addTask(D, 'f')).toMatchObject({ assign: 'anyone' })
  })
  it('種類は決まったものだけ。見せる人の「管理者だけ」は管理者が付けたときだけ', () => {
    expect(T.addTask(D, 'a', null, null, { category: 'clean' }).category).toBe('clean')
    expect(T.addTask(D, 'b', null, null, { category: 'party' }).category).toBeNull()
    expect(T.addTask(D, 'c', null, null, { visibility: 'admins' }).visibility).toBe('admins')
    expect(T.addTask(D, 'd', null, null, { visibility: 'all' }).visibility).toBeNull()
    H.admin.value = false
    expect(T.addTask(D, 'e', null, null, { visibility: 'admins' }).visibility).toBeNull()
  })
  it('進行中は決まった状態だけ（状態・待ち・手順・経過の欄を持つ）。期限は日付の形だけ', () => {
    expect(T.addTask(D, 'a', null, null, { progress: 'waiting' })).toMatchObject({ progress: 'waiting', waitNote: null, steps: [], lastNote: null })
    expect('progress' in T.addTask(D, 'b', null, null, { progress: 'later' })).toBe(false)
    expect(T.addTask(D, 'c', null, null, { deadline: '2026-10-09' }).deadline).toBe('2026-10-09')
    expect('deadline' in T.addTask(D, 'd', null, null, { deadline: '10/9' })).toBe(false)
  })
  it('備考は前後の空白を落とし、500文字まで。空なら持たない', () => {
    expect(T.addTask(D, 'a', null, null, { note: '  裏口から ' }).note).toBe('裏口から')
    expect(T.addTask(D, 'b', null, null, { note: 'x'.repeat(600) }).note).toHaveLength(T.TASK_NOTE_MAX)
    expect('note' in T.addTask(D, 'c', null, null, { note: '   ' })).toBe(false)
  })
  it('終わりの時刻は、始まりの時刻より後のときだけ', () => {
    expect(T.addTask(D, 'a', null, '10:00', { endTime: '11:30' }).endTime).toBe('11:30')
    expect(T.addTask(D, 'b', null, '10:00', { endTime: '09:00' }).endTime).toBeNull()
    expect(T.addTask(D, 'c', null, '10:00', { endTime: '10:00' }).endTime).toBeNull()
    expect(T.addTask(D, 'd', null, null, { endTime: '11:30' }).endTime).toBeNull()
    expect(T.addTask(D, 'e', null, '10:00', { endTime: '25:00' }).endTime).toBeNull()
  })
  it('手順: 文面を整えて100文字まで、空は落とし、20個まで。済みの印と ID は引き継ぐ', () => {
    const steps = [{ id: 'k', text: '  洗う ', done: 1 }, { text: '   ' }, { text: 'y'.repeat(150) }, ...Array.from({ length: 30 }, (_, i) => ({ text: `s${i}` }))]
    const t = T.addTask(D, 'a', null, null, { steps })
    expect(t.steps).toHaveLength(20)
    expect(t.steps[0]).toEqual({ id: 'k', text: '洗う', done: true })
    expect(t.steps[1].text).toHaveLength(100)
    expect(t.steps[1].done).toBe(false)
    expect(t.steps[2].id).toMatch(/^s_/)
  })
})

describe('並び順', () => {
  it('同じ時刻（時刻なしどうしも）なら追加した順', () => {
    const a = T.addTask(D, 'a', null, '09:00'); const b = T.addTask(D, 'b', null, '09:00')
    const c = T.addTask(D, 'c'); const d = T.addTask(D, 'd')
    a.createdAt = '2026-10-05T03:00:00Z'; b.createdAt = '2026-10-05T01:00:00Z'
    c.createdAt = '2026-10-05T05:00:00Z'; d.createdAt = '2026-10-05T04:00:00Z'
    expect(T.tasksOn(D).map(x => x.text)).toEqual(['b', 'a', 'd', 'c'])
  })
})

describe('最後に動いた日', () => {
  it('経過・更新・作った日のうち、いちばん新しいものからの日数', () => {
    const now = Date.parse('2026-10-20T00:00:00Z')
    expect(T.idleDays({ createdAt: '2026-10-10T00:00:00Z', updatedAt: '2026-10-15T00:00:00Z', lastNote: { at: '2026-10-18T00:00:00Z' } }, now)).toBe(2)
    expect(T.idleDays({ createdAt: '2026-10-10T00:00:00Z', updatedAt: '2026-10-15T00:00:00Z' }, now)).toBe(5)
    expect(T.idleDays({ createdAt: '2026-10-19T12:00:00Z' }, now)).toBe(0)
    expect(T.idleDays({}, now)).toBe(0)
  })
})

describe('サーバーの一覧を取り込む', () => {
  it('送り途中の変更が無ければ、同じ時刻の1件は書き換えない（同じなら何もしない）', async () => {
    const t = T.addTask(D, '点検')
    await flush()
    H.hook({ ...H.saved.at(-1), changed: undefined }, {})   // 返事を受けて送り途中でなくなる
    T.applyRemoteTasks([{ ...t, text: '別の文面' }])
    expect(t.text).toBe('点検')
  })
  it('返事の1件のうち、時刻（dueTime）も今の1件にそろえる', async () => {
    const t = T.addTask(D, '点検', null, '09:00')
    T.editTask(t.id, { text: '点検2' })
    await flush()
    const sent = H.saved.at(-1)
    H.hook(sent, { task: { ...sent, dueTime: '15:00' } })
    expect(t.dueTime).toBe('15:00')
  })
})
