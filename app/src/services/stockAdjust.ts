// 在庫の画面でそのまま入出庫（User決定 2026-12-03・モック https://claude.ai/artifact/K6VX8VWgBeJDbTYnEuKTqr）。
// 決まりごとだけを持つ（純粋関数）。画面は StockPage.vue、テンキーは StockQtySheet.vue
// - 行の＋−・テンキーで「入れる・減らす数」を下書きに足す。記録するまで何も保存しない
// - 下書き = { [品目]: { qty: 符号つき（在庫の単位）, lotDate?, lotKind? } }。0 になった品目は消す
// - 記録すると、入れた品目は入庫1件・減らした品目は出庫1件（両方あれば2件）。数は在庫の単位のまま
// - 在庫の数を「この数にする」とは書き換えない（数を変えるのは棚卸と入出庫の記録だけ）

/** 下書きの1品目。qty は符号つき（在庫の単位）。lot は入庫の期限・仕入れ日 */
export type StockDraftLine = { qty: number; lotDate?: string; lotKind?: string }
export type StockDraft = Record<string, StockDraftLine>
export type DraftLot = { lotDate?: string; lotKind?: string }
export interface DraftRecord { type: 'in' | 'out'; lines: { item: string; qty: number; unit: string; lotDate?: string; lotKind?: string }[] }

const _r = (n: number): number => Math.round(n * 1000) / 1000

/**
 * 下書きの品目の数を delta だけ動かした新しい下書き（元は変えない）。lot は入庫の期限・仕入れ日
 */
export function bump(draft: StockDraft, item: string, delta: number, lot: DraftLot | null = null): StockDraft {
  const cur = draft[item] ?? { qty: 0 }
  const qty = _r((cur.qty || 0) + delta)
  const next = { ...draft }
  if (!qty) delete next[item]
  else {
    const line: StockDraftLine = { ...cur, ...(lot ?? {}), qty }
    if (line.qty < 0) { delete line.lotDate; delete line.lotKind }
    next[item] = line
  }
  return next
}

/** 下書きの品目の数をそのまま決める（テンキー）。0 で外す */
export function setQty(draft: StockDraft, item: string, qty: unknown, lot: DraftLot | null = null): StockDraft {
  const next = { ...draft }
  const q = _r(Number(qty) || 0)
  if (!q) { delete next[item]; return next }
  next[item] = { qty: q, ...(q > 0 && lot?.lotDate ? { lotDate: lot.lotDate, lotKind: lot.lotKind === 'exp' ? 'exp' : 'buy' } : {}) }
  return next
}

/** 入れる・減らすの品目数 */
export function draftCounts(draft: StockDraft | null | undefined): { in: number; out: number } {
  const v = Object.values(draft || {})
  return { in: v.filter(x => x.qty > 0).length, out: v.filter(x => x.qty < 0).length }
}

/**
 * 記録する入出庫（saveMovement に渡す形）。入庫→出庫の順。品目は order の並び、無ければ名前順
 */
export function draftRecords(
  draft: StockDraft | null | undefined,
  { unitOf = () => '', order = [] }: { unitOf?: (item: string) => string; order?: readonly string[] } = {},
): DraftRecord[] {
  const pos = new Map(order.map((n, i) => [n, i]))
  const items = Object.keys(draft || {}).sort((a, b) => (pos.get(a) ?? 1e9) - (pos.get(b) ?? 1e9) || a.localeCompare(b))
  const out: DraftRecord[] = []
  const types: readonly DraftRecord['type'][] = ['in', 'out']
  for (const type of types) {
    const lines: DraftRecord['lines'] = []
    for (const item of items) {
      const d = draft?.[item]
      if (!d || !d.qty || (type === 'in') !== (d.qty > 0)) continue
      lines.push({ item, qty: Math.abs(d.qty), unit: unitOf(item) || '',
        ...(type === 'in' && d.lotDate ? { lotDate: d.lotDate, lotKind: d.lotKind === 'exp' ? 'exp' : 'buy' } : {}) })
    }
    if (lines.length) out.push({ type, lines })
  }
  return out
}

/** 記録の文言「入庫2・出庫1」 */
export function draftLabel(draft: StockDraft | null | undefined): string {
  const c = draftCounts(draft)
  return [c.in ? `入庫${c.in}` : '', c.out ? `出庫${c.out}` : ''].filter(Boolean).join('・')
}
