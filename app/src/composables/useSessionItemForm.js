// 棚卸・発注中の品目の登録（ItemFormModal の受け口: 足した・隠していたのを戻した・既にあった・まとめ役に申請・閉じた）と、
// 候補の選択から「新規登録」（App.vue から移した・TS-001 段階A）。開く状態 itemForm は sessionScreenState.js
import { nextTick } from 'vue'
import { useConfig } from './useConfig.js'
import { useSync, broadcastConfig, broadcastItemAddRequest } from './useSync.js'
import { searchText, itemForm, pendingGuestRequest, candidateState, pendingCandidates } from './sessionScreenState.js'
import { track } from '../utils/analytics.js'

export function useSessionItemForm({ searchInputRef, showToast, _configPayload, _walkRegister, _restartIfContinuous, openConfirm, onUnhideItem }) {
  const { config } = useConfig()
  const { isActive: syncActive, isHost: syncIsHost } = useSync()

  function _afterItemForm() {
    searchText.value = ''
  }
  function _openQtyAfterForm(n, f) {
    itemForm.value = null
    _afterItemForm()
    openConfirm(n, f?.qty ?? null, f?.unit || config.units?.[n] || '', 'search')
  }
  function onSessionItemAdded(n) {
    const f = itemForm.value
    track('item_added_walk')
    if (syncActive.value && syncIsHost.value) broadcastConfig(_configPayload())
    _openQtyAfterForm(n, f)
  }
  function onSessionItemUnhide(n) {
    const f = itemForm.value
    onUnhideItem(n)
    _openQtyAfterForm(n, f)
  }
  function onSessionItemUseExisting(n) { _openQtyAfterForm(n, itemForm.value) }
  function onSessionItemRequest({ name, unit }) {
    itemForm.value = null
    _afterItemForm()
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`
    pendingGuestRequest.value = { requestId, name }
    broadcastItemAddRequest(name, unit || '', '', requestId)
    showToast(`「${name}」の追加をまとめ役に申請しました`, 3000, 'info')
    nextTick(() => searchInputRef.value?.focus())
  }
  function onSessionItemFormClose() {
    itemForm.value = null
    _afterItemForm()
    _restartIfContinuous()
  }

  // CandidateModal から「新規登録」を選んだとき
  function onCandidateCreate() {
    const c = candidateState.value
    if (!c) return
    candidateState.value = null
    pendingCandidates.value = null
    _walkRegister(c.searchTerm, c.qty, c.unit)
  }

  return {
    onSessionItemAdded, onSessionItemUnhide, onSessionItemUseExisting, onSessionItemRequest, onSessionItemFormClose, onCandidateCreate,
  }
}
