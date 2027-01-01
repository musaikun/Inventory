// 参加・つながり直し（joined）の処理（REF-001 で useSync.js の _handleMessage から移した）。
// 初回のゲストはルームに揃える・ホストの新規接続は手元を正とする・つながり直しは品目ごとに重ね合わせる。
// ルームから届いた値は unknown のまま受け、表・配列・数・文字に絞ってから使う。
import type { ReceivedRoomServerMsg } from '../../../shared/wsMessage.js'
import { deviceName } from './useDeviceId.js'
import { state, conn } from './syncState.js'
import { unsentChanges, forgetChange, holdChange, resetOutbox, isOtherSession, outboxJoined } from './syncOutbox.js'
import type { Change } from './syncOutbox.js'
import { hooks } from './syncHooks.js'
import { isRecord } from './configShape.js'
import { resolveOfflineItem } from './syncMerge.js'
import type { MergeEntry } from './syncMerge.js'
import { mergeAuditLog } from './syncAudit.js'
import { saveHostToken } from './syncRoomApi.js'
import { messages } from './syncPresence.js'
import { putConflict, publishConflicts, clearConflicts, setLocks, conflictCount, isWaiting, waitingItems, isAnswered, endWaiting, askAgain } from './syncConflicts.js'
import { syncConflictLock, broadcastUpdate, broadcastNote, withdrawConflict, askHost, sendConflictNotices } from './syncSend.js'
import { textOf } from './syncItemMsgs.js'
import { refreshParticipants } from './syncRoomMsgs.js'

type Msg<T extends ReceivedRoomServerMsg['type']> = Extract<ReceivedRoomServerMsg, { type: T }>

/** 在庫の1品目（ルームの値・端末の値。比べる項目と、知らせに使う入れた人） */
type Entry = MergeEntry & { enteredBy?: unknown }

const _table = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {})

/**
 * つながり直したとき、オフライン中の分岐を品目ごとに解決する（ホスト・ゲスト共通。消失・分岐・再送レースを防ぐ）。
 * 相手の変更はルームの版（discRev）、自分の変更は時刻（disc）で見る（SYNC-005）。
 * 「自分だけ変更」は再送信、「相手だけ変更」はサーバー値を適用、「両方が変更して値が違う」は競合として扱う。
 *   ホスト: 自分の競合キューへ積み、UI（sum/mine/theirs）で確定する。
 *   ゲスト: 解決権はホスト側にあるため、自分の値をロックしてホストへ競合を通知する
 *           （ライブ競合と同じ経路。ホストが確定 → update をブロードキャスト → 反映）。
 */
/** オフライン中に両方が変えた品目。ホストは自分のキューへ（積んだら true）、ゲストはホストへ知らせて止める */
function _reconnectConflict(name: string, local: Entry, server: Entry): boolean {
  if (state.mode === 'hosting') {
    putConflict({ ingredient: name, remoteQty: server.qty, remoteUnit: server.unit ?? '', remoteBy: server.enteredBy ?? '', local })
    hooks.onConflictNotify?.(name, server.enteredBy ?? '')
    return true
  }
  // fromName は**この端末（ゲスト自身）**の名前。ホストは「相手: fromName が入れた guestQty」と出す。
  // 以前は server.enteredBy（相手側の値を入れた人）を送り、ホストのカードが「オーナー: 4」と取り違えていた（2026-11-27）
  askHost(name, { fromName: textOf(local.enteredBy) || deviceName.value || '', guest: { qty: local.qty, unit: textOf(local.unit) }, host: { qty: server.qty, unit: textOf(server.unit) } }, server.rev)
  return false
}

/** 品目ごとに、ルームで最後に「未入力に戻した」時刻（その後に入れ直した品目は載せない）。操作ログは古い順 */
function _removedAt(log: unknown): Map<string, number> {
  const out = new Map<string, number>()
  for (const e of Array.isArray(log) ? log : []) {
    if (!isRecord(e) || typeof e.ingredient !== 'string') continue
    if (e.action === 'remove') out.set(e.ingredient, Number(e.timestamp ?? 0))
    else if (e.action === 'new' || e.action === 'add' || e.action === 'overwrite') out.delete(e.ingredient)
  }
  return out
}

/** 見ていない間にほかの人が未入力へ戻した品目を、手元からも外す。その後に手元で入れた数は残す */
function _dropRemoved(serverInv: Record<string, unknown>, log: unknown): void {
  const localInv = hooks.getInventory?.() ?? {}
  const unsent = new Set(unsentChanges().map(([name]) => name))   // _settleAllUnsent が決める
  for (const [name, at] of _removedAt(log)) {
    const local = Object.hasOwn(localInv, name) ? localInv[name] : undefined
    if (!isRecord(local) || Object.hasOwn(serverInv, name) || unsent.has(name)) continue
    if (Number(local.updatedAt ?? 0) <= at) hooks.onItemRemove?.(name, at)
  }
}

/** ゲスト: 答えを待っていた競合のうち、切れている間にルームの値が変わった分はその値に揃える */
function _settleWaiting(serverInv: Record<string, unknown>): void {
  const localInv = hooks.getInventory?.() ?? {}
  for (const name of waitingItems()) {
    const raw = Object.hasOwn(serverInv, name) ? serverInv[name] : undefined
    const server = isRecord(raw) ? raw : undefined
    if (!isAnswered(name, server)) continue
    endWaiting(name)
    _adopt(name, server, Number(_table(localInv[name]).updatedAt ?? 0))
  }
  askAgain()
}

/** 1品目のつながり直し。ホストの競合キューに積んだら true */
function _reconnectItem(name: string, local: Entry | undefined, server: Entry | undefined, disc: number, discRev: number | null): boolean {
  switch (resolveOfflineItem(local, server, disc, discRev)) {
    case 'conflict':
      // conflict は両方があるときだけ
      return !!local && !!server && _reconnectConflict(name, local, server)
    case 'local':
      // 数でない数量はルームが捨てるので送らない
      if (local && typeof local.qty === 'number') broadcastUpdate(name, local.qty, textOf(local.unit), textOf(local.enteredBy))
      return false
    case 'server':
      if (server) hooks.onItemUpdate?.(name, server.qty, server.unit ?? '', server.enteredBy ?? '', server.updatedAt)
      if (typeof server?.rev === 'number' && discRev !== null && server.rev > discRev) withdrawConflict(name)
      return false
    default:
      return false
  }
}

/** ルームが受けた変更の id と、そのときの版 */
function _appliedOf(v: unknown): Map<string, unknown> {
  const out = new Map<string, unknown>()
  for (const row of Array.isArray(v) ? v : []) if (Array.isArray(row) && typeof row[0] === 'string') out.set(row[0], row[1])
  return out
}

/** この変更をしたとき見ていなかった他の人の変更が、ルームにあるか */
function _changedByOthers(c: Change, server: Entry, applied: Map<string, unknown>): boolean {
  // 今の値は、返事が来る前に置き換えた自分の変更
  if (c.prior.some(id => applied.has(id) && applied.get(id) === server.rev)) return false
  if (typeof server.rev === 'number' && c.base !== null) return server.rev > c.base
  return Number(server.updatedAt ?? 0) > c.at
}

/** ルームの値に揃える。mine = 手元で変えた時刻。それより新しい印を付けないと、同じ端末の別のタブが手元の変更の方を残す */
function _adopt(name: string, server: Entry | undefined, mine: number): void {
  forgetChange(name)
  if (server) hooks.onItemUpdate?.(name, server.qty, server.unit ?? '', server.enteredBy ?? '', Math.max(Number(server.updatedAt ?? 0), mine + 1))
  else hooks.onItemRemove?.(name)
}

/** もうルームで決まっているか。受けていた・競合で止めていた分に答えが出ている（消えたか、ゲストで値が変わった）・同じ値 */
function _isDecided(c: Change, server: Entry | undefined, applied: Map<string, unknown>): boolean {
  if (applied.has(c.id)) return true
  if (c.held && (!server || (state.mode === 'joining' && _changedByOthers(c, server, applied)))) return true
  return !!server && c.qty !== null && server.qty === c.qty && textOf(server.unit) === c.unit
}

/** 届いたか分からない変更を1つ決める（SYNC-006）。残した分は、この後 outboxJoined が送る。ホストの競合に積んだら true */
function _settleUnsent(name: string, c: Change, server: Entry | undefined, applied: Map<string, unknown>): boolean {
  if (_isDecided(c, server, applied)) { _adopt(name, server, c.at); return false }
  const changed = !!server && (c.held || _changedByOthers(c, server, applied))
  if (c.qty === null) {
    // 未入力に戻した。その間に他の人が数えていれば、その数を残す
    if (!server || changed) _adopt(name, server, c.at)
    else hooks.onItemRemove?.(name, c.at)
    return false
  }
  const shown = hooks.getInventory?.()?.[name]
  if (!isRecord(shown) || shown['qty'] !== c.qty) hooks.onItemUpdate?.(name, c.qty, c.unit, c.enteredBy, c.at)
  if (!changed || !server) return false
  holdChange(name, server.rev)
  return _reconnectConflict(name, { qty: c.qty, unit: c.unit, enteredBy: c.enteredBy, updatedAt: c.at }, server)
}

function _settleAllUnsent(serverInv: Record<string, unknown>, applied: Map<string, unknown>): void {
  let hostConflicts = 0
  for (const [name, c] of unsentChanges()) {
    if (isWaiting(name)) continue   // ホストの答えを待っている
    const raw = Object.hasOwn(serverInv, name) ? serverInv[name] : undefined
    if (_settleUnsent(name, c, isRecord(raw) ? raw : undefined, applied)) hostConflicts++
  }
  if (hostConflicts > 0) publishConflicts()
}

export function mergeOnReconnect(serverInv: Record<string, unknown>, disc: number, discRev: number | null = null): void {
  const localInv = { ...(hooks.getInventory?.() ?? {}) }
  const names = new Set([...Object.keys(localInv), ...Object.keys(serverInv)])
  for (const [name] of unsentChanges()) names.delete(name)   // 届いたか分からない変更は _settleAllUnsent が決める
  for (const name of waitingItems()) names.delete(name)        // ホストの答えを待っている
  let hostConflicts = 0
  for (const name of names) {
    const rawLocal = localInv[name], rawServer = serverInv[name]
    const local: Entry | undefined = isRecord(rawLocal) ? rawLocal : undefined
    const server: Entry | undefined = isRecord(rawServer) ? rawServer : undefined
    if (_reconnectItem(name, local, server, disc, discRev)) hostConflicts++
  }
  if (hostConflicts > 0) publishConflicts()
}

/** ルームの在庫をそのまま取り込む（値が表でない品目は飛ばす） */
function _takeInventory(serverInv: Record<string, unknown>): void {
  for (const [ingredient, entry] of Object.entries(serverInv)) {
    if (!isRecord(entry)) continue
    hooks.onItemUpdate?.(ingredient, entry.qty, entry.unit ?? '', entry.enteredBy ?? '', entry.updatedAt)
  }
}

/**
 * 発注数と備考（ホストの新規接続のときは呼ばない）。
 * 発注数のスナップショット同期。在庫と同じく、ホストが自分の下書きを正とする
 * 新規接続（skipInventory）のときは適用しない。それ以外（ゲスト参加・再接続）は
 * DO の共有状態へ揃える。
 * 備考。ルームの分を取り込み、手元にしか無い（オフライン中に書いた等）ものは送り直す
 */
function _takeOrdersAndNotes(msg: Msg<'joined'>, reconnecting: boolean): void {
  if (isRecord(msg.orders)) hooks.onOrdersSnapshot?.(msg.orders)
  const serverNotes = _table(msg.notes)
  hooks.onNotesSnapshot?.(serverNotes)
  if (!reconnecting) return
  for (const [item, n] of Object.entries(hooks.getNotes?.() ?? {})) {
    const mine = _table(n), theirs = _table(serverNotes[item])
    if (Number(mine.at ?? 0) > Number(theirs.at ?? 0) && (mine.text || theirs.text)) {
      broadcastNote(item, typeof mine.text === 'string' ? mine.text : '')
    }
  }
}

/** ゲストの参加: ルームの品目リストと再数の印に揃える */
function _takeGuestSetup(msg: Msg<'joined'>): void {
  const config = _table(msg.config)
  if (Array.isArray(config.order) && config.order.length) {
    hooks.onConfigReceived?.(msg.config)
  } else {
    hooks.onResetConfig?.()
  }
  const serverFlags = _table(msg.recountFlags)
  const localFlags  = hooks.getRecountFlags?.() ?? {}
  for (const item of Object.keys(localFlags)) {
    if (!serverFlags[item]) hooks.onRecountFlag?.(item, false)
  }
  for (const [item, info] of Object.entries(serverFlags)) {
    const flag = _table(info)
    hooks.onRecountFlag?.(item, true, flag.by ?? '', flag.at)
  }
}

/** 在庫・発注数・備考を取り込む（ホストの新規接続では呼ばない。つながり直しは必ず呼ぶ） */
function _takeShared(msg: Msg<'joined'>, serverInv: Record<string, unknown>, reconnecting: boolean): void {
  _settleWaiting(serverInv)
  _dropRemoved(serverInv, msg.auditLog)
  if (reconnecting) mergeOnReconnect(serverInv, conn.discAt, conn.discRev)
  else _takeInventory(serverInv)
  _settleAllUnsent(serverInv, _appliedOf(msg.applied))
  _takeOrdersAndNotes(msg, reconnecting)
}

/** 届いていない変更の控えと競合を、このルームに合わせる。別の棚卸の分は持ち込まない */
function _prepareOutbox(msg: Msg<'joined'>): void {
  const expected = conn.expectedSessionId
  if ((expected && expected !== msg.sessionId) || isOtherSession(msg.sessionId)) { resetOutbox(msg.sessionId); clearConflicts(); publishConflicts() }
  conn.expectedSessionId = null
  conn.acks = Array.isArray(msg.applied)
}

/** 切れている間の「止める・外す」は届いていない。自分が抱えている分だけにして、ホストは今の一覧を、ゲストは答え待ちを送り直す */
function _resumeConflicts(reconnecting: boolean): void {
  setLocks([])
  if (state.mode !== 'hosting') sendConflictNotices()
  else if (reconnecting || conflictCount() > 0) syncConflictLock()
}

export function onJoined(msg: Msg<'joined'>): void {
  // 在庫は品目名→値の表。表でなければ空、値が表でない品目は飛ばす（1つの崩れで参加の処理全体を止めない）
  const serverInv = _table(msg.inventory)

  // 切断からの復帰（ホスト・ゲスト共通）。初回接続は conn.disconnectedAt === 0。
  const reconnecting = conn.disconnectedAt > 0 && !conn.freshGuest
  conn.freshGuest = false

  // 初回参加のゲストのみローカルを破棄してホスト状態を採用する。
  // 再接続ではオフライン中の入力を mergeOnReconnect で保全するため破棄しない。
  if (state.mode === 'joining' && !reconnecting) {
    hooks.onClearInventory?.()
  }

  // ホスト新規接続（conn.disconnectedAt=0）の場合、DO在庫を適用するのは
  // _reconnectToRoom が「同一セッション」と判断して設定した期待IDと一致する時のみ。
  // 新規セッション作成・別セッション復帰では DO の旧在庫をスキップし、
  // ローカル在庫（ホストが入力済みのデータ）を正とする。
  const skipInventory = state.mode === 'hosting'
    && conn.disconnectedAt === 0
    && (!conn.expectedSessionId || msg.sessionId !== conn.expectedSessionId)
  _prepareOutbox(msg)

  if (!skipInventory) _takeShared(msg, serverInv, reconnecting)

  conn.disconnectedAt = 0
  conn.discAt = 0; conn.discRev = null
  // joined は全体を渡すので、ここからの版
  conn.lastRev = typeof msg.rev === 'number' && Number.isFinite(msg.rev) ? msg.rev : 0

  state.guestsClosed = !!msg.guestsClosed
  state.actorId = msg.actorId || null
  refreshParticipants(msg.participants ?? [])

  if (state.mode === 'joining') _takeGuestSetup(msg)
  if (Array.isArray(msg.messages)) {
    messages.splice(0, messages.length, ...msg.messages)
  }
  // 在庫をスキップした場合は監査ログもスキップ（ホスト自身のログを保持）
  if (!skipInventory) mergeAuditLog(msg.auditLog)
  state.isSessionActive = !!msg.isSessionActive
  state.sessionId       = msg.sessionId ?? null
  if (msg.hostToken) saveHostToken(msg.hostToken, state.roomType)
  outboxJoined(msg.sessionId, conn.lastRev)
  _resumeConflicts(reconnecting)
}
