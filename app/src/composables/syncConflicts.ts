// 同時入力の競合（REF-001 で useSync.js から移した）。
// ホストは競合を待ち行列に積み、画面で解決を選ぶ。解決待ちの品目は全員の画面で止める（conflict_lock）。
// ゲストは自分では積まず、止める品目だけを持つ。数・単位・入れた人はルームから届いた値なので unknown のまま持つ。
import { reactive } from 'vue'
import { hooks } from './syncHooks.js'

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

/** 積む。同じ品目が既にあれば置き換える */
export function putConflict(entry: ConflictEntry): void {
  const idx = _queue.findIndex(c => c.ingredient === entry.ingredient)
  if (idx === -1) _queue.push(entry)
  else            _queue[idx] = entry
}

/** 同じ品目がまだ無ければ積む。積んだら true */
export function addConflictIfAbsent(entry: ConflictEntry): boolean {
  if (_queue.some(c => c.ingredient === entry.ingredient)) return false
  _queue.push(entry)
  return true
}

/** 解決した品目を外す */
export function dropConflict(ingredient: unknown): void {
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

/** ルームを離れた。待ち行列も止めた品目も捨てる */
export function clearConflicts(): void {
  lockedIngredients.clear()
  _queue = []
}
