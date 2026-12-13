// 参加者の変更履歴: 押した人・自分の履歴を開く・履歴から品目を直す・履歴を見られる人の一覧（App.vue から移した・TS-001 段階A）
import { ref, computed } from 'vue'
import { useConfig } from './useConfig.js'
import { useSync, myRecordId } from './useSync.js'
import { deviceId, deviceName, isMeId } from './useDeviceId.js'

export function useMemberHistory({ inputLocked, openConfirm }) {
  const { config } = useConfig()
  const { participantList, auditLog } = useSync()

  const memberHistoryTarget = ref(null)  // タップした参加者のリアルタイム変更履歴 { id, name, isMe }
  // 履歴は人の ID（actorId）で残る。参加者一覧の id は端末 ID なので、ここで人の ID に揃える
  function openMemberHistory(p) {
    if (!p) return
    memberHistoryTarget.value = p.isMe ? _myIdentity() : { ...p, id: p.actorId || p.id }
  }
  // 自分の変更履歴。以前の記録は端末 ID で残っているので、それも自分として数える
  function _isMyEntry(e) {
    if (!e.enteredById) return e.enteredBy === (deviceName.value || '名前未設定')
    return e.enteredById === myRecordId() || e.enteredById === deviceId || isMeId(e.enteredById)
  }
  function _myIdentity() { return { id: myRecordId(), name: deviceName.value || '名前未設定', isMe: true, match: _isMyEntry } }
  function openMyHistory() { memberHistoryTarget.value = _myIdentity() }
  // メンバー履歴の品目タップ → その品目の数量編集モーダルを開く
  function onMemberHistoryEdit(ingredient) {
    if (inputLocked.value || !ingredient) return
    memberHistoryTarget.value = null
    openConfirm(ingredient, null, config.units?.[ingredient] || '', 'search')
  }

  // 履歴を確認できるメンバー = 在室中の参加者 ＋ 退室済みでも履歴を1件以上持つ人
  const historyMembers = computed(() => {
    const map = new Map()
    for (const p of participantList.value) {
      const id = p.actorId || p.id
      // 同じ人が2台で入っているときは1人として出す（自分の端末を優先）
      if (map.has(id) && !p.isMe) continue
      map.set(id, { id, actorId: id, name: p.name, isMe: p.isMe, isDone: p.isDone, present: true })
    }
    for (const e of auditLog) {
      if (!e.enteredById || map.has(e.enteredById)) continue
      if (_isMyEntry(e)) continue   // 以前の端末 ID で残った自分の記録
      map.set(e.enteredById, { id: e.enteredById, name: e.enteredBy || '名前未設定', isMe: false, isDone: false, present: false })
    }
    return [...map.values()]
  })

  return { memberHistoryTarget, openMemberHistory, _isMyEntry, openMyHistory, onMemberHistoryEdit, historyMembers }
}
