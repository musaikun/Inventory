// 参加・つながり直し（joined）の処理（REF-001 で useSync.js の _handleMessage から移した）。
// 初回のゲストはルームに揃える・ホストの新規接続は手元を正とする・つながり直しは品目ごとに重ね合わせる。
// ルームから届いた値は unknown のまま受け、表・配列・数・文字に絞ってから使う。
import type { ReceivedRoomServerMsg } from '../../../shared/wsMessage.js'
import { deviceName } from './useDeviceId.js'
import { state, conn } from './syncState.js'
import { hooks } from './syncHooks.js'
import { isRecord } from './configShape.js'
import { resolveOfflineItem } from './syncMerge.js'
import type { MergeEntry } from './syncMerge.js'
import { mergeAuditLog } from './syncAudit.js'
import { saveHostToken } from './syncRoomApi.js'
import { messages } from './syncPresence.js'
import { lockedIngredients, putConflict, publishConflicts } from './syncConflicts.js'
import { syncConflictLock, broadcastUpdate, broadcastNote, broadcastConflictNotify } from './syncSend.js'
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
  lockedIngredients.add(name)
  // fromName は**この端末（ゲスト自身）**の名前。ホストは「相手: fromName が入れた guestQty」と出す。
  // 以前は server.enteredBy（相手側の値を入れた人）を送り、ホストのカードが「オーナー: 4」と取り違えていた（2026-11-27）
  broadcastConflictNotify(name, { fromName: textOf(local.enteredBy) || deviceName.value || '', guest: { qty: local.qty, unit: textOf(local.unit) }, host: { qty: server.qty, unit: textOf(server.unit) } })
  return false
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
      return false
    default:
      return false
  }
}

export function mergeOnReconnect(serverInv: Record<string, unknown>, disc: number, discRev: number | null = null): void {
  const localInv = { ...(hooks.getInventory?.() ?? {}) }
  const names = new Set([...Object.keys(localInv), ...Object.keys(serverInv)])
  let hostConflicts = 0
  for (const name of names) {
    const rawLocal = localInv[name], rawServer = serverInv[name]
    const local: Entry | undefined = isRecord(rawLocal) ? rawLocal : undefined
    const server: Entry | undefined = isRecord(rawServer) ? rawServer : undefined
    if (_reconnectItem(name, local, server, disc, discRev)) hostConflicts++
  }
  if (hostConflicts > 0) {
    publishConflicts()
    syncConflictLock()
  }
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

export function onJoined(msg: Msg<'joined'>): void {
  // 在庫は品目名→値の表。表でなければ空、値が表でない品目は飛ばす（1つの崩れで参加の処理全体を止めない）
  const serverInv = _table(msg.inventory)

  // 切断からの復帰（ホスト・ゲスト共通）。初回接続は conn.disconnectedAt === 0。
  const reconnecting = conn.disconnectedAt > 0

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
  conn.expectedSessionId = null

  if (reconnecting) mergeOnReconnect(serverInv, conn.discAt, conn.discRev)
  else if (!skipInventory) _takeInventory(serverInv)
  if (!skipInventory) _takeOrdersAndNotes(msg, reconnecting)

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
}
