/**
 * 在庫の記録と、在庫・備考・「あとで数える」の同期の受け口。App.vue から移した（TS-001 段階A）。
 * - ひとりの入力は手元の変更履歴に足し、D1 へも残す（ソロは自分・ルームではホストが代表して送る）
 * - ルームから届く在庫と備考は、いま開いているセッションと同じ種類のルームのものだけ受ける
 * - ルームへ送る在庫・印・設定の中身を useSync へ渡す（useInventory ↔ useSync を循環なしでつなぐ）
 */
import {
  useInventory, applyRemoteUpdate, applyRemoteRemove, applyRemoteRecountFlag, applyNote, mergeNotes,
} from './useInventory.js'
import { useConfig } from './useConfig.js'
import {
  setInventoryCallbacks, registerInventoryGetter, setRecountFlagCallback, registerRecountFlagsGetter, registerConfigGetter,
  myRecordId, broadcastNote, registerNotesGetter, setNoteCallbacks, broadcastRecountFlag,
  addLocalAuditEntry, setAuditEntryCallback, setClearInventoryCallback,
} from './useSync.js'
import { queueAuditEntries } from './useAuditSync.js'
import { isAuthenticated } from './useAuth.js'
import { deviceName } from './useDeviceId.js'
import { sessionMode } from './sessionScreenState.js'
import { isRecord } from './configShape.js'
import type { Ref } from 'vue'

// ルームから届く品目名は unknown。品目の表を引くときと同じ文字にする（obj[x] と同じ読み方）
const _item = (v: unknown): string => String(v)

export function useInventorySync({ syncActive, syncIsHost, syncState, pendingSession, showToast, markActivity }: {
  syncActive: Readonly<Ref<boolean>>,
  syncIsHost: Readonly<Ref<boolean>>,
  syncState: { readonly roomType?: unknown },
  pendingSession: Readonly<Ref<unknown>>,
  showToast: (msg: string, duration?: number, type?: string) => void,
  markActivity: () => void,
}) {
  const { inventory, recountFlags, itemNotes, isCompleted, setRecountFlag, reset } = useInventory()
  const { config, serializeConfigData } = useConfig()

  // ── オフライン時のローカル auditLog 追記 ───────────────────────────────────────
  function _localAudit(ingredient: string, action: string, delta: unknown, totalQty: unknown, unit: unknown): void {
    const entry = {
      id:          `local-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      ingredient,
      action,
      delta,
      totalQty,
      unit,
      enteredBy:   deviceName.value || '名前未設定',
      enteredById: myRecordId(),
      timestamp:   Date.now(),
    }
    addLocalAuditEntry(entry)
    _recordAudit(entry)
  }

  /**
   * 変更履歴を D1 へ残す（migration 0017）。
   *
   * D1 への記録は1端末が代表して行う。ソロは自分、ルームではホスト。
   * ゲストは店舗の認証を持たないので送れない（送っても 401 になる）。
   * 同じ id は server 側で重複しないので、二重に送られても行は増えない。
   */
  function _recordAudit(entry: unknown): void {
    if (!isAuthenticated.value) return
    if (syncActive.value && !syncIsHost.value) return
    const s = pendingSession.value
    const sessionId = isRecord(s) ? s['id'] : undefined
    if (!sessionId) return          // 練習モードなど、セッションを持たない入力は残さない
    queueAuditEntries(sessionId, entry)
  }

  // ── あとで数える フラグの切替（ソロ=ローカル監査 / 同期中=ブロードキャスト）──
  function onToggleRecountFlag(item: string, on: boolean): void {
    if (isCompleted.value) return
    markActivity()
    setRecountFlag(item, on, deviceName.value || '名前未設定')
    if (syncActive.value) {
      broadcastRecountFlag(item, on)
    } else {
      const cur = inventory[item]
      _localAudit(item, on ? 'flag_recount' : 'unflag_recount', 0, cur?.['qty'] ?? 0, cur?.['unit'] ?? '')
    }
    showToast(on ? `「${item}」を“あとで数える”に追加` : `「${item}」の“あとで数える”を解除`, 2400, on ? 'warning' : 'default')
  }

  // 受信ハンドラを登録（useInventory ↔ useSync を循環なしで接続）
  // ルームから届く在庫は、いま開いているセッションと同じ種類のルームのものだけ受ける。
  // 発注中に棚卸のルーム（破棄した棚卸の数を持ったまま残っている）から数が入らないように
  function _roomMatchesSession(): boolean {
    return (syncState.roomType === 'order' ? 'order' : 'stock') === sessionMode.value
  }
  setInventoryCallbacks(
    (item, ...a) => { if (_roomMatchesSession()) applyRemoteUpdate(_item(item), ...a) },
    (item, at) => { if (_roomMatchesSession()) applyRemoteRemove(_item(item), at) },
  )
  registerNotesGetter(() => ({ ...itemNotes }))
  setNoteCallbacks(
    // 品目名が空（null など）なら applyNote が受けない（前と同じ）
    (item, text, by, at) => { if (_roomMatchesSession()) applyNote(item ? _item(item) : '', text, by, at) },
    (notes) => { if (_roomMatchesSession()) mergeNotes(notes) },
  )
  // 品目の備考を書いた（入力画面から）。ルームに入っていれば配る
  function onItemNote(item: string, text: string): void {
    if (applyNote(item, text, deviceName.value || '名前未設定') && syncActive.value) broadcastNote(item, text)
  }
  setAuditEntryCallback(_recordAudit)
  setRecountFlagCallback((item, on, by, at) => applyRemoteRecountFlag(_item(item), on, by, at))
  setClearInventoryCallback(() => reset())
  registerInventoryGetter(() => ({ ...inventory }))
  registerRecountFlagsGetter(() => ({ ...recountFlags }))
  registerConfigGetter(() => ({ ...serializeConfigData(), isCustom: config.isCustom }))

  return { _localAudit, onToggleRecountFlag, onItemNote }
}
