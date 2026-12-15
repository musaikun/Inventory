/**
 * 数量の確認（ConfirmModal）と候補の選択（CandidateModal）。App.vue から移した（TS-001 段階A）。
 * 検索・声・バーコード・表のタップから品目を1つ開き、数量（発注では在庫と発注数）を確定して記録・配信する。
 * 確定の後は次へ進む（表なら次の品目・候補なら残り・バーコードならカメラ・検索なら検索欄）。
 * 画面の状態は sessionScreenState.js、品目と在庫は useConfig・useInventory（どちらも1つ）から読む。
 * App からは、App だけが持つもの（同期の有無・表と検索欄の要素・声・記録の付け方など）を受け取る。
 */
import { ref, computed, watch, nextTick } from 'vue'
import { useConfig } from './useConfig.js'
import { useInventory } from './useInventory.js'
import { broadcastTyping, typingMap, lockedIngredients, broadcastUpdate, broadcastRemove, broadcastOrderUpdate, broadcastOrderRemove } from './useSync.js'
import { deviceName } from './useDeviceId.js'
import { effectiveLot } from '../services/lot.js'
import { track } from '../utils/analytics.js'
import { canAddItem, FREE_ITEM_LIMIT } from '../utils/planLimits.js'
import {
  sessionMode, confirmState, candidateState, pendingCandidates, searchText, searchStatus, showBarcode, orderDraft, conflictQueue,
} from './sessionScreenState.js'

// 数量の確認を開くときの中身（PDF登録済みの単位・ジャンルを優先し、ロック状態にする）
function _confirmStateFor(ingredient, qty, unit, source, opts, config, _replenishFor) {
  const configUnit     = config.units?.[ingredient]
  const configCategory = config.categories?.[ingredient]
  const isOrder = sessionMode.value === 'order'
  const draft   = orderDraft.value[ingredient]
  return {
    ingredient,
    // 入力済みの在庫は欄に入れない（入力済みとして別に出す。開いただけで「足す」に見えた・2026-10-17）
    qty:            qty,
    unit:           configUnit || unit || '',
    unitLocked:     !!configUnit,
    category:       configCategory || '',
    categoryLocked: !!configCategory,
    source,
    lotSize:        config.lotSizes?.[ingredient] ?? '',
    isNew:          !!opts.isNew,
    orderMode:      isOrder,
    orderLot:       isOrder ? effectiveLot(config.lotSizes?.[ingredient]) : 1,
    initialOrderQty: isOrder ? (draft?.orderQty ?? null) : null,
    replenish:      isOrder ? _replenishFor(ingredient) : null,
  }
}

// 入力中の知らせを7秒ごとに送り直す（開いている品目が変わったら止まる）
function _typingKeepalive(syncActive) {
  let timer = null
  function start(ingredient) {
    clearInterval(timer)
    timer = setInterval(() => {
      if (syncActive.value && confirmState.value?.ingredient === ingredient) {
        broadcastTyping(ingredient, true)
      } else {
        clearInterval(timer)
        timer = null
      }
    }, 7000)
  }
  function stop() {
    clearInterval(timer)
    timer = null
  }
  return { start, stop }
}

// 確定後の画面遷移（検索欄クリア/フォーカス・バーコード再開・候補の続き）
function _useFinishNav({ inputLocked, tapContinuous, searchInputRef, _restartIfContinuous }, typing, tap, openTableConfirm) {
  function _finishConfirmNav(source) {
    searchText.value   = ''
    searchStatus.value = ''
    if (source === 'table') {
      typing.stop()
      confirmState.value = null
      const next = tap.next
      tap.next = null
      if (tapContinuous && next && !inputLocked.value) {
        nextTick(() => openTableConfirm(next))
        return
      }
      _restartIfContinuous()
      return
    } else if (pendingCandidates.value) {
      typing.stop()
      candidateState.value = { ...pendingCandidates.value }
      pendingCandidates.value = null
      confirmState.value = null
    } else if (source === 'barcode') {
      typing.stop()
      confirmState.value = null
      showBarcode.value = true
      return
    } else {
      typing.stop()
      confirmState.value = null
      nextTick(() => searchInputRef.value?.focus())
    }
    _restartIfContinuous()
  }
  return _finishConfirmNav
}

function _useApplyConfirm({ syncActive, confirmExisting, inventoryTableRef, showToast, openUpgrade, markActivity, _localAudit }, typing) {
  const { config, addItem, setItemCategory } = useConfig()
  const { setItem } = useInventory()
  // 数量入力の保存本体。次遷移/ナビゲーションは呼び出し側で行う。
  // 戻り値: 'blocked'（競合/上限で保存せず）/ 'skipped'（数量未入力で名前のみ）/ 'saved'
  function _applyConfirm({ ingredient, qty, unit, category, isAdd, isNew }) {
    typing.stop()
    if (syncActive.value) broadcastTyping(ingredient, false)

    if (syncActive.value && (lockedIngredients.has(ingredient) || conflictQueue.value.some(c => c.ingredient === ingredient))) {
      showToast(`「${ingredient}」の競合を先に解決してください`, 2500, 'warning')
      return 'blocked'
    }

    // 新規品目: 「新規登録」ボタンが押されて初めてマスタへ追加する（誤登録を防ぐ）
    if (isNew && !config.order.includes(ingredient)) {
      if (!canAddItem(config.order.length)) {
        openUpgrade(`無料プランの上限（${FREE_ITEM_LIMIT}品目）に達しました。上限の緩和は将来提供予定です。`)
        return 'blocked'
      }
      addItem(ingredient, null, category || null, unit || null, null)
      track('item_added_walk')
    }

    // モーダルで選んだジャンルを品目マスタへ反映（ロック中＝設定済みは触らない）
    if (!confirmState.value.categoryLocked && category) setItemCategory(ingredient, category)

    const existing = confirmExisting.value

    // 数量が未入力なら記録はせず、名前だけ登録
    if (qty === null || qty === undefined) {
      if (isNew) showToast(`「${ingredient}」を登録しました`)
      return 'skipped'
    }

    const rawFinal  = isAdd && existing ? existing.qty + qty : qty
    const finalQty  = Math.round(rawFinal * 10000) / 10000
    setItem(ingredient, qty, unit, isAdd, deviceName.value || '名前未設定')
    markActivity()
    if (!syncActive.value) {
      const action = !existing ? 'new' : isAdd ? 'add' : 'overwrite'
      _localAudit(ingredient, action, isAdd ? qty : finalQty, finalQty, unit)
    }
    if (syncActive.value) broadcastUpdate(ingredient, finalQty, unit, deviceName.value || '名前未設定', isAdd && !!existing)
    showToast(isAdd ? `${ingredient} に追加しました` : `${ingredient} を更新しました`)
    // 入れた行が畳まれたグループの中に隠れたままにしない（行ができてから開く）
    nextTick(() => inventoryTableRef.value?.revealItem?.(ingredient))
    return 'saved'
  }
  return _applyConfirm
}

function _useApplyOrderConfirm({ syncActive, markActivity, _localAudit, _setOrderNone, _persistOrderDraft }) {
  const { inventory, setItem } = useInventory()
  // 発注確定: 在庫を（入力があれば）反映し、発注下書きへ集約して D1 に保存する。
  function _applyOrderConfirm({ ingredient, stock, orderQty, unit, lot, stockOnly = false }) {
    // 在庫入力があれば棚卸同様に反映（表に表示・同期）
    if (stock != null && Number.isFinite(stock)) {
      setItem(ingredient, stock, unit, false, deviceName.value || '名前未設定')
      markActivity()
      if (syncActive.value) broadcastUpdate(ingredient, stock, unit, deviceName.value || '名前未設定', false)
      else _localAudit(ingredient, inventory[ingredient] ? 'overwrite' : 'new', stock, stock, unit)
    }
    // 在庫だけを確定した（発注数に触れていない）: 発注は決めていないので下書きも「発注なし」も変えない（2026-10-17）
    if (stockOnly) return 'saved'
    // 発注下書きを更新。発注数0は「発注しない」＝下書きから外す（保留は廃止 2026-09-28）。
    // 数えた在庫は上の setItem で在庫として残る。
    const draft = { ...orderDraft.value }
    if (orderQty > 0) draft[ingredient] = { orderQty, stock: stock ?? null, unit, lot, by: deviceName.value || '' }
    else delete draft[ingredient]
    orderDraft.value = draft
    _setOrderNone(ingredient, !(orderQty > 0))
    // ルーム接続中は発注数を全端末へ同期（在庫とは別チャネル）。
    if (syncActive.value) {
      if (orderQty > 0) broadcastOrderUpdate(ingredient, orderQty, unit, lot, deviceName.value || '名前未設定')
      else              broadcastOrderRemove(ingredient)
    }
    _persistOrderDraft()
    return 'saved'
  }
  return _applyOrderConfirm
}

// 取りやめる・未入力に戻す
function _useConfirmClose({ syncActive, confirmExisting, showToast, _restartIfContinuous, _localAudit }, typing, tap) {
  const { removeItem } = useInventory()
  function onCancelConfirm() {
    typing.stop()
    tap.next = null
    const wasBarcode = confirmState.value?.source === 'barcode'
    if (syncActive.value && confirmState.value) broadcastTyping(confirmState.value.ingredient, false)
    confirmState.value = null
    pendingCandidates.value = null
    if (wasBarcode) {
      // 連続スキャン: キャンセルでもカメラに戻す（カメラを閉じればループ終了）
      showBarcode.value = true
      return
    }
    _restartIfContinuous()
  }

  // 入力済みを未入力に戻す（1個前の値に戻す機能は廃止・「未入力に戻す」に統一）
  function onConfirmRevert() {
    typing.stop()
    tap.next = null
    const ingredient = confirmState.value.ingredient
    const wasBarcode = confirmState.value?.source === 'barcode'
    if (syncActive.value) broadcastTyping(ingredient, false)
    const cur = confirmExisting.value
    removeItem(ingredient)
    if (syncActive.value) broadcastRemove(ingredient)
    else _localAudit(ingredient, 'remove', -(cur?.qty ?? 0), 0, cur?.unit ?? '')
    showToast(`「${ingredient}」を未入力に戻しました`)
    confirmState.value = null
    if (wasBarcode) { showBarcode.value = true; return }
    _restartIfContinuous()
  }
  return { onCancelConfirm, onConfirmRevert }
}

// 候補の選択
function _useCandidates({ _restartIfContinuous }, openConfirm) {
  const { registerAlias } = useConfig()
  function onCandidateSelect(canonical) {
    const { qty, unit, searchTerm, matched } = candidateState.value
    const remaining = matched.filter(c => c !== canonical)
    pendingCandidates.value = remaining.length > 0
      ? { matched: remaining, searchTerm, qty, unit }
      : null
    candidateState.value = null
    registerAlias(searchTerm, canonical)
    openConfirm(canonical, qty, unit)
  }

  function onCancelCandidate() {
    candidateState.value = null
    pendingCandidates.value = null
    _restartIfContinuous()
  }
  return { onCandidateSelect, onCancelCandidate }
}

export function useQuantityConfirm(d) {
  const {
    syncActive, inventoryTableRef, inputLocked, isListening, stopVoice, _restartIfContinuous, showToast, _replenishFor,
  } = d
  const { config } = useConfig()
  const typing = _typingKeepalive(syncActive)
  // 連続入力用の「次の品目」（開いた時点で確保する・_openTableConfirm）
  const tap = { next: null }
  const _finishConfirmNav = _useFinishNav(d, typing, tap, (item) => _openTableConfirm(item))
  const _applyConfirm = _useApplyConfirm(d, typing)
  const _applyOrderConfirm = _useApplyOrderConfirm(d)

  // ── 数量の確認 ──
  // source: 'search'（テキスト/音声）| 'table'（棚卸表タップ）
  function openConfirm(ingredient, qty, unit, source = 'search', opts = {}) {
    // TR行がfocusを持ったままだとEnterキーがTRの@keydownとModalのhandleKeydown
    // 両方に発火し、確定と同時に openConfirm(A) が再度呼ばれるバグを防ぐ
    document.activeElement?.blur()
    // 数値入力モーダル中は音声認識を止める（確定/キャンセル後に _restartIfContinuous が再開する）
    if (isListening.value) stopVoice()

    if (syncActive.value && typingMap[ingredient]) {
      const who = typingMap[ingredient].name || '他のメンバー'
      showToast(`「${ingredient}」は${who}が入力中です`, 2500, 'warning')
      return
    }
    if (conflictQueue.value.some(c => c.ingredient === ingredient) || lockedIngredients.has(ingredient)) {
      showToast(`「${ingredient}」の競合を先に解決してください`, 2500, 'warning')
      return
    }

    confirmState.value = _confirmStateFor(ingredient, qty, unit, source, opts, config, _replenishFor)
    if (syncActive.value) {
      broadcastTyping(ingredient, true)
      typing.start(ingredient)
    }
  }

  function onConfirm(payload) {
    const source = confirmState.value?.source
    const r = payload.orderMode ? _applyOrderConfirm(payload) : _applyConfirm(payload)
    if (r === 'blocked') {
      confirmState.value = null
      pendingCandidates.value = null
      _restartIfContinuous()
      return
    }
    _finishConfirmNav(source)
  }

  // 入力モーダルの左右矢印: 現在値を保存してから前/次の品目のモーダルへ移動する
  function onConfirmNavigate({ dir, ...payload }) {
    const current = confirmState.value?.ingredient
    const table   = inventoryTableRef.value
    if (!current || !table) return
    const target = dir === 'prev' ? table.getPrevVisibleItem(current) : table.getNextVisibleItem(current)
    if (!target) return   // 端: 移動しない
    // skip: 何も決めずに移る（発注で、打ちかけの数が何の数か決まっていない）
    const apply = payload.skip ? 'saved' : payload.orderMode ? _applyOrderConfirm(payload) : _applyConfirm(payload)
    if (apply === 'blocked') return   // 競合等: 現在のモーダルを維持
    confirmSlide.value = dir   // 送りは横（品目・在庫のシートと同じ・User 2026-12-05）。下から出し直さない
    _openTableConfirm(target)
  }
  const confirmSlide = ref('')   // '' | 'next' | 'prev'
  watch(() => confirmState.value?.ingredient ?? null, (v, old) => { if (!v || !old) confirmSlide.value = '' })

  const confirmCanPrev = computed(() => {
    const i = confirmState.value?.ingredient
    return !!(i && inventoryTableRef.value?.getPrevVisibleItem?.(i))
  })
  const confirmCanNext = computed(() => {
    const i = confirmState.value?.ingredient
    return !!(i && inventoryTableRef.value?.getNextVisibleItem?.(i))
  })

  // マイクなしで棚卸表から直接タップした場合（qty=null → 数量未入力で確認画面へ）
  // 連続入力用に「次の品目」を開いた時点で確保する（確定後は絞り込みで消える可能性があるため）
  function _openTableConfirm(item) {
    tap.next = inventoryTableRef.value?.getNextVisibleItem(item) || null
    openConfirm(item, null, config.units?.[item] || '', 'table')
  }
  function onTableTap(item) {
    if (inputLocked.value) return
    confirmSlide.value = ''
    _openTableConfirm(item)
  }

  const { onCancelConfirm, onConfirmRevert } = _useConfirmClose(d, typing, tap)
  const { onCandidateSelect, onCancelCandidate } = _useCandidates(d, openConfirm)

  return {
    openConfirm, _applyOrderConfirm, onConfirm, onConfirmNavigate, onCancelConfirm, onConfirmRevert, confirmSlide, confirmCanPrev, confirmCanNext,
    onCandidateSelect, onCancelCandidate, _openTableConfirm, onTableTap,
  }
}
