// 参加者の変更履歴（composables/useMemberHistory.js）。同期と端末の口は差し替え、
// 人の ID に揃えること・同じ人の2台を1人にすること・退室した人も履歴があれば出すこと・自分の古い記録を自分と数えることを見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useConfig.js', () => ({ useConfig: () => ({ config: { units: { なす: '本' } } }) }))
vi.mock('./useSync.js', async () => {
  const { reactive, ref } = await import('vue')
  m.participants = ref([]); m.audit = reactive([])
  return { useSync: () => ({ participantList: m.participants, auditLog: m.audit }), myRecordId: () => 'me-actor' }
})
vi.mock('./useDeviceId.js', async () => {
  const { ref } = await import('vue')
  return { deviceId: 'dev-old', deviceName: m.name = ref('自分'), isMeId: (id) => id === 'me-other' }
})
const { useMemberHistory } = await import('./useMemberHistory.js')

let api, d
beforeEach(() => {
  m.participants.value = []
  m.audit.splice(0)
  d = { inputLocked: ref(false), openConfirm: vi.fn() }
  api = useMemberHistory(d)
})

describe('useMemberHistory', () => {
  it('参加者は人の ID に揃える。自分は自分の古い記録も含めて開く', () => {
    api.openMemberHistory({ id: 'devB', actorId: 'actB', name: 'B' })
    expect(api.memberHistoryTarget.value.id).toBe('actB')
    api.openMyHistory()
    const me = api.memberHistoryTarget.value
    expect(me).toMatchObject({ id: 'me-actor', name: '自分', isMe: true })
    expect(me.match({ enteredById: 'dev-old' })).toBe(true)
    expect(me.match({ enteredById: 'me-other' })).toBe(true)
    expect(me.match({ enteredBy: '自分' })).toBe(true)
    expect(me.match({ enteredById: 'x' })).toBe(false)
  })

  it('一覧: 同じ人の2台は1人（自分の端末を優先）、退室した人は履歴があれば出す、自分の古い記録は出さない', () => {
    m.participants.value = [
      { id: 'd1', actorId: 'A', name: 'A1', isMe: false },
      { id: 'd2', actorId: 'A', name: 'A2', isMe: true },
      { id: 'd3', name: 'C', isDone: true },
    ]
    m.audit.push({ enteredById: 'Z', enteredBy: '退室' }, { enteredById: 'dev-old', enteredBy: '自分' }, { enteredById: 'A' })
    expect(api.historyMembers.value).toEqual([
      { id: 'A', actorId: 'A', name: 'A2', isMe: true, isDone: undefined, present: true },
      { id: 'd3', actorId: 'd3', name: 'C', isMe: undefined, isDone: true, present: true },
      { id: 'Z', name: '退室', isMe: false, isDone: false, present: false },
    ])
  })

  it('履歴の品目から直す。入力を止めているときは開かない', () => {
    api.openMyHistory()
    api.onMemberHistoryEdit('なす')
    expect(api.memberHistoryTarget.value).toBe(null)
    expect(d.openConfirm).toHaveBeenCalledWith('なす', null, '本', 'search')
    d.inputLocked.value = true
    api.onMemberHistoryEdit('なす')
    expect(d.openConfirm).toHaveBeenCalledTimes(1)
  })
})
