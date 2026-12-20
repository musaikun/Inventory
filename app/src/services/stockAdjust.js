// 在庫の画面でそのまま入出庫（User決定 2026-12-03・モック https://claude.ai/artifact/K6VX8VWgBeJDbTYnEuKTqr）。
// 決まりごとだけを持つ（純粋関数）。画面は StockPage.vue、テンキーは StockQtySheet.vue
// - 行の＋−・テンキーで「入れる・減らす数」を下書きに足す。記録するまで何も保存しない
// - 下書き = { [品目]: { qty: 符号つき（在庫の単位）, lotDate?, lotKind? } }。0 になった品目は消す
// - 記録すると、入れた品目は入庫1件・減らした品目は出庫1件（両方あれば2件）。数は在庫の単位のまま
// - 在庫の数を「この数にする」とは書き換えない（数を変えるのは棚卸と入出庫の記録だけ）

const _r = n => Math.round(n * 1000) / 1000

/**
 * 下書きの品目の数を delta だけ動かした新しい下書き（元は変えない）。lot は入庫の期限・仕入れ日
 * @param {Record<string, { qty: number, lotDate?: string, lotKind?: string }>} draft
 * @param {string} item
 * @param {number} delta
 * @param {{ lotDate?: string, lotKind?: string } | null} [lot]
 */
export function bump(draft, item, delta, lot = null) {
  const cur = draft[item] ?? { qty: 0 }
  const qty = _r((cur.qty || 0) + delta)
  const next = { ...draft }
  if (!qty) delete next[item]
  else next[item] = { ...cur, ...(lot ?? {}), qty }
  if (next[item] && next[item].qty < 0) { delete next[item].lotDate; delete next[item].lotKind }
  return next
}

/** 下書きの品目の数をそのまま決める（テンキー）。0 で外す */
export function setQty(draft, item, qty, lot = null) {
  const next = { ...draft }
  const q = _r(Number(qty) || 0)
  if (!q) { delete next[item]; return next }
  next[item] = { qty: q, ...(q > 0 && lot?.lotDate ? { lotDate: lot.lotDate, lotKind: lot.lotKind === 'exp' ? 'exp' : 'buy' } : {}) }
  return next
}

/** 入れる・減らすの品目数 */
export function draftCounts(draft) {
  const v = Object.values(draft || {})
  return { in: v.filter(x => x.qty > 0).length, out: v.filter(x => x.qty < 0).length }
}

/**
 * 記録する入出庫（saveMovement に渡す形）。入庫→出庫の順。品目は order の並び、無ければ名前順
 * @param {Record<string, { qty: number, lotDate?: string, lotKind?: string }>} draft
 * @param {{ unitOf?: (item: string) => string, order?: string[] }} [opts]
 * @returns {Array<{ type: 'in'|'out', lines: Array<{ item, qty, unit, lotDate?, lotKind? }> }>}
 */
export function draftRecords(draft, { unitOf = () => '', order = [] } = {}) {
  const pos = new Map(order.map((n, i) => [n, i]))
  const items = Object.keys(draft || {}).sort((a, b) => (pos.get(a) ?? 1e9) - (pos.get(b) ?? 1e9) || a.localeCompare(b))
  const out = []
  for (const type of ['in', 'out']) {
    const lines = []
    for (const item of items) {
      const d = draft[item]
      if (!d || !d.qty || (type === 'in') !== (d.qty > 0)) continue
      lines.push({ item, qty: Math.abs(d.qty), unit: unitOf(item) || '',
        ...(type === 'in' && d.lotDate ? { lotDate: d.lotDate, lotKind: d.lotKind === 'exp' ? 'exp' : 'buy' } : {}) })
    }
    if (lines.length) out.push({ type, lines })
  }
  return out
}

/** 記録の文言「入庫2・出庫1」 */
export function draftLabel(draft) {
  const c = draftCounts(draft)
  return [c.in ? `入庫${c.in}` : '', c.out ? `出庫${c.out}` : ''].filter(Boolean).join('・')
}
