// 品目を長押しして分類先を選ぶとき（AxisAssignFocus）の選択肢と出す位置（REF-001 で画面から移した）。
// 画面の状態を持たない計算だけ。選んで入れる・外すのは画面側。

export const PICK_HINT_MAX = 3      // ジャンルからの推測の印を何件まで付けるか（並びは動かさない）
const PICK_MIN_H = 120              // 行の上下どちらに出しても、これだけは高さを取る
const PICK_GAP = 6

export interface PickContext {
  /** 品目 → ジャンル（取込元由来。読み込みで中の値は確かめていない） */
  categories: Record<string, unknown> | undefined
  order: string[]
  hidden: Set<string>
  /** 品目 → いま入っている分類先 */
  groupsOf: (item: string) => string[]
}

// 同じジャンルの他の品目が、どの分類先に集まっているか。ジャンルは取込元由来で
// 1品目に1つあり（config.categories）、実際の保管場所や仕入先と相関が強い。
// 20件のうち正解が1タップ目で目に入れば、探している時間がそのまま消える。
export function genreHint(item: string, { categories, order, hidden, groupsOf }: PickContext): string[] {
  const cat = categories?.[item]
  if (!cat) return []
  const tally: Record<string, number> = {}
  for (const other of order) {
    if (other === item || hidden.has(other)) continue
    if ((categories?.[other] || '') !== cat) continue
    for (const g of groupsOf(other)) tally[g] = (tally[g] || 0) + 1
  }
  return Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([g]) => g)
}

export interface PickOption { name: string, on: boolean, count: number, why: string }

// 並びは**ホイールと同じ順で固定**（User要望 2026-10-10）。以前は「入っている → 同じジャンルが
// 多い → 直近」を上へ寄せていたが、開くたびに並びが変わり、覚えた位置で押せなかった。
// 寄せる代わりに、入っている分類先は ✓、ジャンルの推測・直近は印（why）で見せる。
export function pickOptionsFor(item: string, ctx: PickContext & {
  groups: string[], groupCount: Record<string, number>, recent: string[],
}): PickOption[] {
  if (!item) return []
  const cat = ctx.categories?.[item] || ''
  const mine = new Set(ctx.groupsOf(item))
  const hint = genreHint(item, ctx).slice(0, PICK_HINT_MAX)
  const hintSet = new Set(hint)
  const recentSet = new Set(ctx.recent)
  const out: PickOption[] = []
  const seen = new Set<string>()
  const push = (g: string) => {
    if (!g || seen.has(g) || !ctx.groups.includes(g)) return
    seen.add(g)
    out.push({
      name: g,
      on: mine.has(g),
      count: ctx.groupCount[g] || 0,
      why: mine.has(g) ? '' : hintSet.has(g) ? (cat ? `${String(cat)}が多い` : 'よく使う') : recentSet.has(g) ? '直近' : '',
    })
  }
  for (const g of ctx.groups) push(g)
  return out
}

// 押した行のすぐ下（入らなければ上）へ出す。画面下端に固定すると親指の移動距離が
// 毎回そのまま乗るので、速さを狙う機能としては置き場所を変えている。
export function pickAnchorStyle(row: Element | null | undefined): { top?: string, bottom?: string, maxHeight: string } | null {
  const vh = typeof window === 'undefined' ? 640 : window.innerHeight
  const r = row?.getBoundingClientRect?.()
  if (!r || !r.height) return null              // 位置が取れない環境は CSS 側の既定（画面下）
  const below = vh - r.bottom - PICK_GAP
  const above = r.top - PICK_GAP
  const useBelow = below >= above
  const space = Math.max(PICK_MIN_H, Math.round(useBelow ? below : above))
  return useBelow
    ? { top: `${Math.round(r.bottom + PICK_GAP)}px`, maxHeight: `${space - 8}px` }
    : { bottom: `${Math.round(vh - r.top + PICK_GAP)}px`, maxHeight: `${space - 8}px` }
}
