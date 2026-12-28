import { serverIso } from '../utils/clock.js'
import { reactive, ref, toRaw } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { buildSnapshot, importItems, type ImportRow } from '../services/snapshotBuild'
import { exportSnapshotCSV } from '../services/snapshotCsv'
import { remoteWins } from '../services/snapshotMerge'
import {
  clientSavedMs, serverRevision, isSnapshotDirty,
} from '../utils/snapshotSync.js'
import { isRecord } from './configShape.js'

// 持っている棚卸の記録は端末・D1 から来た値もそのまま持つ（中身は unknown。読むところで絞る）
export type SnapshotRecord = Record<string, unknown>
const _str = (v: unknown): string => (typeof v === 'string' ? v : '')

// reactive にすることで getSnapshots/getEntryLogs を参照する computed が
// 保存・削除のたびに自動再計算される
const _data = reactive<Record<string, SnapshotRecord>>({})
// 読み出しは素のデータ（toRaw）で返し、変更の検知は _rev（版数）で行う。
// 分析・仕入れの計算は全品目×全記録を読むので、リアクティブの Proxy 越しだと約20倍遅い
// （品目357×棚卸40回で 仕入れの発注基準 2〜5秒 → 0.1〜0.2秒）。
// 書き換えは必ず _persist（またはリセット）を通るので、そこで _rev を進める。
const _rev = ref(0)

/**
 * スナップショットの保管キー（DATA-002 / F-001）。
 *
 * sessionId を正本にする。以前は日付キーだったため、同じ日に2回棚卸すると
 * 2回目が1回目を上書きして消していた。sessionId を持たない行（過去取込・旧データ）
 * だけが日付キーのまま残る。
 */
export function snapshotKey(snap: unknown): string {
  if (!isRecord(snap)) return ''
  return snap.sessionId ? String(snap.sessionId) : _str(snap.date ?? '')
}

/** 与えられたキーが legacy の日付キーか */
function _isDateKey(key: unknown): boolean {
  return typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key)
}

function _load(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.history)
    if (!raw) return
    const saved: unknown = JSON.parse(raw)
    // 旧形式（日付キー）からの移行。sessionId を持つ行は sessionId キーへ移す。
    // 同日2件が既に潰れている過去分は復元できないが、以後は共存する。
    for (const [oldKey, snap] of Object.entries(isRecord(saved) ? saved : {})) {
      if (!isRecord(snap)) continue
      // dirty/synced を持たない旧データの移行。訂正済み（updatedAt あり）で
      // サーバー確認の形跡が無いものは「未送信の訂正」として扱う（下の isSnapshotDirty と同じ判定）。
      if (snap.dirty === undefined && isSnapshotDirty(snap)) snap.dirty = true
      _data[snapshotKey(snap) || oldKey] = snap
    }
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

function _persist(): void {
  _rev.value++
  try {
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify({ ..._data }))
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

// 同期状態の判定は historyBackfill と共有する（utils/snapshotSync.js に一本化）。
const _savedAtMs = clientSavedMs
const _serverRev = serverRevision

/**
 * 端末側の版番号（localRev）。
 *
 * 送信中の版と、その後に端末で作られた版を区別するために持つ。
 * これが無いと `markSnapshotSynced(key)` は「いま key に入っているオブジェクト」を
 * 無条件に clean にするため、A の送信中に作った B が、A の応答だけで
 * 「サーバー確認済み」になってしまう（未送信の訂正が黙って消える）。
 *
 * 端末時計ではなく単調増加のカウンタ。時計を戻した端末でも順序が壊れない。
 */
let _localRev = 0
function _nextLocalRev(): number { return ++_localRev }

// 復元した内容から採番の続きを決める（リロードしても版番号が巻き戻らない）
function _seedLocalRev(): void {
  for (const snap of Object.values(_data)) {
    const v = Number(snap.localRev)
    if (Number.isFinite(v) && v > _localRev) _localRev = v
  }
}

_load()
_seedLocalRev()

// アカウント切替時のローカル全消去（棚卸スナップショット履歴）。
export function resetLocalData(): void {
  for (const k of Object.keys(_data)) delete _data[k]
  _rev.value++
  try { localStorage.removeItem(STORAGE_KEYS.history) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

export function useHistory() {
  // 完了時の組み立て（buildSnapshot）は services/snapshotBuild.ts（純粋な関数・端末へは書かない）

  /**
   * 組み立て済みスナップショットを端末へ確定する。
   * **サーバーが完了を受け付けた後にだけ**呼ぶ（services/snapshotBuild.ts の buildSnapshot のコメント参照）。
   *
   * @param {object} snap    buildSnapshot の戻り値
   * @param {object} meta    サーバーの応答（serverRevision / serverSavedAt）。
   *                         完了APIがまだ返さない場合は synced だけ立てる。
   */
  function commitSnapshot(snap: unknown, meta: unknown = null): SnapshotRecord | null {
    if (!isRecord(snap)) return null
    const key = snapshotKey(snap)
    if (!key) return null
    const rev = _serverRev(meta)
    _data[key] = {
      ...snap,
      ...(rev != null ? { serverRevision: rev } : {}),
      ...(isRecord(meta) && meta.serverSavedAt ? { serverSavedAt: meta.serverSavedAt } : {}),
      dirty:    false,
      synced:   true,   // サーバーが受け付けた内容そのもの＝再送不要
      localRev: _nextLocalRev(),
    }
    _persist()
    return _data[key] ?? null
  }

  /**
   * 過去棚卸の一括インポート（実行済みスナップショットとして過去日付で挿入）。
   * saveSnapshot は「当日」固定なのに対し、これは任意の過去日付キーで保存する。
   * 消費逆算（impliedConsumption）・理論在庫（theoreticalStock）の観測点になる。
   * @param {object} arg { date:'YYYY-MM-DD', items:[{ item, qty, unit, unitPrice|price, code, category, lotSize, prevMonth }] }
   * @returns 挿入したスナップショット（不正な入力は null）
   */
  function importPastSnapshot({ date, items, sessionId = null, importBatchId = null }: { date?: string, items?: ImportRow[], sessionId?: unknown, importBatchId?: unknown } = {}): SnapshotRecord | null {
    if (!date || !Array.isArray(items) || items.length === 0) return null

    const { items: built, totalValue } = importItems(items)
    if (built.length === 0) return null

    // sessionId を正本キーにする（IMPORT-001）。
    // 以前は日付キーで書いていたため、同じ日に通常の棚卸があると取込が黙って上書きしていた。
    // サーバーが採番した sessionId でしまうことで、同日の別セッションと共存し、
    // カレンダー・詳細・取消がすべて同じ sessionId を参照する。
    const snap: SnapshotRecord = {
      date,
      savedAt:      serverIso(),
      items:        built,
      totalValue,
      entryLog:     [],
      participants: null,
      flaggedItems: [],
      sessionId:    sessionId ? String(sessionId) : null,
      importBatchId,
      auditLog:     [],
      activeMs:     null,
      axisNames:    ['', ''],
      source:       'import',   // 過去取込由来（手動棚卸と区別）
      localRev:     _nextLocalRev(),
    }
    _data[snapshotKey(snap)] = snap
    _persist()
    return snap
  }

  /**
   * 取込バッチで入れたスナップショットを端末から消す（サーバー取消と対で使う）。
   * importBatchId が一致するものだけを消すので、別バッチ・通常の棚卸は残る。
   * @returns 消した件数
   */
  function deleteImportBatchLocal(importBatchId: unknown): number {
    if (!importBatchId) return 0
    let n = 0
    for (const [k, snap] of Object.entries(_data)) {
      if (snap.importBatchId === importBatchId) { delete _data[k]; n++ }
    }
    if (n) _persist()
    return n
  }

  /** 取込バッチに属するスナップショット（取消前の確認用） */
  function getImportBatch(importBatchId: unknown): SnapshotRecord[] {
    if (!importBatchId) return []
    return Object.values(_data).filter(s => s.importBatchId === importBatchId)
  }

  /**
   * 完了済み棚卸の入力順ログを返す（学習ソート用）
   * 新しい順に最大3件、各要素は { date, log: string[] }
   */
  function getEntryLogs(): { date: string, log: unknown[] }[] {
    return Object.values(_data)
      .flatMap(s => (Array.isArray(s.entryLog) && s.entryLog.length > 0 ? [{ date: _str(s.date), log: s.entryLog }] : []))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 3)
  }

  /**
   * 全スナップショットを新しい順で返す。
   * 同じ日に複数セッションがある場合は保存時刻の新しい方を先にする（一覧で潰さない）。
   */
  function getSnapshots(): SnapshotRecord[] {
    void _rev.value
    return Object.values(toRaw(_data)).sort((a, b) =>
      _str(b.date).localeCompare(_str(a.date)) || (_savedAtMs(b) - _savedAtMs(a))
    )
  }

  /**
   * セッションIDでスナップショットを検索する。
   * **日付へのfallbackはしない。** 同じ日の別セッションを取り違えて表示するくらいなら
   * 「端末に無い」として扱い、呼び出し側がサーバーから取り直す（fail-closed）。
   */
  function getSnapshotBySessionId(sessionId: unknown): SnapshotRecord | null {
    if (!sessionId) return null
    const direct = _data[String(sessionId)]
    if (direct) return direct
    return Object.values(_data).find(s => s.sessionId === sessionId) ?? null
  }

  /**
   * スナップショットを削除する。key は sessionId または legacy の日付キー。
   * 日付を渡された場合、sessionId を持つ行は消さない。
   * 同日の別セッションを巻き添えで消さないため（F-001）。
   */
  function deleteSnapshot(key: unknown): void {
    if (!key) return
    if (_isDateKey(key)) {
      for (const [k, snap] of Object.entries(_data)) {
        if (!snap.sessionId && snap.date === key) delete _data[k]
      }
      delete _data[String(key)]
    } else {
      delete _data[String(key)]
      for (const [k, snap] of Object.entries(_data)) {
        if (snap.sessionId === key) delete _data[k]
      }
    }
    _persist()
  }

  // CSV（exportSnapshotCSV）は services/snapshotCsv.ts

  /**
   * D1 から取得したスナップショット配列をローカルに反映（リモートで上書き）。
   * どちらを取るかは services/snapshotMerge.ts の remoteWins（serverRevision → serverSavedAt → client時刻。未送信の訂正は潰さない）。
   */
  function applyRemoteHistory(snapshots: unknown): void {
    if (!Array.isArray(snapshots)) return
    for (const snap of snapshots) {
      if (!isRecord(snap) || !snap.date) continue
      const key = snapshotKey(snap)
      if (!key) continue
      if (!remoteWins(_data[key], snap)) continue
      // サーバーから来た内容そのもの。以後の比較で「未送信」と誤判定させない。
      // 版は進める。送信中だった旧版の ack が、この新しい内容へ効かないようにする。
      _data[key] = { ...snap, dirty: false, synced: true, localRev: _nextLocalRev() }
    }
    _persist()
  }

  /**
   * サーバーが保存を受け付けたことを端末のスナップショットへ反映する（訂正の再送後）。
   * dirty を下ろし、次回以降の比較に使う serverRevision / serverSavedAt を書く。
   *
   * **ack は「送った版」にだけ効く。** `sentLocalRev` を渡すと、端末の現在の版が
   * それと一致するときだけ clean にする。送信中に新しい訂正（B）が作られていた場合、
   * A の応答で B を「サーバー確認済み」にしてしまうと、一度も送っていない B が
   * バックフィルの対象から外れ、リモートの古い版に潰されて消える。
   *
   * @param {string} key           sessionId または legacy の日付キー
   * @param {object} meta          POST /store/:code/history の応答
   * @param {number} sentLocalRev  送信時に捕まえた localRev（省略時は版を確認しない）
   * @returns {object|null} 反映したスナップショット。版が進んでいれば null
   */
  function markSnapshotSynced(key: unknown, meta: unknown = null, sentLocalRev: unknown = null): SnapshotRecord | null {
    if (!key) return null
    const snap = _data[String(key)] ?? getSnapshotBySessionId(key)
    if (!snap) return null
    // 送信後に端末側で作られた新しい版。この ack は当てはまらない
    if (sentLocalRev != null && snap.localRev !== sentLocalRev) return null
    const rev = _serverRev(meta)
    if (rev != null) snap.serverRevision = rev
    if (isRecord(meta) && meta.serverSavedAt) snap.serverSavedAt = meta.serverSavedAt
    snap.dirty  = false
    snap.synced = true
    _persist()
    return snap
  }

  /**
   * 端末でだけ持っている訂正を捨て、次にサーバーの版を受け取ったら必ずそれで置き換える。
   * サーバーが「確定済み（ロック済み）のため訂正できない」と拒否したときに使う。
   * dirty のままだと、リモートで潰されず、バックフィルが送っては拒否されるのを繰り返す。
   * サーバー値（revision / 保存時刻）を外し synced にすると、services/snapshotMerge.ts の remoteWins でリモートが勝つ。
   */
  function dropLocalEdit(key: unknown): SnapshotRecord | null {
    if (!key) return null
    const snap = _data[String(key)] ?? getSnapshotBySessionId(key)
    if (!snap) return null
    delete snap.serverRevision
    delete snap.serverSavedAt
    snap.dirty  = false
    snap.synced = true
    snap.localRev = _nextLocalRev()
    _persist()
    return snap
  }

  /** ローカルストレージからスナップショットを削除（D1削除に対応）。key = sessionId または日付 */
  function deleteSnapshotLocal(key: unknown): void {
    deleteSnapshot(key)
  }

  /**
   * 訂正期間内のスナップショットの数量を部分更新
   * @param {string} date      スナップショットの日付キー（YYYY-MM-DD）
   * @param {object} patches   { 品目名: { qty: number|null } }
   */
  /**
   * 新しい棚卸の完了に伴い、それ以外の完了済みスナップショットを恒久ロックする。
   * 新しい方が後で削除されても前回分のロックが外れないよう、locked フラグを永続化する。
   * @returns {Array} 新たにロックしたスナップショット（呼び出し側が D1 へ再保存する用）
   */
  function lockOtherSnapshots(currentSessionId: unknown): SnapshotRecord[] {
    const changed: SnapshotRecord[] = []
    for (const s of Object.values(_data)) {
      if (s && !s.locked && s.sessionId !== currentSessionId) {
        s.locked = true
        // ロックも端末発の変更。サーバーが受け取るまで dirty として保護する
        // （届く前にリモートの版で潰れると、ロックが外れたまま編集できてしまう）。
        s.dirty    = true
        s.synced   = false
        s.localRev = _nextLocalRev()
        changed.push(s)
      }
    }
    if (changed.length) _persist()
    return changed
  }

  function patchSnapshotItems(key: unknown, patches: Record<string, { qty: number | null }>): SnapshotRecord | null {
    const snap = _data[String(key)] ?? getSnapshotBySessionId(key)
    if (!snap || snap.locked) return null   // ロック済みは編集不可（防御）
    const items: unknown[] = Array.isArray(snap.items) ? snap.items : []

    for (const item of items) {
      if (!isRecord(item)) continue
      const name = String(item.item)
      const p = patches[name]
      if (!(name in patches) || !p) continue
      const newQty = p.qty
      item.qty = newQty
      item.subtotal = (newQty !== null && item.unitPrice != null)
        ? Math.round(newQty * Number(item.unitPrice))
        : null
    }

    let total = 0, hasPrices = false
    for (const item of items) {
      if (isRecord(item) && item.qty !== null && item.subtotal != null) { total += Number(item.subtotal); hasPrices = true }
    }
    snap.totalValue = hasPrices ? total : null
    snap.updatedAt  = serverIso()
    // 端末でだけ訂正した状態。サーバーが受け付けるまでリモートで潰されない
    // （端末時計の updatedAt には依存しない）。
    snap.dirty    = true
    snap.synced   = false
    snap.localRev = _nextLocalRev()

    _persist()
    return { ...snap, items: items.map(i => (isRecord(i) ? { ...i } : i)) }
  }

  return { buildSnapshot, commitSnapshot, snapshotKey, importPastSnapshot, deleteImportBatchLocal, getImportBatch, applyRemoteHistory, markSnapshotSynced, dropLocalEdit, deleteSnapshotLocal, getSnapshots, getSnapshotBySessionId, getEntryLogs, deleteSnapshot, exportSnapshotCSV, patchSnapshotItems, lockOtherSnapshots }
}
