// まだルームが受けたと返事していない在庫の変更（SYNC-006）。返事（rev の id）が来るまで端末に残し、送り直す。
// - 品目ごとに最後の1つだけ持つ（数は足した後の値なので、途中の分は要らない）。qty が null は「未入力に戻した」
// - 置き場は localStorage（再読み込みをまたぐ・同じブラウザの別のタブと共有）。書けなければメモリで続ける
// - ルームは受けた変更の id を覚えていて、同じ id は2回当てない。だから何度送ってもよい
// - id を返さない古い Worker（joined に applied が無い）では、送った時点で送れたとみなす（前と同じ）
import { sendRoomClientMsg } from '../../../shared/wsMessage.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { serverNow } from '../utils/clock.js'
import { TAB_ID } from '../utils/tabId.js'
import { state, conn } from './syncState.js'
import { hooks } from './syncHooks.js'
import { isRecord } from './configShape.js'

/** 届いたか分からない1つの変更 */
export interface Change {
  id: string
  qty: number | null
  unit: string
  enteredBy: string
  isAdd: boolean
  at: number
  /** 変えたときに見ていたルームの版。これより新しければ、見ていない間に他の人が変えている。null = 分からない */
  base: number | null
  /** 返事が来る前に置き換えた、自分の前の変更の id */
  prior: string[]
  tab: string
  /** 競合になり、人が選ぶのを待っている。選ぶまで送らない */
  held: boolean
}
interface Box { sid: string | null, rev: number | null, items: Map<string, Change> }

export const RETRY_MS = 4000            // 返事が無いとき送り直すまで
const DEAD_MS = 12_000                  // 送ったのに何も届かない時間。これを過ぎたら接続は死んでいるとみなす
const WINDOW_MS = 2_200                 // ルームの制限の窓（WS_RATE_WINDOW_MS）より少し長く取る
const MAX_PER_WINDOW = 50               // 同 WS_RATE_MAX_CHANGES の半分
const MAX_PER_WINDOW_OLD = 12           // 古い Worker は全部の種類で20件（WS_RATE_MAX_MSG）
const MAX_PRIOR = 10

const _num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const _str = (v: unknown): string => (typeof v === 'string' ? v : '')
const _empty = (sid: string | null = null): Box => ({ sid, rev: null, items: new Map() })

// ── 端末に残す ──────────────────────────────────────────────
let _key = '', _raw: string | null = null, _box = _empty(), _memoryOnly = false

function _parseChange(v: unknown): Change | null {
  if (!isRecord(v) || !_str(v['id'])) return null
  return {
    id: _str(v['id']), qty: _num(v['qty']), unit: _str(v['unit']), enteredBy: _str(v['enteredBy']), isAdd: v['isAdd'] === true,
    at: _num(v['at']) ?? 0, base: _num(v['base']), tab: _str(v['tab']), held: v['held'] === true,
    prior: Array.isArray(v['prior']) ? v['prior'].filter((x): x is string => typeof x === 'string') : [],
  }
}
function _parse(raw: string | null): Box {
  const box = _empty()
  let v: unknown = null
  try { v = JSON.parse(raw ?? 'null') } catch { /* 読めなければ空 */ }
  if (!isRecord(v)) return box
  box.sid = _str(v['sid']) || null
  box.rev = _num(v['rev'])
  for (const row of Array.isArray(v['items']) ? v['items'] : []) {
    const c = Array.isArray(row) ? _parseChange(row[1]) : null
    if (c && Array.isArray(row) && typeof row[0] === 'string') box.items.set(row[0], c)
  }
  return box
}
/** 今のルームの控え。別のタブが書いていれば読み直す */
function _read(): Box {
  const key = `${STORAGE_KEYS.syncOutboxPrefix}${state.roomCode ?? ''}:${state.roomType}`
  if (key === _key && _memoryOnly) return _box
  let raw: string | null = null
  try { raw = localStorage.getItem(key) } catch { /* 読めなければ空 */ }
  if (key !== _key || raw !== _raw) { _box = _parse(raw); _key = key; _raw = raw; _memoryOnly = false }
  return _box
}
function _write(box: Box): void {
  _box = box
  const raw = JSON.stringify({ sid: box.sid, rev: box.rev, items: [...box.items] })
  if (raw === _raw && !_memoryOnly) return
  try { localStorage.setItem(_key, raw); _raw = raw; _memoryOnly = false } catch { _memoryOnly = true }
}

// ── 中身 ───────────────────────────────────────────────────
/** いま数えている棚卸の ID（つなぐ前は、これから入るもの） */
function _sessionId(): string | null {
  return _str(state.mode === 'joining' ? conn.joinSessionId : conn.expectedSessionId ?? state.sessionId) || null
}
/** 別の棚卸になった。前の分は捨てる */
export function resetOutbox(sid: unknown): void {
  _read()
  _write({ ..._empty(_str(sid) || null), rev: conn.lastRev })
}
/** 控えが、この棚卸のものではないか（どちらかが分からなければ同じとみなす） */
export function isOtherSession(sid: unknown): boolean {
  const mine = _read().sid
  return !!mine && !!sid && mine !== sid
}
/** ルームの版を進める（届いた版が数で、今より新しいときだけ）。再読み込みの後の入力でも比べられるように端末に残す */
export function noteRev(rev: unknown): void {
  if (typeof rev !== 'number' || !Number.isFinite(rev) || rev <= conn.lastRev) return
  conn.lastRev = rev
  if (state.mode === 'idle') return
  const box = _read()
  box.rev = rev
  _write(box)
}
let _made = 0
/** 変更を控えに入れて送る。qty が null は「未入力に戻した」 */
export function putChange(item: string, c: { qty: number | null, unit?: string, enteredBy?: string, isAdd?: boolean }): void {
  let box = _read()
  const sid = _sessionId()
  if (sid && box.sid && sid !== box.sid) box = _empty(sid)
  const old = box.items.get(item)
  box.items.delete(item)
  box.items.set(item, {
    id: `${TAB_ID}-${(++_made).toString(36)}`, qty: c.qty, unit: c.unit ?? '', enteredBy: c.enteredBy ?? '', isAdd: !!c.isAdd,
    at: serverNow(), base: box.rev, prior: old ? [...old.prior, old.id].slice(-MAX_PRIOR) : [], tab: TAB_ID, held: false,
  })
  _write(box)
  pump()
}
/** まだ届いていない変更があるか（人が選ぶのを待っている分は除く） */
export function isUnsent(item: string): boolean {
  const c = _read().items.get(item)
  // 控えは別のタブが先に消すことがある（そのタブへの中継が先に届いたとき）。このタブへの返事がまだなら、届いていない
  return c ? !c.held : [..._sent.values()].some(s => s.item === item)
}
export const unsentChanges = (): [string, Change][] => [..._read().items]

/** もう送らない（他の値に決まった・ルームが受けていた） */
export function forgetChange(item: string): void {
  const box = _read()
  if (box.items.delete(item)) _write(box)
}
/** 人が選ぶまで送らない。rev = ぶつかった相手の値の版（これより新しくなれば、答えが出ている） */
export function holdChange(item: string, rev: unknown): void {
  const box = _read(), c = box.items.get(item)
  if (!c) return
  box.items.set(item, { ...c, held: true, base: _num(rev) ?? c.base })
  _write(box)
}
/** ルームが受けた。戻り値 = まだ待っていた変更の品目 */
export function ackChange(id: unknown): string | null {
  if (typeof id !== 'string') return null
  _sent.delete(id)
  for (const [item, c] of _read().items) if (c.id === id) { forgetChange(item); return item }
  return null
}

// ── 送る ───────────────────────────────────────────────────
const _sent = new Map<string, { item: string, first: number, last: number }>()   // この接続で送った id と時刻
let _windowAt = 0, _count = 0, _later: ReturnType<typeof setTimeout> | null = null, _heardAt = 0

/** 何か届いた（接続は生きている） */
export function heard(): void { _heardAt = Date.now() }

/** 新しい接続を張る・切れた。参加の返事（outboxJoined）まで送らない */
export function outboxOffline(): void {
  conn.joined = false
  _sent.clear()
  if (_later) { clearTimeout(_later); _later = null }
}
/** 参加した。残っている分を全部送る */
export function outboxJoined(sid: unknown, rev: number): void {
  const box = _read()
  box.sid = _str(sid) || box.sid
  box.rev = rev
  _write(box)
  conn.joined = true
  pump(true)
}
function _hasBudget(): boolean {
  const now = Date.now()
  if (now - _windowAt >= WINDOW_MS) { _windowAt = now; _count = 0 }
  if (_count >= (conn.acks ? MAX_PER_WINDOW : MAX_PER_WINDOW_OLD)) return false
  _count++
  return true
}
function _isDue(c: Change, all: boolean): boolean {
  if (c.held) return false
  const s = _sent.get(c.id)
  if (s) return Date.now() - s.last >= RETRY_MS
  // 別のタブの分は、そのタブが送る。閉じたらしいときだけ引き取る
  return all || c.tab === TAB_ID || serverNow() - c.at >= RETRY_MS
}
/** 別のタブの分を引き取って送った。送った接続には中継が返らないので、このタブの画面にも当てる */
function _showHere(item: string, c: Change): void {
  if (c.qty === null) hooks.onItemRemove?.(item, c.at)
  else hooks.onItemUpdate?.(item, c.qty, c.unit, c.enteredBy, c.at)
}
/** 送れる分を送る。制限に当たったら続きを後で送る */
export function pump(all = false): void {
  const ws = conn.ws
  if (ws?.readyState !== WebSocket.OPEN || !conn.joined) return
  for (const [item, c] of unsentChanges()) {
    if (!_isDue(c, all)) continue
    if (!_hasBudget()) { _later ??= setTimeout(() => { _later = null; pump(all) }, WINDOW_MS); return }
    const id = conn.acks ? { id: c.id } : {}
    if (c.qty === null) sendRoomClientMsg(ws, { type: 'remove', ingredient: item, ...id })
    else sendRoomClientMsg(ws, { type: 'update', ingredient: item, qty: c.qty, unit: c.unit, enteredBy: c.enteredBy, isAdd: c.isAdd, ...id })
    if (c.tab !== TAB_ID) _showHere(item, c)
    const now = Date.now()
    if (conn.acks) _sent.set(c.id, { item, first: _sent.get(c.id)?.first ?? now, last: now })
    else forgetChange(item)
  }
}
/** 定期の見回り。返事の無い分を送り直す。戻り値 = 接続が死んでいる（つなぎ直しが要る） */
export function outboxTick(): boolean {
  pump()
  const now = Date.now()
  return now - _heardAt > DEAD_MS && [..._sent.values()].some(s => now - s.first > DEAD_MS)
}
