/**
 * 進行中の在庫の D1 への保存と復旧（端末を失くした・キャッシュを消した・別のブラウザから戻ったとき）。
 * App.vue から移した（TS-001 段階A）。保存は 3 秒待ち、続けて入れても 30 秒で必ず送る。
 * 同期中はホストだけが書く。失効したときは送らずにキューへ入れる。
 */
import { watch, onMounted, onUnmounted, type Ref } from 'vue'
import { isRecord } from './configShape.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import {
  useInventory, applyRemoteUpdate, applyRemoteRemove, applyPersistedInventory, getRemovedAt, mergeNotes,
  setOpenSession, absorbOtherTab,
} from './useInventory.js'
import { mergeAuditLog } from './useSync.js'
import { shopCode, saveInventoryToD1, loadInventoryFromD1, queuePendingSave } from './useStore.js'
import { loadAuditFromD1 } from './useAuditSync.js'

// 時刻の比べ（保存時刻はいつも数。JS の比べと同じく数として読む）
const _t = (v: unknown): number => Number(v ?? 0)

/** 状態と、使う他の composable */
function _inventoryPersistSetup({ currentView, pendingSession, syncActive, syncIsHost, queueConfigSave }: {
  currentView: Ref<string>,
  pendingSession: Readonly<Ref<unknown>>,
  syncActive: Readonly<Ref<boolean>>,
  syncIsHost: Readonly<Ref<boolean>>,
  queueConfigSave: (code?: string) => void,
}) {
  // 動くたびに変わる値（画面には出さない）。関数どうしで同じものを読み書きする
  const lv: { _invD1Timer: ReturnType<typeof setTimeout> | null, _invD1LastSave: number } = {
    _invD1Timer: null, _invD1LastSave: 0,
  }
  const { inventory, recountFlags, itemNotes, isCompleted } = useInventory()

  const _openId = (): unknown => { const s = pendingSession.value; return isRecord(s) ? s['id'] : undefined }
  return {
    currentView, pendingSession, syncActive, syncIsHost, queueConfigSave, inventory, recountFlags, itemNotes, isCompleted, _openId, lv,
  }
}
type InventoryPersistAx = ReturnType<typeof _inventoryPersistSetup>

function _inventoryPayload(ax: InventoryPersistAx) {
  return {
    inventory:    { ...ax.inventory },
    recountFlags: { ...ax.recountFlags },
    removedAt:    getRemovedAt(),   // サーバーが品目ごとに合わせるとき、消した品目を生き返らせない
    notes:        { ...ax.itemNotes },
    sessionId:    ax._openId() ?? null,
    savedAt:      Date.now(),
  }
}

function _flushInventoryToD1(ax: InventoryPersistAx): void {
  ax.lv._invD1Timer    = null
  ax.lv._invD1LastSave = Date.now()
  saveInventoryToD1(_inventoryPayload(ax))
}

function _persistInventoryToD1(ax: InventoryPersistAx): void {
  if (!shopCode.value || ax.isCompleted.value) return
  if (ax.currentView.value !== 'session') return
  if (ax.syncActive.value && !ax.syncIsHost.value) return
  if (ax.lv._invD1Timer) clearTimeout(ax.lv._invD1Timer)
  // 連続入力で3秒デバウンスが永遠にリセットされても、最大30秒で必ず保存
  if (Date.now() - ax.lv._invD1LastSave > 30000) { _flushInventoryToD1(ax); return }
  ax.lv._invD1Timer = setTimeout(() => _flushInventoryToD1(ax), 3000)
}

/**
 * 認証失効の瞬間に、まだ送っていないデバウンス中の変更を未送信キューへ確定する
 * （第2セッション §6）。
 *
 * 失効ハンドラは shopCode と token を消す。デバウンスの timer はそのまま残っており、
 * 発火しても `_save` が「店舗未設定」で何も送らずに捨てていた。数十秒ぶんの入力と
 * 品目リストの変更が、キューにも端末にも残らないまま消える経路だった。
 *
 * 無効なトークンで送らず、**送信せずにキューへ入れるだけ**にする。同じ店舗へ
 * 再ログインしたときの drain が改めて送る。
 */
function _flushDebouncedSavesToQueue(ax: InventoryPersistAx, code: string): void {
  if (!code) return
  ax.queueConfigSave(code)
  if (ax.lv._invD1Timer) {
    clearTimeout(ax.lv._invD1Timer)
    ax.lv._invD1Timer = null
    queuePendingSave('inventory', _inventoryPayload(ax), { shopCode: code })
  }
}

// 起動・セッション再開時に D1 から進行中在庫を復旧（ローカルが空 or D1 が新しい場合のみ）
/**
 * 進行中セッションの変更履歴を D1 から取り込む（migration 0017）。
 *
 * これが「別の端末が入っても確認できる」経路。DO はルームの生存期間しか持たず、
 * 端末の下書きは1台にしか無いので、別端末で開いたときはここからしか復元できない。
 * 既にある分とは id で突き合わせて統合する（重複しない）。
 */
async function _restoreAuditFromD1(sessionId: unknown): Promise<void> {
  if (!sessionId || !shopCode.value) return
  mergeAuditLog(await loadAuditFromD1(sessionId))
}

async function _restoreInventoryFromD1(ax: InventoryPersistAx): Promise<void> {
  if (!shopCode.value || ax.isCompleted.value) return
  const remote = await loadInventoryFromD1()
  if (!isRecord(remote)) return
  const remoteInv = remote['inventory']
  if (!isRecord(remoteInv)) return
  // このセッションのものだけを使う。どのセッションのものか分からない在庫も入れない
  // （発注を始めたのに、破棄した棚卸の数が在庫に入っていた・User報告 2026-11-01）
  const openId = ax._openId()
  if (!openId || remote['sessionId'] !== openId) return
  // 手元が空のとき（端末紛失・キャッシュ消去）だけ丸ごと戻す。
  // 手元に入力があるときは品目ごとに新しい方を採り、手元の品目は消さない。
  // 以前は「D1 の保存時刻が手元の最終入力より新しければ丸ごと置換」で、同じ店にログインした
  // 別の端末（在庫が空のまま棚卸画面を開いた等）が保存した空の在庫で、ホストの入力が全部消えた（2026-10-30 実機）
  mergeNotes(remote['notes'])
  if (Object.keys(ax.inventory).length === 0) {
    applyPersistedInventory(remoteInv, remote['recountFlags'])
    return
  }
  _mergeRemote(ax, remoteInv, isRecord(remote['removedAt']) ? remote['removedAt'] : {})
}

/** 品目ごとに新しい方を採る。手元の品目は消さない（別のブラウザで未入力に戻した品目だけ消す） */
function _mergeRemote(ax: InventoryPersistAx, remoteInv: Record<string, unknown>, removed: Record<string, unknown>): void {
  for (const [ingredient, entry] of Object.entries(remoteInv)) {
    if (!isRecord(entry) || typeof entry['qty'] !== 'number') continue
    const local = ax.inventory[ingredient]
    if (local && _t(local['updatedAt']) >= _t(entry['updatedAt'])) continue
    if (_t(removed[ingredient]) > _t(entry['updatedAt'])) continue
    applyRemoteUpdate(ingredient, entry['qty'], entry['unit'] ?? '', entry['enteredBy'] ?? '', entry['updatedAt'])
  }
  // 別のブラウザで「未入力に戻した」品目。手元の入力がそれより古ければ消す
  for (const [ingredient, at] of Object.entries(removed)) {
    const local = ax.inventory[ingredient]
    if (local && _t(local['updatedAt']) < _t(at) && !remoteInv[ingredient]) applyRemoteRemove(ingredient)
  }
}

// 別のブラウザ（LINE のアプリ内ブラウザ ⇔ Safari 等）から戻ってきたとき、そちらで入れた分を取り込む。
// ブラウザごとに手元の保存は別なので、ルームに入っていないと行き来した分が見えない（2026-10-30 実使用）
function _onVisible(ax: InventoryPersistAx): void {
  if (document.visibilityState !== 'visible') return
  absorbOtherTab()   // 同じブラウザの別のタブの分（止まっていた間の知らせは届かないことがある）
  if (ax.currentView.value !== 'session' || !ax._openId() || ax.isCompleted.value) return
  if (ax.syncActive.value) return   // ルームに入っていればルームが揃える
  _restoreInventoryFromD1(ax).catch(() => {})
}

export function useInventoryPersist(...args: Parameters<typeof _inventoryPersistSetup>) {
  const ax = _inventoryPersistSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: InventoryPersistAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  watch([ax.inventory, ax.recountFlags], () => _persistInventoryToD1(ax), { deep: true })
  const onVisible = () => _onVisible(ax)   // 外すときに同じ関数を渡す
  // 同じブラウザの別のタブが在庫を書いた。並べて開いていても、すぐこのタブへ取り込む
  const onStorage = (e: StorageEvent) => { if (e.key === STORAGE_KEYS.inventory && e.newValue) absorbOtherTab(e.newValue) }
  setOpenSession(() => (ax.currentView.value === 'session' ? ax._openId() : null))
  onMounted(() => {
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('storage', onStorage)
  })
  onUnmounted(() => {
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('storage', onStorage)
    setOpenSession(() => null)
  })
  return {
    _flushDebouncedSavesToQueue: bind(_flushDebouncedSavesToQueue), _restoreAuditFromD1,
    _restoreInventoryFromD1: bind(_restoreInventoryFromD1),
  }
}
