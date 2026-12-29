import { diffConfig } from '../../../shared/configPatch.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { HTTP_BASE as BASE, apiFetch as _api } from '../utils/api.js'
import { readConfigSaveResult } from '../utils/storeShape.js'
import { shopCode, activeRoom } from './storeShopCode.js'
import {
  saveState, saveFailures, pendingPersisted, unpersistedCount, rejectedSaves, queue as _queue, nextRev as _nextRev,
  resetRev as _resetRev, pendingSize as _pendingSize, ENDPOINT as _ENDPOINT, queueKey as _key, resourceIdOf as _resourceId,
  activeEntries as _activeEntries, syncSize as _syncSize, noteSent as _noteSent, enqueue as _enqueue, ack as _ack,
  persistPending as _persistPending, persistRejected as _persistRejected, reject as _reject, mergePatch as _mergePatch, isSaveKind, isOwnEntry, markResult,
} from './storeQueue.js'
import type { SaveKind } from './storeQueue.js'
import { onReconnect } from './useConnectivity.js'

// ── モジュールスコープ シングルトン ───────────────────────────────────────────
// 店舗コードと進行中のルームは composables/storeShopCode.ts、その場で送る・読む API は composables/storeRequests.ts（REF-001）
export { isValidShopCode, shopCode, activeRoom } from './storeShopCode.js'
export {
  loadStore, loadConfigFromD1, loadInventoryFromD1, loadHistoryFromD1, importPastSessionToD1, cancelPastImportOnD1,
  deleteSnapshotFromD1, loadOrdersFromD1, loadMovementsFromD1, loadTasksFromD1, markTaskInD1, loadChecklistsFromD1,
  saveChecklistToD1, saveClosedToD1, loadTemplatesFromD1, saveTemplateToD1, loadChangesFromD1, loadExportFromD1,
  loadLatestSealFromD1, loadTaskNotesFromD1, addTaskNoteToD1, updateActiveRoomInD1,
} from './storeRequests.js'
// 未送信キューと保存の状態は composables/storeQueue.ts（REF-001）
export {
  saveState, saveFailures, pendingPersisted, unpersistedCount, rejectedSaves, pendingCount, pendingDetails,
} from './storeQueue.js'
// 保存の結果。ok = サーバーへ保存済み。rejected = サーバーが内容を拒否した（理由で分岐するため）
export interface SaveResult { ok: boolean, result: unknown, rejected?: { status: unknown, code: unknown, message: string } }
// 保存の要求（論理要求を作った時点の店舗・世代・認証主体を持つ）
interface Ticket { kind: SaveKind, code: string, resourceId: unknown, payload: unknown, rev: number, generation: number, identity: string }
// 例外・端末の値から項目を読む（オブジェクトでなければ undefined）
function _field(v: unknown, k: string): unknown { return typeof v === 'object' && v !== null && k in v ? Reflect.get(v, k) : undefined }
let _retryTimer: ReturnType<typeof setTimeout> | null = null
let _saveGeneration = 0
let _draining: Promise<void> | null = null         // 実行中のdrain（同時実行を1本に束ねる）
let _authBlocked = false     // 認証失効。再ログインまで送らない
// 同一対象への送信レーン（key -> 実行中のPromise）。
//
// **直接保存とキューの再送は同じレーンを通す。** 以前は `_drain` がレーンを通さずに
// 直接送っていたため、「Aの再送が飛んでいる最中に新しいBを直接保存」すると2本が
// 同時にサーバーへ向かい、遅れて決着したAが新しいBを最終状態として上書きできた。
// レーンは key（kind + shopCode + resourceId）単位なので、別の対象は待たされない。
const _inflight = new Map<string, Promise<unknown>>()

/**
 * 現在の認証主体。**論理要求を作った時点で捕まえる**ための値。
 *
 * 送信直前に読み直すと、レーン待ちの間に別アカウントでログインした場合に
 * 「旧アカウントで作った保存を、新しいトークンで送る」ことができてしまう。
 * useAuth は useStore を import しているため（循環になる）、api.js と同じく
 * localStorage を直接読む。
 */
function _authIdentity(): string {
  // トークンそのものは入れ替わる（SEC-006）ので、店舗とスタッフで「同じアカウントか」を見る
  try {
    if (!localStorage.getItem(STORAGE_KEYS.authToken)) return ''
    const staff: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.authStaff) || 'null')
    return `${localStorage.getItem(STORAGE_KEYS.shopCode) ?? ''}|${String(_field(staff, 'id') ?? 'owner')}`
  } catch { return '' }
}

/**
 * 同じ対象への送信を1本のレーンへ入れる。直接保存も再送もここを通る。
 * 先行が無ければ待たずに実行する（要求を1tick遅らせない）。
 * 先行の成否は問わない — 失敗はキューが引き継ぐので、ここで守るのは順序だけ。
 */
function _lane<T>(key: string, task: () => Promise<T>): Promise<T> {
  const prev = _inflight.get(key)
  const run  = prev ? prev.catch(() => {}).then(task) : task()
  _inflight.set(key, run)
  run.catch(() => {}).then(() => { if (_inflight.get(key) === run) _inflight.delete(key) })
  return run
}

/**
 * 失敗の種類を分ける。
 *  'auth'      … 認証失効。再ログインするまで送っても無駄なので drain を止める
 *  'permanent' … サーバーが内容を拒否した。何度送っても直らないので捨てて提示する
 *  'retry'     … 通信断・5xx・429。時間を置いて再送する
 */
const _FORBIDDEN_CODES = new Set(['forbidden', 'task_forbidden', 'checklist_forbidden'])
function _classify(err: unknown): 'auth' | 'permanent' | 'retry' {
  const s = _field(err, 'status')
  // 権限が無い（スタッフの役割で断られた）403 は、送り直しても通らない。その1件だけを拒否にする。
  // 'auth' にするとキュー全体が止まり、やることなど権限のある保存まで届かなくなる（2026-11-02）
  const code = _field(err, 'code')
  if (s === 403 && typeof code === 'string' && _FORBIDDEN_CODES.has(code)) return 'permanent'
  if (s === 401 || s === 403) return 'auth'
  if (s === 429) return 'retry'
  if (typeof s === 'number' && s >= 500) return 'retry'
  if (typeof s === 'number' && s >= 400) return 'permanent'
  return 'retry'   // status を持たない = ネットワーク断
}


function _settle(): void {
  _syncSize()
  saveState.value = _pendingSize.value === 0 ? 'idle' : 'pending'
  if (saveState.value === 'idle') saveFailures.value = 0
  _persistPending()
}

// 失敗が続くほど間隔を空ける（8秒 → 最大2分）。復旧しない障害で毎8秒叩き続けない。
function _scheduleRetry(): void {
  if (_retryTimer || _authBlocked) return
  const delay = Math.min(8000 * 2 ** Math.max(0, saveFailures.value - 1), 120_000)
  _retryTimer = setTimeout(() => { _retryTimer = null; retryPendingSaves() }, delay)
}

/**
 * 未送信データをまとめて再送する（起動・接続復帰・タイマー・手動から呼ばれる）。
 * 同時に呼ばれても drain は1本に束ねる。並行に走ると同じ項目を二重送信し、
 * 片方の shift でもう片方の成功を取りこぼす。
 */
export function retryPendingSaves(): Promise<void> {
  if (_draining) return _draining
  _draining = _drain().finally(() => { _draining = null })
  return _draining
}

/**
 * キュー1件を送る（レーンの中で実行される）。
 *
 * レーン待ちの間に状況が変わりうるので、**送る直前にキューを読み直す**。
 *   - 項目が消えている = 同じ対象の直接保存が成功した → 何も送らない
 *     （古い版を送り直して新しい版を巻き戻さない）
 *   - 新しい版へ差し替わっている → 新しい方を送る
 */
type SendOutcome = 'stale' | 'done' | 'ok' | 'auth' | 'permanent' | 'retry'
async function _sendQueued(key: string, code: string, generation: number): Promise<SendOutcome> {
  if (generation !== _saveGeneration || code !== shopCode.value) return 'stale'
  const cur = _queue.get(key)
  if (!cur) return 'done'
  if (!isOwnEntry(cur)) return 'stale'
  const ep = _ENDPOINT[cur.kind]
  try {
    const result = await _api(ep.path(code, cur.payload), { method: ep.methodOf?.(cur.payload) ?? ep.method, body: JSON.stringify(cur.payload) })
    if (generation !== _saveGeneration || code !== shopCode.value) return 'stale'
    _noteSent(cur.kind, cur.payload)
    _ack(cur.kind, code, cur.resourceId, cur.rev)
    if (cur.kind === 'task') _taskResult(cur.payload, result)
    if (cur.kind === 'mark') markResult(cur.payload, result, false)
    return 'ok'
  } catch (err) {
    const cls = _classify(err)
    // 401 の判定は stale より先に行う。api.js の失効ハンドラが同期的に shopCode を
    // 空にするため、stale で先に抜けると認証失効を検知できず再送を続けてしまう。
    if (cls === 'auth') { _authBlocked = true; return 'auth' }
    if (generation !== _saveGeneration || code !== shopCode.value) return 'stale'
    if (cls === 'permanent') {
      _queue.delete(key)
      _syncSize()
      _reject(cur.kind, code, cur.resourceId, err)
      if (cur.kind === 'task') _taskResult(cur.payload, { rejected: true })
      if (cur.kind === 'mark') markResult(cur.payload, null, true)
      return 'permanent'
    }
    return 'retry'
  }
}

async function _drain(): Promise<void> {
  const generation = _saveGeneration
  const code = shopCode.value
  if (!code || !BASE || _authBlocked) return
  // 送信中にアカウントが切り替わったか。401 で shopCode が空になった場合も含む。
  const stale = () => generation !== _saveGeneration || code !== shopCode.value
  const before = _pendingSize.value

  // rev 昇順＝発生順に送る。送信中に新しい版が入っても、その項目は次のdrainで送る。
  // 対象は現在の店舗ぶんだけ（別店舗の未送信データを送らない＝アカウント境界）。
  for (const entry of _activeEntries().sort((a, b) => a.rev - b.rev)) {
    if (stale()) return
    // 直接保存と同じレーンへ入れる。同じ対象を同時にサーバーへ向かわせない。
    const outcome = await _lane(entry.key, () => _sendQueued(entry.key, code, generation))
    // saveState は現在の店舗ぶんの件数から決め直す。401 で shopCode が空になった
    // 直後に 'saving' のまま残すと、ログアウト後の画面に空のバナーが出続ける。
    if (outcome === 'auth')  { _settle(); return }
    if (outcome === 'stale') return
    if (outcome === 'retry') break   // retry可能な失敗。以降はまとめて次回へ
  }

  _syncSize()
  // 1件も減らせなければ失敗回数を進める（＝間隔を空け、UIの警告を強める）
  if (_pendingSize.value > 0 && _pendingSize.value >= before) saveFailures.value++
  else if (_pendingSize.value > 0) saveFailures.value = 0
  _settle()
  if (saveState.value === 'pending') _scheduleRetry()
}

onReconnect(() => retryPendingSaves())

// 起動直後に呼ぶ。前回のアプリ終了時に残っていた未送信分をここから再送し始める
// （接続復帰イベントは待たない＝起動時点で既にオンラインなら即座に送る）。
export function resumePendingSaves(): boolean {
  _syncSize()   // 誰がログインしているかは、列を読み戻した後に決まる
  if (_pendingSize.value === 0) return false
  retryPendingSaves()
  return true
}

// 拒否された保存の通知をユーザーが読んだあと消す（内容は復元できないので確認のみ）。
export function dismissRejectedSaves(): void {
  rejectedSaves.value = []
  _persistRejected()
}

/**
 * 401 で認証が失効したときに、**ローカルを消す前に**呼ぶ（App.vue の失効ハンドラ）。
 *
 * 失効ハンドラは shopCode を空にしてから業務データを消す。その前にここで
 *  - 再送を止める（無駄な401を積み重ねない）
 *  - 未送信分を元の shopCode に紐付けて端末へ書く
 * を済ませておかないと、失効の原因になった最新版がそのまま失われる。
 *
 * @param {string} code 失効した時点の店舗コード
 */
export function noteAuthInvalidated(code?: string | null): string {
  _authBlocked = true
  if (_retryTimer) { clearTimeout(_retryTimer); _retryTimer = null }
  // 直接保存の catch がまだ走っていない場合に備え、現在分を確実に書き出す
  _persistPending()
  _persistRejected()
  return code ?? shopCode.value
}

/**
 * 再ログイン後に呼ぶ。認証失効で止めていた再送を再開する。
 * 送るのは現在の店舗ぶんだけなので、別店舗へログインした場合は旧店舗の
 * 未送信データを送らない（_drain の _activeEntries）。
 *
 * **drain の完了を await できる。** 呼び出し側（App.onAuthDone）は、未送信を送り切る前に
 * リモートを読み込んでローカルへ反映してはいけない。同じ店舗へ再ログインした直後は
 * 端末側にサーバーより新しい版が残っているため、先に pull すると古いリモートで
 * 上書きしてしまう。
 *
 * @returns {Promise<{ wasBlocked: boolean, drained: boolean, pending: number }>}
 *   drained = この店舗の未送信を送り切れた
 */
export function clearAuthBlock(): Promise<{ wasBlocked: boolean, drained: boolean, pending: number }> {
  const wasBlocked = _authBlocked
  _authBlocked = false
  _syncSize()
  const done = () => ({ wasBlocked, drained: _pendingSize.value === 0, pending: _pendingSize.value })
  if (_pendingSize.value === 0) return Promise.resolve(done())
  saveState.value = 'pending'
  return Promise.resolve(retryPendingSaves()).then(done, done)
}

/**
 * 送信せずに未送信キューへ入れる（端末へも書く）。
 *
 * 認証失効の瞬間に「まだ送っていないデバウンス中の変更」を、無効なトークンで
 * 送りつけずに失効時点の店舗へ紐付けて残すために使う（App の失効ハンドラ）。
 * 再ログイン後の drain が改めて送る。
 *
 * @param {string} kind    _ENDPOINT のキー（config / inventory / snapshot / order / movement）
 * @param {object} payload 保存内容
 * @param {object} opts    { shopCode, resourceId }
 */
export function queuePendingSave(kind: unknown, payload: unknown, { shopCode: code = shopCode.value, resourceId }: { shopCode?: string, resourceId?: unknown } = {}): boolean {
  if (!isSaveKind(kind) || !code || payload == null) return false
  _enqueue(kind, code, resourceId ?? _resourceId(kind, payload), _nextRev(), payload)
  _persistPending()
  if (code === shopCode.value) saveState.value = 'pending'
  return true
}

/**
 * 保存の共通処理。直接送ってみて、失敗したらキューへ入れる。
 *
 * 同じ対象への保存は**直列化する**。A→Bの順に投げても応答がB→Aの順で返ると、
 * サーバーへ届く順まで入れ替わって古いAが最終値になりうる。Aが決着してからBを送る。
 * キューの再送も同じレーンを通るので、再送と直接保存も入れ替わらない。
 *
 * **generation / shopCode / 認証主体は、ここ（＝論理要求を作った時点）で確定させる。**
 * 実際の送信はレーン待ちのぶんだけ後になるため、送信開始時に読み直すと
 * 「旧アカウントで作った保存が、新しいトークン・新しい店舗の文脈で送られる」ことが起きる。
 *
 * @returns {Promise<{ ok: boolean, result: any }>} ok = サーバーへ保存済み
 */
function _save(kind: SaveKind, resourceId: unknown, payload: unknown): Promise<SaveResult> {
  if (!shopCode.value || !BASE) return Promise.resolve({ ok: false, result: null })
  const code = shopCode.value
  const key  = _key(kind, code, resourceId)
  // 待っている古い版があれば、変えた項目を合わせて送る（成功すると古い版は捨てられるため）
  const waiting = _queue.get(key)
  if (waiting) payload = _mergePatch(waiting.payload, payload)
  const ticket: Ticket = {
    kind, code, resourceId, payload,
    rev:        _nextRev(),
    generation: _saveGeneration,
    identity:   _authIdentity(),
  }
  return _lane(key, () => _sendOnce(ticket))
}

async function _sendOnce({ kind, code, resourceId, payload, rev, generation, identity }: Ticket): Promise<SaveResult> {
  const ep = _ENDPOINT[kind]
  // アカウント切替で捨てられた要求は送らない（別アカウントへ書き込まない）。
  // resetAccountData が旧店舗ぶんを破棄済みなので、キューへも戻さない。
  if (generation !== _saveGeneration) return { ok: false, result: null }
  // 店舗または認証主体が作成時から変わっている。新しい資格情報で旧要求を送らず、
  // 作成時点の店舗の未送信キューへ確定する。同じ店舗へ戻れば drain が改めて送る。
  if (code !== shopCode.value || identity !== _authIdentity()) {
    _enqueue(kind, code, resourceId, rev, payload)
    _settle()
    return { ok: false, result: null }
  }
  saveState.value = 'saving'
  try {
    const result = await _api(ep.path(code, payload), { method: ep.methodOf?.(payload) ?? ep.method, body: JSON.stringify(payload) })
    if (generation !== _saveGeneration) return { ok: false, result: null }
    _noteSent(kind, payload)
    // 自分より古い待ち項目を捨てる（古い版で上書きされるのを防ぐ）
    _ack(kind, code, resourceId, rev)
    _settle()
    return { ok: true, result }
  } catch (err) {
    // アカウント切替（別店舗ログイン・削除）だけが「捨ててよい」。
    // shopCode が空になっただけの状態（401の失効ハンドラ）では捨てない。
    // ここで捨てると 401 を起こした最新版そのものが失われる。
    if (generation !== _saveGeneration) return { ok: false, result: null }
    const cls = _classify(err)
    if (cls === 'permanent') {
      if (kind !== 'mark') _reject(kind, code, resourceId, err)   // ✓は押した画面がその場で知らせる
      _settle()
      // 呼び出し側が拒否の理由で分岐できるように返す（例: 確定済みの棚卸 snapshot_locked）
      return { ok: false, result: null, rejected: { status: _field(err, 'status') ?? null, code: _field(err, 'code') ?? null, message: String(_field(err, 'message') ?? '') } }
    }
    if (cls === 'auth') _authBlocked = true
    _enqueue(kind, code, resourceId, rev, payload)
    // 現在の店舗ぶんの件数から状態を決める（401 直後は shopCode が空なので idle に戻る）
    _settle()
    _scheduleRetry()
    return { ok: false, result: null }
  }
}

// ── 設定は変えたところだけ送る（SYNC-1b・D-053・User決定 2026-12-03）──
// 以前は丸ごと送り、サーバーはそのまま置き換えた。古い設定を持つ端末の保存で、他の人の変更（発注点・並べ方など）が黙って戻った。
// サーバーから受けて手元に当てた設定（端末の形）と版を覚えておき、そこからの差分だけを送る。
// サーバーが版を返さない（古い Worker）・まだ読んでいないときは、これまでどおり丸ごと。
let _cfgBase: { config: unknown, version: number } | null = null
/** サーバーの設定を手元に当てた直後に呼ぶ（config は当てた後の手元を serialize したもの） */
export function noteConfigBase(config: unknown, version: unknown): void {
  const v = Number(version)
  _cfgBase = config && typeof config === 'object' && Number.isFinite(v) ? { config: JSON.parse(JSON.stringify(config)), version: v } : null
}
export function _configBase(): { config: unknown, version: number } | null { return _cfgBase }
type RebaseHook = (config: Record<string, unknown>, version: unknown, sent: unknown) => void
let _cfgRebaseHook: RebaseHook | null = null
/** 保存の間に他の人が設定を変えていた: (サーバーの重ねた設定, 版, 送った手元) を受けて手元をそろえる（App） */
export function setConfigRebaseHook(fn: RebaseHook | null | undefined): void { _cfgRebaseHook = typeof fn === 'function' ? fn : null }

export async function saveConfigToD1(configData: unknown): Promise<boolean> {
  const base = _cfgBase
  if (base) {
    const patch = diffConfig(base.config, configData)
    if (!patch) return true
    const r = await _save('config', '', { _patch: patch, _base: base.version })
    if (r.ok) {
      const res = readConfigSaveResult(r.result)   // config は _version を除いたサーバーの設定
      if (res.config) {
        noteConfigBase(configData, res.version)   // 仮。フックがサーバーの設定を当てて置き直す
        try { _cfgRebaseHook?.(res.config, res.version, configData) } catch { /* そろえられなくても保存はできている */ }
      } else if (Number.isFinite(Number(res.version))) {
        noteConfigBase(configData, res.version)
      }
      return true
    }
    // 差分を受け付けない（古い Worker の 404 など）: 丸ごとで送り直す
    if (r.rejected && (r.rejected.status === 404 || r.rejected.status === 405)) { _cfgBase = null; return saveConfigToD1(configData) }
    return false
  }
  return (await _save('config', '', configData)).ok
}

export async function saveInventoryToD1(inventoryData: unknown): Promise<boolean> {
  return (await _save('inventory', '', inventoryData)).ok
}

/**
 * スナップショットを D1 へ保存する。
 *
 * 識別子は **sessionId**。日付にすると同じ日の2回目の棚卸が1回目のキュー項目を
 * 潰し、片方がサーバーへ届かないまま消えていた。sessionId を持たない legacy 行
 * （過去取込・旧データ）だけ日付へ落とす。D1 側の一意制約も同じ形（migration 0012）。
 *
 * @returns {Promise<{ ok: boolean, result: any }>}
 *   ok = D1へ保存済み。result はサーバー応答（serverRevision / serverSavedAt）。
 *   ok:false は未送信キューへ入れた（端末には残る）ことを意味する。
 */
export async function saveSnapshotToD1(snapshot: unknown): Promise<SaveResult> {
  return _save('snapshot', _resourceId('snapshot', snapshot), snapshot)
}

export async function saveOrderToD1(order: unknown): Promise<boolean> {
  return (await _save('order', _resourceId('order', order), order)).ok
}


export async function saveMovementToD1(movement: unknown): Promise<boolean> {
  return (await _save('movement', _resourceId('movement', movement), movement)).ok
}


// やることの保存の返事を受け取る（SYNC-1: 重ねた結果・消されていた・同じところを先に直されていた）
type TaskResultHook = (task: unknown, result: unknown) => void
let _taskResultHook: TaskResultHook | null = null
export function setTaskResultHook(fn: TaskResultHook | null | undefined): void { _taskResultHook = typeof fn === 'function' ? fn : null }
function _taskResult(task: unknown, result: unknown): void { try { _taskResultHook?.(task, result) } catch { /* 返事の扱いで保存を失敗にしない */ } }
export async function saveTaskToD1(task: unknown): Promise<boolean> {
  const r = await _save('task', _resourceId('task', task), task)
  if (r.rejected) _taskResult(task, { rejected: true })
  else if (r.ok && r.result) _taskResult(task, r.result)
  return r.ok
}

/** ルーティンの✓・「今日はなし」・外す。印はサーバーで合流させる。届かなければ未送信として残す */
export async function saveMarkToD1(mark: unknown): Promise<SaveResult> {
  if (!shopCode.value || !BASE) throw new Error('店舗にログインしていません')
  return _save('mark', _resourceId('mark', mark), mark)
}

// アカウント削除・切替時に、旧店舗の未送信データと再送タイマーを破棄する。
// generation更新により、既に待機中の通信が後から失敗してもqueueを復活させない。
export function resetAccountData(): void {
  _saveGeneration++
  _queue.clear()
  _inflight.clear()
  _resetRev()
  _authBlocked = false
  if (_retryTimer) { clearTimeout(_retryTimer); _retryTimer = null }
  activeRoom.value = null
  saveState.value = 'idle'
  saveFailures.value = 0
  pendingPersisted.value = true
  unpersistedCount.value = 0
  rejectedSaves.value = []
  _syncSize()
  try { localStorage.removeItem(STORAGE_KEYS.pendingSaves) } catch { /* 端末に保存できない・読めないときは諦める */ }
  try { localStorage.removeItem(STORAGE_KEYS.rejectedSaves) } catch { /* 端末に保存できない・読めないときは諦める */ }
}
