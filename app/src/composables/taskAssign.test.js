// 業務の担当を、直す・写すで黙って変えない（UX-001・UX-06）。スタッフ一覧を取れないとき・「誰でも」「未定」のとき
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { computed, ref } from 'vue'
vi.mock('./useAuth.js', async o => ({ ...await o(), can: () => true, isAdmin: { value: true }, currentStaff: { value: null } }))
import { createTaskForm, whoOfTask } from './taskFormState'
import { useTaskSubmit } from './useTaskSubmit'
import { copyTask, copyWho, sameAssign } from './taskActions.js'
import { addTask, updateProgress, aliveTasks, taskById } from './useTasks.js'
import { staffNames } from './useAuth.js'

const TANAKA = { mode: 'person', id: 's1', name: '田中' }
beforeEach(() => { staffNames.value = [] })

async function rename(t) {
  const people = computed(() => staffNames.value)
  const { f } = createTaskForm({ date: '', editTaskOf: t }, people, () => false, '2026-12-28')
  f.name.value = t.text + '（直した）'
  const s = useTaskSubmit({ f, today: '2026-12-28', whoName: ref('田中'), blocked: ref(false), repeatDays: ref(null), ruleText: ref('once'), targets: () => ({}),
    editOf: null, editEvent: null, editTaskOf: t, editOwn: null, added: () => {}, close: () => {} })
  await s.submit()
  expect(s.err.value).toBe('')
  return { f, after: taskById(t.id) }
}

describe('名前だけ直しても、担当は変わらない', () => {
  it.each([[[]], [[{ id: 's1', name: '田中' }]]])('スタッフ一覧 %j', async list => {
    staffNames.value = list
    for (const a of [{ mode: 'anyone' }, { mode: 'none' }, { mode: 'all' }, TANAKA]) {
      const { after } = await rename(addTask('2026-12-28', '発注', a))
      expect(after.text).toBe('発注（直した）')
      expect([after.assign, after.assigneeId ?? null, after.assigneeName ?? null]).toEqual([a.mode, a.id ?? null, a.name ?? null])
    }
  })
  it('「誰でも」「未定」を「全員」として開かない', () => {
    expect([{ assign: 'anyone' }, { assign: 'none' }, { assign: 'all' }, {}, { assign: 'person', assigneeId: 's1' }].map(whoOfTask)).toEqual(['anyone', 'none', 'all', 'anyone', 'p:s1'])
  })
})

it('コピーはサブタスクも写し、✓は外す', () => {
  const t = addTask('2026-12-28', '仕込み', { mode: 'anyone' }, null, { steps: [{ text: '玉ねぎ' }] })
  updateProgress(t.id, { steps: t.steps.map(s => ({ ...s, done: true })) })
  copyTask(t.id, { dates: ['2026-12-31'], who: copyWho(t) })
  const made = aliveTasks.value.find(x => x.text === '仕込み' && x.date === '2026-12-31')
  expect(made.steps.map(s => [s.text, s.done])).toEqual([['玉ねぎ', false]])
  expect(made.steps[0].id).not.toBe(t.steps[0].id)
})

it('別の日へのコピーとお気に入りも、担当をそのまま写す', () => {
  for (const a of [{ mode: 'anyone' }, { mode: 'none' }, TANAKA]) {
    const t = addTask('2026-12-28', `写す${a.mode}`, a)
    copyTask(t.id, { dates: ['2026-12-30'], who: copyWho(t) })
    const made = aliveTasks.value.find(x => x.text === t.text && x.date === '2026-12-30')
    expect([made.assign, made.assigneeId ?? null, made.assigneeName ?? null]).toEqual([a.mode, a.id ?? null, a.name ?? null])
    expect(sameAssign(t)).toEqual(a)
  }
})
