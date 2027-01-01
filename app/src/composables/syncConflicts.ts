// 同時入力の競合（REF-001 で useSync.js から移した）。
// ホストは競合を待ち行列に積み、画面で解決を選ぶ。解決待ちの品目は全員の画面で止める（conflict_lock）。
// ゲストは自分では積まず、止める品目と、ホストの答えを待っている競合だけを持つ。答えが届くまで知らせ直す（SYNC-006）。数・単位・入れた人はルームから届いた値なので unknown のまま持つ。
import { reactive } from 'vue'
import { hooks } from './syncHooks.js'
import { state } from './syncState.js'

/** 解決待ちの競合（ホストだけが持つ） */
export interface ConflictEntry {
  ingredient: string
  remoteQty: unknown
  remoteUnit: unknown
  remoteBy: unknown
  local: unknown
}

/** 止めた品目をルームへ送る口（送る形は useSync が書く） */
export type ConflictLockSender = (ingredients: string[]) => void

/** 入力を止めている品目（ホストが解決するまで） */
export const lockedIngredients = reactive(new Set<string>())

let _queue: ConflictEntry[] = []

export function conflictCount(): number { return _queue.length }
export const hasConflict = (ingredient: string): boolean => _queue.some(c => c.ingredient === ingredient)

// 解決の直後に行き違いで届いた知らせ直しで、同じカードを出し直さない。まだ要るなら、後の知らせ直しで積まれる
const RESOLVED_MS = 10_000
const _resolvedAt = new Map<string, number>()

/** 積む。同じ品目が既にあれば置き換える */
export function putConflict(entry: ConflictEntry): void {
  const idx = _queue.findIndex(c => c.ingredient === entry.ingredient)
  if (idx === -1) _queue.push(entry)
  else            _queue[idx] = entry
}

/** ゲストの知らせを積む。同じ品目があれば・いま解決したばかりなら積まない。積んだら true */
export function addConflictIfAbsent(entry: ConflictEntry): boolean {
  if (hasConflict(entry.ingredient)) return false
  if (Date.now() - (_resolvedAt.get(entry.ingredient) ?? 0) < RESOLVED_MS) return false
  _queue.push(entry)
  return true
}

/** 解決した品目を外す */
export function dropConflict(ingredient: unknown): void {
  if (typeof ingredient === 'string') _resolvedAt.set(ingredient, Date.now())
  _queue = _queue.filter(c => c.ingredient !== ingredient)
}

/** 画面へ今の待ち行列を知らせる（写しを渡す） */
export function publishConflicts(): void {
  hooks.onConflictQueue?.([..._queue])
}

/** 待ち行列の品目を止め、ルームの全員へ知らせる */
export function lockConflicts(send: ConflictLockSender): void {
  lockedIngredients.clear()
  for (const c of _queue) lockedIngredients.add(c.ingredient)
  send([...lockedIngredients])
}

let _lockedAt = 0
const LOCK_MS = 20_000   // ホストは抱えている間、止める品目を送り直す。これだけ来なければ、抱えた端末はもう居ない
/** 送り直しの来ない、ほかの端末の止めを外す */
export function dropOldLocks(): void {
  if (Date.now() - _lockedAt > LOCK_MS) setLocks([])
}

/** 止める品目を、届いた一覧と自分が抱えている競合に合わせる（自分の競合は、ほかの端末の一覧に無くても止めておく） */
export function setLocks(ingredients: unknown[]): void {
  _lockedAt = Date.now()
  lockedIngredients.clear()
  for (const i of ingredients) if (typeof i === 'string') lockedIngredients.add(i)
  for (const i of _waiting.keys()) lockedIngredients.add(i)
  if (state.mode === 'hosting') for (const c of _queue) lockedIngredients.add(c.ingredient)
}

// ── ゲスト: ホストの答えを待っている競合 ─────────────────────────
/** 競合の知らせ（ゲスト → ホスト）。guest は自分の値と入れた人、host はルームから届いた値 */
export interface ConflictSides {
  fromName: string
  guest: { qty: unknown, unit: string | undefined }
  host: { qty: unknown, unit: string | undefined }
}
interface Waiting { sides: ConflictSides, rev: unknown, sentAt: number }
const AGAIN_MS = 8000             // 答えが無いとき知らせ直すまで
const NOTICE_WINDOW_MS = 2_200    // ルームの制限の窓（WS_RATE_WINDOW_MS）より少し長く取る
const NOTICES_PER_WINDOW = 8      // 同 WS_RATE_MAX_MSG（全部の種類で20件）のうち、知らせに使う分
const _waiting = new Map<string, Waiting>()
let _windowAt = 0, _count = 0

/** 品目を止めて、ホストの答えを待つ。rev = ぶつかった相手の値の版 */
export function waitForHost(ingredient: string, sides: ConflictSides, rev: unknown): void {
  lockedIngredients.add(ingredient)
  _waiting.set(ingredient, { sides, rev, sentAt: 0 })
}
/** 答えが届いた（ルームの値に決まった）。品目を動かせるようにする */
export function endWaiting(ingredient: string): void {
  if (_waiting.delete(ingredient)) lockedIngredients.delete(ingredient)
}
export const isWaiting = (ingredient: string): boolean => _waiting.has(ingredient)
export const waitingItems = (): string[] => [..._waiting.keys()]
/** 待っている間に、ルームの値が変わったか（変わっていれば答えが出ている） */
export function isAnswered(ingredient: string, server: { qty?: unknown, rev?: unknown } | undefined): boolean {
  const w = _waiting.get(ingredient)
  if (!w || !server) return true
  return typeof server.rev === 'number' && typeof w.rev === 'number' ? server.rev !== w.rev : server.qty !== w.sides.host.qty
}
/** つながり直した。切れる前の知らせは届いたか分からないので、すぐ知らせ直す */
export function askAgain(): void {
  for (const w of _waiting.values()) w.sentAt = 0
}
/** 今知らせる分を、ルームの制限に当たらない数だけ返す（残りは次の見回りで） */
export function takeDueNotices(): [string, ConflictSides][] {
  const now = Date.now(), out: [string, ConflictSides][] = []
  if (now - _windowAt >= NOTICE_WINDOW_MS) { _windowAt = now; _count = 0 }
  // 古い順。多いときに、先の品目ばかり知らせ直して後の品目が残らないように
  for (const [ingredient, w] of [..._waiting].sort((a, b) => a[1].sentAt - b[1].sentAt)) {
    if (_count >= NOTICES_PER_WINDOW) break
    if (now - w.sentAt < AGAIN_MS) continue
    w.sentAt = now
    _count++
    out.push([ingredient, w.sides])
  }
  return out
}

const _heardAt = new Map<string, number>()
/** 初めて聞いた知らせか（知らせ直しのたびにトーストを出さない） */
export function isNewNotice(ingredient: string, fromName: string): boolean {
  const key = `${fromName}\n${ingredient}`, before = _heardAt.get(key) ?? 0
  _heardAt.set(key, Date.now())
  return Date.now() - before > AGAIN_MS * 4
}

/** ルームを離れた・別の棚卸になった。待ち行列も止めた品目も捨てる */
export function clearConflicts(): void {
  lockedIngredients.clear()
  _queue = []
  _waiting.clear()
  _resolvedAt.clear()
  _heardAt.clear()
}
