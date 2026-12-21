// 行配列（棚卸の items・発注や入出庫の lines）から、品目で行を引く索引。
// 分析は「全品目 × 全記録」を回すので、毎回 find で線形に探すと品目数の2乗で遅くなる。
// 索引は配列ごとに1回だけ作って使い回す。索引は行の位置を持ち、引くたびに配列から行を取るので、行の数量を
// その場で書き換える訂正（patchSnapshotItems）にもそのまま追従する。行数が変われば作り直す。
//
// 品目の結び方（ITEM-001 I-4a）: 鍵は品目の変わらない ID。行に ID（itemId）があればそれ、
// 無い古い行は名前から ID を求める（useConfig が setItemKeyResolver で渡す itemIdOf）。
// 名前を変えた品目の古い行も、最初の名前から決まる ID になるので、新しい名前の品目として見つかる。
// 求め方が渡されていない（純粋な関数のテストなど）ときは、従来どおり名前で結ぶ。

/** 品目で引ける行。鍵は itemId（あれば）か item（名前） */
export interface LineLike { item?: unknown; itemId?: unknown }
type Resolver = (name: string) => string

// 索引は行の位置（配列の添字）を持つ。どの型の配列でも同じ形で持てる（型の決め打ちが要らない）
interface IndexEntry { len: number; ver: number; map: Map<string, number[]> }
const _cache = new WeakMap<readonly unknown[], IndexEntry>()
const ID_RE = /^(it|og)_[0-9a-f]{16}$/
let _resolve: Resolver | null = null   // 名前 → ID（統合の付け替えまで済ませた ID）
let _canon: Resolver | null = null     // 行の ID → 統合の付け替えを済ませた ID（ITEM-001 I-5）
let _ver = 0          // 名前 → ID の対応が変わったら上げる（索引を作り直す）

/**
 * 名前 → ID の求め方を渡す（useConfig が1回呼ぶ）。canon は行の ID を統合先へ付け替える。null で名前に戻す
 */
export function setItemKeyResolver(fn: Resolver | null, canon: Resolver | null = null): void {
  _resolve = typeof fn === 'function' ? fn : null
  _canon = typeof canon === 'function' ? canon : null
  _ver++
}
/** 名前 → ID の対応が変わった（設定の itemIds が変わった） */
export function bumpItemKeys(): void { _ver++ }

/** 品目名 → 鍵 */
export function itemKey(name: unknown): string | null { return name == null ? null : (_resolve ? _resolve(String(name)) : String(name)) }
/** 行 → 鍵 */
export function lineKey(line: unknown): string | null {
  if (!line || typeof line !== 'object') return null
  const l: LineLike = line
  if (_resolve && typeof l.itemId === 'string' && ID_RE.test(l.itemId)) return _canon ? _canon(l.itemId) : l.itemId
  return itemKey(l.item)
}
/** 行がその品目のものか（l.item === name の代わり） */
export function sameItem(l: unknown, name: unknown): boolean { const k = lineKey(l); return k != null && k === itemKey(name) }

/** 鍵 → その品目の行の位置（配列の順）。同じ品目の行が複数あっても find と同じ順で見られる */
function _index(lines: readonly unknown[]): Map<string, number[]> {
  let c = _cache.get(lines)
  if (c && c.len === lines.length && c.ver === _ver) return c.map
  const map = new Map<string, number[]>()
  lines.forEach((l, i) => {
    const k = lineKey(l)
    if (k == null) return
    const arr = map.get(k)
    if (arr) arr.push(i); else map.set(k, [i])
  })
  _cache.set(lines, { len: lines.length, ver: _ver, map })
  return map
}

/** lines.find(l => sameItem(l, item) && pred(l)) と同じ結果を、索引で速く返す */
export function findLine<T>(lines: readonly T[] | null | undefined, item: unknown, pred: ((l: T) => unknown) | null = null): T | undefined {
  if (!Array.isArray(lines) || lines.length === 0) return undefined
  const key = itemKey(item)
  const at = key == null ? undefined : _index(lines).get(key)
  if (!at) return undefined
  for (const i of at) {
    const l = lines[i]
    if (l !== undefined && (!pred || pred(l))) return l
  }
  return undefined
}

/** lines.filter(l => sameItem(l, item)) と同じ */
export function linesOf<T>(lines: readonly T[] | null | undefined, item: unknown): T[] {
  if (!Array.isArray(lines) || lines.length === 0) return []
  const key = itemKey(item)
  const at = key == null ? undefined : _index(lines).get(key)
  const out: T[] = []
  for (const i of at || []) { const l = lines[i]; if (l !== undefined) out.push(l) }
  return out
}
