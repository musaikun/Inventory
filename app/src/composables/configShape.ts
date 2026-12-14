// 品目リストを読み込むとき（端末に保存した設定・同期で届いた設定）の形の揃え方（REF-001・User 2026-12-14 案 A）。
// 値は捨てない。形だけ揃える: 表はオブジェクトに、名前の並びは文字の配列にする。
// 中の値（単位・単価など）は確かめない（古いデータの見慣れない値を消さない）。

/** 品目 → 値の表。配列は同じ中身のオブジェクトにする。オブジェクトでない値（文字・数・null）は空の表 */
export function table(v: unknown): Record<string, unknown> {
  if (!isRecord(v)) return {}
  return Array.isArray(v) ? Object.fromEntries(Object.entries(v)) : v
}

/** 配列でないオブジェクトだけ（配列・オブジェクトでない値は null） */
export function plainRecord(v: unknown): Record<string, unknown> | null { return isRecord(v) && !Array.isArray(v) ? v : null }

/** オブジェクト（配列も含む）か */
export function isRecord(v: unknown): v is Record<string, unknown> { return typeof v === 'object' && v !== null }

/** 名前の並び。文字はそのまま、数は文字にする（表の鍵と同じ形）。名前になれない値（null・オブジェクトなど）だけ外す */
export function names(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  for (const x of v) {
    if (typeof x === 'string') out.push(x)
    else if (typeof x === 'number' && Number.isFinite(x)) out.push(String(x))
  }
  return out
}

/** 位置に意味のある名前の並び（軸の名前: 0=軸1・1=軸2）。外すと位置がずれるので、名前になれない値は空の名前にする */
export function slotNames(v: unknown, fallback: string[]): string[] {
  if (!Array.isArray(v)) return [...fallback]
  return v.map(x => (typeof x === 'string' ? x : (typeof x === 'number' && Number.isFinite(x) ? String(x) : '')))
}
