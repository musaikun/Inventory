/**
 * ルームからの知らせと競合（同期の受け手のうち、画面の片付けを伴わないもの）。App.vue から移した（TS-001 段階A）。
 * 完了の報告・チャット・参加と退出・他の人の更新・端末名の重なりを知らせ、同時入力の競合を解決し、
 * ゲストからの品目の追加の願いを受ける（ゲストは承認されたら数量を入れる入口を出す）。解散・退出・完了の通知は画面と棚卸を片付けるので App に残す。
 */
import { ref, type Ref } from 'vue'
import { useConfig } from './useConfig.js'
import { useInventory } from './useInventory.js'
import {
  setDoneCallback, setMessageCallback, setParticipantJoinCallback, setParticipantLeaveCallback,
  setConflictCallback, setConflictQueueCallback, setConflictNotifyCallback, setNameTakenCallback, setRemoteUpdateCallback,
  setItemAddRequestCallback, setItemAddResponseCallback,
  broadcastConfig, broadcastItemAddResponse, dismissItemAddRequest, broadcastUpdate, broadcastMessage, dismissConflict,
} from './useSync.js'
import { deviceName, setDeviceName } from './useDeviceId.js'
import { conflictQueue, pendingGuestRequest } from './sessionScreenState.js'
import { isRecord } from './configShape.js'
import type { ItemAddRequest } from './sessionScreenContext.js'

type ShowToast = (msg: string, duration?: number, type?: string) => void
interface NoticeDeps {
  syncIsHost: Readonly<Ref<boolean>>
  showToast: ShowToast
  showChat: Readonly<Ref<boolean>>
  showChatNotif: (text: string, senderName?: string) => void
  markActivity: () => void
}
interface RoomNoticeDeps extends NoticeDeps {
  syncActive: Readonly<Ref<boolean>>
  _localAudit: (ingredient: string, action: string, delta: unknown, totalQty: unknown, unit: unknown) => void
  openConfirm: (ingredient: string, qty: null, unit: unknown, source: string) => void
}
// ルームから届く値は unknown。文に入れるときは文字にする（null・undefined は空）
const _text = (v: unknown): string => (v == null ? '' : String(v))
const _rec = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {})

// 知らせの受け手（トースト・チャットの知らせ・競合の行列・端末名の重なり）。在庫と品目は変えない
function _registerToastNotices({ syncIsHost, showToast, showChat, showChatNotif, markActivity }: NoticeDeps): void {
  setDoneCallback((name, isFinal) => {
    const msg = isFinal
      ? `棚卸が締められました。入力を終了してください。`
      : `${_text(name)} が棚卸完了を報告しました ✓`
    showChatNotif(msg)
  })
  setMessageCallback((msgObj) => {
    const m = _rec(msgObj)
    if (!showChat.value) showChatNotif(_text(m.text), _text(m.senderName))
  })

  setParticipantJoinCallback((name) => showToast(`${_text(name)} が参加しました`, 3000, 'join'))
  setParticipantLeaveCallback((name) => showToast(`${_text(name)} が退出しました`, 3000, 'leave'))

  // 競合チャット投稿: ホストのみ・同一品目5秒以内は重複投稿しない
  const _conflictPostedAt = new Map<string, number>()
  function _postConflictToChat(ingredient: string): void {
    if (!syncIsHost.value) return
    const last = _conflictPostedAt.get(ingredient) ?? 0
    if (Date.now() - last < 5000) return
    _conflictPostedAt.set(ingredient, Date.now())
    broadcastMessage(`「${ingredient}」で同時入力が発生しました`)
  }

  setConflictCallback((ingredient, remoteQty, remoteUnit, remoteBy, local) => {
    const who = _text(remoteBy) || '他のメンバー', mine = _rec(local)
    showToast(`${who}: 「${_text(ingredient)}」${_text(remoteQty)}${_text(remoteUnit)}に更新（あなた: ${_text(mine.qty)}${_text(mine.unit)}）`, 5000, 'warning')
  })

  // 同時入力（3秒以内）競合: キュー（conflictQueue・sessionScreenState.js）を解決モーダルへ
  setConflictQueueCallback((q) => { conflictQueue.value = q })

  // ホスト側: ゲストからの競合通知をポップアップ＋チャットで通知
  setConflictNotifyCallback((ingredient) => {
    _postConflictToChat(_text(ingredient))
  })

  setNameTakenCallback((prevName) => {
    setDeviceName(prevName)
    showToast('この端末名は既に使用されています', 4000, 'warning')
  })
  setRemoteUpdateCallback((ingredient, qty, unit, by) => {
    markActivity()   // 他端末の操作もルームの稼働とみなす（誰かが動いていれば一時停止しない）
    const who = _text(by) || '他のメンバー'
    const msg  = qty === null
      ? `${who}: 「${_text(ingredient)}」を削除`
      : `${who}: 「${_text(ingredient)}」${_text(qty)}${_text(unit)}`
    showToast(msg, 2800, 'update')
  })

  // ゲスト→ホスト 品目追加申請フロー
  setItemAddRequestCallback((req) => {
    // ホスト側: ゲストからの申請を受信（pendingItemRequests に自動追加済み）
    showToast(`${_text(req.fromDeviceName)} が「${_text(req.name)}」の追加を申請`, 5000, 'info')
  })
}

export function useRoomNotices({ syncActive, syncIsHost, showToast, showChat, showChatNotif, markActivity, _localAudit, openConfirm }: RoomNoticeDeps) {
  const { config, addItem, serializeConfigData } = useConfig()
  const { setItem } = useInventory()
  const _configPayload = () => serializeConfigData()

  _registerToastNotices({ syncIsHost, showToast, showChat, showChatNotif, markActivity })


  function approveItemAdd(req: ItemAddRequest): void {
    addItem(req.name, null, null, req.unit || null, req.code || null)
    broadcastConfig(_configPayload())
    broadcastItemAddResponse(req.requestId, true, req.name)
    dismissItemAddRequest(req.requestId)
    showToast(`「${req.name}」を品目に追加しました`, 2500, 'success')
  }

  function rejectItemAdd(req: ItemAddRequest): void {
    broadcastItemAddResponse(req.requestId, false, req.name)
    dismissItemAddRequest(req.requestId)
    showToast(`「${req.name}」の追加を拒否しました`, 2000, 'default')
  }

  // 競合の行（syncConflicts の ConflictEntry）。画面から渡るので形は確かめる
  function onResolveConflict(c: Record<string, unknown>, resolution: string): void {
    const local = _rec(c.local), item = _text(c.ingredient)
    const qty  = resolution === 'sum'    ? Math.round((Number(local.qty) + Number(c.remoteQty)) * 10000) / 10000
               : resolution === 'mine'   ? Number(local.qty)
               :                          Number(c.remoteQty)
    const unit = _text(resolution === 'theirs' ? c.remoteUnit : local.unit)
    setItem(item, qty, unit, false, deviceName.value || '名前未設定')
    markActivity()
    if (!syncActive.value) {
      _localAudit(item, 'overwrite', qty, qty, unit)
    } else {
      broadcastUpdate(item, qty, unit, deviceName.value || '名前未設定', false)
    }
    dismissConflict(item)
    showToast(`「${item}」を ${qty}${unit} に確定しました`, 2400, 'success')
    if (syncActive.value) {
      const label = resolution === 'sum' ? '合計' : resolution === 'mine' ? '自分の値' : '相手の値'
      broadcastMessage(`「${item}」: ${label}（${qty}${unit}）で確定 — ${deviceName.value || '名前未設定'}`)
    }
  }
  setItemAddResponseCallback((requestId, approved, name, reason) => {
    // ゲスト側: ホストの承認/拒否を受信
    if (pendingGuestRequest.value?.requestId === requestId) {
      pendingGuestRequest.value = null
    }
    if (reason === 'host_offline') {
      showToast(`まとめ役がオフラインのため「${_text(name)}」の申請が失敗しました`, 4000, 'warning')
    } else if (approved) {
      showToast(`「${_text(name)}」がまとめ役に承認されました ✓`, 3000, 'success')
      approvedAddItem.value = _text(name) || null   // 「数量を入れる」を出す（承認前は数量を入れさせない）
    } else {
      showToast(`「${_text(name)}」の追加がまとめ役に拒否されました`, 3000, 'warning')
    }
  })
  // ゲスト: 追加が承認された品目（数量を入れる入口を出す）
  const approvedAddItem: Ref<string | null> = ref(null)
  function onApprovedAddQty(): void {
    const n = approvedAddItem.value
    if (!n) return
    if (!config.order.includes(n)) { showToast('品目の更新を待っています。少ししてからもう一度押してください', 2500, 'warning'); return }
    approvedAddItem.value = null
    openConfirm(n, null, config.units?.[n] || '', 'search')
  }

  return { approveItemAdd, rejectItemAdd, onResolveConflict, approvedAddItem, onApprovedAddQty }
}
