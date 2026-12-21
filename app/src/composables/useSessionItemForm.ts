// 棚卸・発注中の品目の登録（ItemFormModal の受け口: 足した・隠していたのを戻した・既にあった・まとめ役に申請・閉じた）と、
// 候補の選択から「新規登録」（App.vue から移した・TS-001 段階A）。開く状態 itemForm は sessionScreenState.js
import { nextTick } from 'vue'
import { useConfig } from './useConfig.js'
import { useSync, broadcastConfig, broadcastItemAddRequest } from './useSync.js'
import { searchText, itemForm, pendingGuestRequest, candidateState, pendingCandidates } from './sessionScreenState.js'
import { track } from '../utils/analytics.js'
import { isRecord } from './configShape.js'
import type { Ref } from 'vue'

export function useSessionItemForm({ searchInputRef, showToast, _configPayload, _walkRegister, _restartIfContinuous, openConfirm, onUnhideItem }: {
  searchInputRef: Ref<unknown>,
  showToast: (msg: string, duration?: number, type?: string) => void,
  _configPayload: () => unknown,
  _walkRegister: (term: string, qty: number | null, unit: string) => void,
  _restartIfContinuous: () => void,
  openConfirm: (ingredient: string, qty: unknown, unit: unknown, source: string) => void,
  onUnhideItem: (name: string) => void,
}) {
  const { config } = useConfig()
  const { isActive: syncActive, isHost: syncIsHost } = useSync()

  function _afterItemForm(): void {
    searchText.value = ''
  }
  function _openQtyAfterForm(n: string, f: unknown): void {
    itemForm.value = null
    _afterItemForm()
    const form = isRecord(f) ? f : {}
    openConfirm(n, form['qty'] ?? null, form['unit'] || config.units?.[n] || '', 'search')
  }
  function onSessionItemAdded(n: string): void {
    const f = itemForm.value
    track('item_added_walk')
    if (syncActive.value && syncIsHost.value) broadcastConfig(_configPayload())
    _openQtyAfterForm(n, f)
  }
  function onSessionItemUnhide(n: string): void {
    const f = itemForm.value
    onUnhideItem(n)
    _openQtyAfterForm(n, f)
  }
  function onSessionItemUseExisting(n: string): void { _openQtyAfterForm(n, itemForm.value) }
  function onSessionItemRequest({ name, unit }: { name: string, unit?: string | null }): void {
    itemForm.value = null
    _afterItemForm()
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`
    pendingGuestRequest.value = { requestId, name }
    broadcastItemAddRequest(name, unit || '', '', requestId)
    showToast(`「${name}」の追加をまとめ役に申請しました`, 3000, 'info')
    nextTick(() => {
      const el = searchInputRef.value
      const focus = isRecord(el) ? el['focus'] : undefined
      if (typeof focus === 'function') focus.call(el)
    })
  }
  function onSessionItemFormClose(): void {
    itemForm.value = null
    _afterItemForm()
    _restartIfContinuous()
  }

  // CandidateModal から「新規登録」を選んだとき
  function onCandidateCreate(): void {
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
