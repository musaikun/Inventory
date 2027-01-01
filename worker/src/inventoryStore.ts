// 進行中の在庫（store_inventory）の読み書きと、同じセッションの端末どうしの重ね合わせ。
// storeHandler.js から移した（REF-001）。経路とテストは storeHandler.js から今のまま読む。
// 在庫の JSON は端末が送る形のまま unknown で受け、JS と同じ読み方・比べ方（unknownField）で扱う
import { _now, clampClientMs } from './workerUtils.js'
import { _tooLarge } from './storeLimits.js'
import { getField, dotField, lessThan, spreadOf, entriesOf } from './unknownField.js'
import type { StoreInventoryRow } from './d1Rows.js'

// GET /store/:code/inventory
export async function handleInventoryGet(db: D1Database, code: string): Promise<unknown> {
  const row = await db.prepare('SELECT inventory_json FROM store_inventory WHERE shop_code = ?').bind(code).first<Pick<StoreInventoryRow, 'inventory_json'>>()
  const parsed: unknown = row ? JSON.parse(row.inventory_json) : null
  return parsed
}

/** 未入力に戻した時刻は品目ごとに新しい方 */
function _mergeRemoved(prev: unknown, next: unknown): Map<string, unknown> {
  const removedAt = new Map(entriesOf(dotField(prev, 'removedAt') ?? {}))
  for (const [k, at] of entriesOf(dotField(next, 'removedAt') ?? {})) {
    if (typeof at === 'number' && lessThan(removedAt.get(k) ?? 0, at)) removedAt.set(k, at)
  }
  return removedAt
}

/** 品目は updatedAt の新しい方。未入力に戻した時刻より古い品目は落とす */
function _mergeItems(prev: unknown, next: unknown, removedAt: Map<string, unknown>): Map<string, unknown> {
  const inventory = new Map<string, unknown>()
  for (const src of [dotField(prev, 'inventory') ?? {}, dotField(next, 'inventory') ?? {}]) {
    for (const [k, v] of entriesOf(src)) {
      if (!v || typeof getField(v, 'qty') !== 'number') continue
      const cur = inventory.get(k)
      if (cur && lessThan(getField(v, 'updatedAt') ?? 0, getField(cur, 'updatedAt') ?? 0)) continue
      inventory.set(k, v)
    }
  }
  for (const [k, at] of removedAt) {
    const cur = inventory.get(k)
    if (cur && lessThan(getField(cur, 'updatedAt') ?? 0, at)) inventory.delete(k)
  }
  return inventory
}

/** 品目の備考も品目ごとに新しい方（空にした備考は at つきの空文字で届く） */
function _mergeNotes(prev: unknown, next: unknown): Map<string, unknown> {
  const notes = new Map(entriesOf(dotField(prev, 'notes') ?? {}))
  for (const [k, v] of entriesOf(dotField(next, 'notes') ?? {})) {
    if (!v || typeof getField(v, 'text') !== 'string') continue
    const cur = notes.get(k)
    if (cur && lessThan(getField(v, 'at') ?? 0, getField(cur, 'at') ?? 0)) continue
    notes.set(k, v)
  }
  return notes
}

/**
 * 同じセッションの進行中在庫を品目ごとに合わせる（純粋関数）。
 *
 * 同じ店にログインしたブラウザ（同じ人の LINE のアプリ内ブラウザと Safari 等）は、
 * それぞれ自分の手元の在庫を送ってくる。以前は後から来たものが丸ごと置き換え、
 * 別のブラウザで入れた品目が D1 から消えていた（2026-10-30 実使用）。
 * 品目は updatedAt の新しい方を採る。removedAt（未入力に戻した時刻）より古い品目は落とす。
 * 別のセッション・セッション不明のときは従来どおり置き換える。
 */
export function mergeInventoryPayload(prevIn: unknown, nextIn: unknown, now: number = Date.now()): unknown {
  const next = clampInventoryTimes(nextIn, now)
  const prev = clampInventoryTimes(prevIn, now)   // 以前に入った未来の時刻も、ここで今に戻す
  if (!prev || !getField(next, 'sessionId') || dotField(prev, 'sessionId') !== dotField(next, 'sessionId')) return next
  // 品目名で引く表は Map で持つ（{} だと __proto__ の品目が消え、constructor などは Object の項目に当たる・BUG-006）
  const removedAt = _mergeRemoved(prev, next)
  const inventory = _mergeItems(prev, next, removedAt)
  const notes = _mergeNotes(prev, next)
  return {
    ...spreadOf(next),
    inventory: Object.fromEntries(inventory),
    removedAt: Object.fromEntries(removedAt),
    notes: Object.fromEntries(notes),
    // Math.max は引数を数にしてから比べる（JS と同じ）
    savedAt: Math.max(Number(dotField(prev, 'savedAt') ?? 0), Number(dotField(next, 'savedAt') ?? 0)),
  }
}

/** 端末から来た時刻（品目ごとの updatedAt・removedAt・備考の at）の未来すぎる値を今に丸める（CLOCK-001） */
export function clampInventoryTimes(p: unknown, now: number = Date.now()): unknown {
  if (!p || typeof p !== 'object') return p
  const out = spreadOf(p)
  const inv = getField(p, 'inventory'), rem = getField(p, 'removedAt'), notes = getField(p, 'notes'), savedAt = getField(p, 'savedAt')
  // 品目名の表は Object.fromEntries で作る（o[k] = … だと __proto__ の品目が消える・BUG-006）
  if (inv && typeof inv === 'object') {
    out.inventory = Object.fromEntries(entriesOf(inv).map(([k, v]) =>
      [k, v && typeof v === 'object' && 'updatedAt' in v ? { ...spreadOf(v), updatedAt: clampClientMs(getField(v, 'updatedAt'), now) } : v]))
  }
  if (rem && typeof rem === 'object') {
    out.removedAt = Object.fromEntries(entriesOf(rem).map(([k, at]) => [k, typeof at === 'number' ? clampClientMs(at, now) : at]))
  }
  if (notes && typeof notes === 'object') {
    out.notes = Object.fromEntries(entriesOf(notes).map(([k, v]) => {
      const at = getField(v, 'at')
      return [k, v && typeof v === 'object' && typeof at === 'number' ? { ...spreadOf(v), at: clampClientMs(at, now) } : v]
    }))
  }
  if (typeof savedAt === 'number') out.savedAt = clampClientMs(savedAt, now)
  return out
}

// PUT /store/:code/inventory
// 読んで重ねて書く間に別の端末が書いたら、その分を消さないよう読み直して重ね直す（前に読んだ updated_at のままのときだけ書く）
export async function handleInventoryPut(db: D1Database, code: string, body: unknown) {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await db.prepare('SELECT inventory_json, updated_at FROM store_inventory WHERE shop_code = ?').bind(code)
      .first<Pick<StoreInventoryRow, 'inventory_json' | 'updated_at'>>().catch(() => null)
    let prev: unknown
    try { prev = row ? JSON.parse(row.inventory_json) : null } catch { prev = null }
    const merged = mergeInventoryPayload(prev, body)
    const now = _now()
    const res = row
      ? await db.prepare('UPDATE store_inventory SET inventory_json = ?, updated_at = ? WHERE shop_code = ? AND updated_at = ?')
        .bind(JSON.stringify(merged), now, code, row.updated_at).run()
      : await db.prepare('INSERT INTO store_inventory (shop_code, inventory_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(shop_code) DO NOTHING')
        .bind(code, JSON.stringify(merged), now).run()
    if ((res?.meta?.changes ?? 0) > 0) return { ok: true }
  }
  return { _status: 409, code: 'inventory_busy', error: '保存が重なりました。少ししてからもう一度保存してください' }
}
