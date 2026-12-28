/**
 * 進行中の在庫の D1 への保存と復旧（端末を失くした・キャッシュを消した・別のブラウザから戻ったとき）。
 * App.vue から移した（TS-001 段階A）。保存は 3 秒待ち、続けて入れても 30 秒で必ず送る。
 * 同期中はホストだけが書く。失効したときは送らずにキューへ入れる。
 */
import { watch, onMounted, onUnmounted, type Ref } from 'vue'
import { isRecord } from './configShape.js'
import {
  useInventory, applyRemoteUpdate, applyRemoteRemove, applyPersistedInventory, getRemovedAt, mergeNotes,
} from './useInventory.js'
import { mergeAuditLog } from './useSync.js'
import { shopCode, saveInventoryToD1, loadInventoryFromD1, queuePendingSave } from './useStore.js'
import { loadAuditFromD1 } from './useAuditSync.js'

// 時刻の比べ（保存時刻はいつも数。JS の比べと同じく数として読む）
const _t = (v: unknown): number => Number(v ?? 0)

export function useInventoryPersist({ currentView, pendingSession, syncActive, syncIsHost, queueConfigSave }: {
  currentView: Ref<string>,
  pendingSession: Readonly<Ref<unknown>>,
  syncActive: Readonly<Ref<boolean>>,
  syncIsHost: Readonly<Ref<boolean>>,
  queueConfigSave: (code?: string) => void,
}) {
  const { inventory, recountFlags, itemNotes, isCompleted } = useInventory()

  // デバウンス保存。同期中はホストのみ書き込み（競合回避）、ソロは本人が書き込む。
  // 数量編集（品目数が変わらない更新）も捕捉するため inventory/recountFlags を deep watch。
  let _invD1Timer: ReturnType<typeof setTimeout> | null = null
  let _invD1LastSave = 0
  const _openId = (): unknown => { const s = pendingSession.value; return isRecord(s) ? s['id'] : undefined }
  function _inventoryPayload() {
    return {
      inventory:    { ...inventory },
      recountFlags: { ...recountFlags },
      removedAt:    getRemovedAt(),   // サーバーが品目ごとに合わせるとき、消した品目を生き返らせない
      notes:        { ...itemNotes },
      sessionId:    _openId() ?? null,
      savedAt:      Date.now(),
    }
  }
  function _flushInventoryToD1(): void {
    _invD1Timer    = null
    _invD1LastSave = Date.now()
    saveInventoryToD1(_inventoryPayload())
  }
  function _persistInventoryToD1(): void {
    if (!shopCode.value || isCompleted.value) return
    if (currentView.value !== 'session') return
    if (syncActive.value && !syncIsHost.value) return
    if (_invD1Timer) clearTimeout(_invD1Timer)
    // 連続入力で3秒デバウンスが永遠にリセットされても、最大30秒で必ず保存
    if (Date.now() - _invD1LastSave > 30000) { _flushInventoryToD1(); return }
    _invD1Timer = setTimeout(_flushInventoryToD1, 3000)
  }
  watch([inventory, recountFlags], _persistInventoryToD1, { deep: true })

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
  function _flushDebouncedSavesToQueue(code: string): void {
    if (!code) return
    queueConfigSave(code)
    if (_invD1Timer) {
      clearTimeout(_invD1Timer)
      _invD1Timer = null
      queuePendingSave('inventory', _inventoryPayload(), { shopCode: code })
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

  async function _restoreInventoryFromD1(): Promise<void> {
    if (!shopCode.value || isCompleted.value) return
    const remote = await loadInventoryFromD1()
    if (!isRecord(remote)) return
    const remoteInv = remote['inventory']
    if (!isRecord(remoteInv)) return
    // このセッションのものだけを使う。どのセッションのものか分からない在庫も入れない
    // （発注を始めたのに、破棄した棚卸の数が在庫に入っていた・User報告 2026-11-01）
    const openId = _openId()
    if (!openId || remote['sessionId'] !== openId) return
    // 手元が空のとき（端末紛失・キャッシュ消去）だけ丸ごと戻す。
    // 手元に入力があるときは品目ごとに新しい方を採り、手元の品目は消さない。
    // 以前は「D1 の保存時刻が手元の最終入力より新しければ丸ごと置換」で、同じ店にログインした
    // 別の端末（在庫が空のまま棚卸画面を開いた等）が保存した空の在庫で、ホストの入力が全部消えた（2026-10-30 実機）
    mergeNotes(remote['notes'])
    if (Object.keys(inventory).length === 0) {
      applyPersistedInventory(remoteInv, remote['recountFlags'])
      return
    }
    _mergeRemote(remoteInv, isRecord(remote['removedAt']) ? remote['removedAt'] : {})
  }

  /** 品目ごとに新しい方を採る。手元の品目は消さない（別のブラウザで未入力に戻した品目だけ消す） */
  function _mergeRemote(remoteInv: Record<string, unknown>, removed: Record<string, unknown>): void {
    for (const [ingredient, entry] of Object.entries(remoteInv)) {
      if (!isRecord(entry) || typeof entry['qty'] !== 'number') continue
      const local = inventory[ingredient]
      if (local && _t(local['updatedAt']) >= _t(entry['updatedAt'])) continue
      if (_t(removed[ingredient]) > _t(entry['updatedAt'])) continue
      applyRemoteUpdate(ingredient, entry['qty'], entry['unit'] ?? '', entry['enteredBy'] ?? '', entry['updatedAt'])
    }
    // 別のブラウザで「未入力に戻した」品目。手元の入力がそれより古ければ消す
    for (const [ingredient, at] of Object.entries(removed)) {
      const local = inventory[ingredient]
      if (local && _t(local['updatedAt']) < _t(at) && !remoteInv[ingredient]) applyRemoteRemove(ingredient)
    }
  }

  // 別のブラウザ（LINE のアプリ内ブラウザ ⇔ Safari 等）から戻ってきたとき、そちらで入れた分を取り込む。
  // ブラウザごとに手元の保存は別なので、ルームに入っていないと行き来した分が見えない（2026-10-30 実使用）
  function _onVisible(): void {
    if (document.visibilityState !== 'visible') return
    if (currentView.value !== 'session' || !_openId() || isCompleted.value) return
    if (syncActive.value) return   // ルームに入っていればルームが揃える
    _restoreInventoryFromD1().catch(() => {})
  }
  onMounted(() => document.addEventListener('visibilitychange', _onVisible))
  onUnmounted(() => document.removeEventListener('visibilitychange', _onVisible))

  return { _flushDebouncedSavesToQueue, _restoreAuditFromD1, _restoreInventoryFromD1 }
}
