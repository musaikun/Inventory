// 品目の表（InventoryTable）の行の組み立てと件数（REF-001 で InventoryTable.vue から移した）。
// 食材・資材の範囲 → 非表示 → 品目名の絞り込み → 親の絞り込み → 入力済み／未入力 → 並べ替え（分類・並び替え・導線）の順に当てる。
// グループの帯の件数は絞り込みに関係なく、範囲の全体で数える。
import { computed } from 'vue'
import type { Ref } from 'vue'
import { isSupplyItem, normalize } from '../utils/itemMatcher.js'
import type { ItemConfig } from './configTypes.js'

/** 表が読む品目の設定（ライブの設定か、完了したセッションの凍結した設定） */
export type RowsConfig = Pick<ItemConfig, 'order'> & Partial<Pick<ItemConfig,
  'categories' | 'categoryCodes' | 'prices' | 'codes' | 'prevMonths' | 'lotSizes'
  | 'tagsA' | 'tagsB' | 'tagsR' | 'axisGroupsA' | 'axisGroupsB' | 'axisGroupsR'
  | 'axisItemOrderA' | 'axisItemOrderB' | 'axisItemOrderR'>>

/** 表の行を決める props（InventoryTable の props のうち、行と件数に効くもの） */
export interface RowsSource {
  inventory: Record<string, unknown>
  readOnly: boolean
  categoryScope: string
  searchTerm: string
  hiddenItems: readonly string[]
  itemFilter: ((item: string, row: ItemRow) => unknown) | null
  orderMode: boolean
  orderMap: Record<string, { orderQty?: unknown } | undefined> | null
  orderNone: readonly string[] | null
}

export interface ItemRow {
  type: 'item'
  item: string
  /** 品目リストの何番目か。リストに無い品目は '*' */
  index: number | '*'
  entry: unknown
  custom: boolean
  unitPrice: unknown
  category: string | null
  code: unknown
  prevMonth: unknown
  lotSize: unknown
  tagA: string[]
  tagB: string[]
  tagR: string[]
  /** どのグループの下に出したか（2つのグループに入る品目は2行になる） */
  _grp?: string
}
export interface GroupRow { type: 'group-header', label: string, count: number, filled: number }
export type TableRow = ItemRow | GroupRow

interface GroupStat { total: number, filled: number }

/** 導線の並びで、どの場所にも入っていない品目の見出し（最後に出す） */
export const ROUTE_NONE = '導線に入っていない'

/** 並び替えで決めた順。無い品目は品目リストの順で後ろ */
function _sortByOwnOrder(arr: ItemRow[], own: readonly string[]): void {
  const rank = new Map<string, number>()
  own.forEach((n, i) => { if (!rank.has(n)) rank.set(n, i) })
  const base = own.length
  const at = (r: ItemRow) => rank.get(r.item) ?? base + (r.index === '*' ? 1e9 : r.index)
  arr.sort((a, b) => at(a) - at(b))
}

/** 商品コード順。コードの無い品目は今の順（品目リストの順）で後ろ */
function _sortByCode(arr: ItemRow[]): void {
  const code = (r: ItemRow) => { const v = r.code; return v == null || String(v).trim() === '' ? null : String(v) }
  const pos = new Map(arr.map((r, i) => [r, i]))
  const p = (r: ItemRow) => pos.get(r) ?? 0
  arr.sort((a, b) => {
    const ca = code(a), cb = code(b)
    if (ca && cb) return ca.localeCompare(cb, 'ja', { numeric: true }) || p(a) - p(b)
    if (ca) return -1
    if (cb) return 1
    return p(a) - p(b)
  })
}

/** 分類コード順（コードの無いものは後ろ）。どちらも無ければ null（五十音へ） */
function _byCategoryCode(a: string, b: string, codes: Record<string, unknown> | undefined): number | null {
  const codeA = codes?.[a], codeB = codes?.[b]
  if (codeA != null && codeB != null) return Number(codeA) - Number(codeB)
  if (codeA != null) return -1
  if (codeB != null) return 1
  return null
}

/** 振り分けで定義したグループ順（定義していないものは後ろ）。どちらも無ければ null（五十音へ） */
function _byDefinedOrder(a: string, b: string, order: readonly string[]): number | null {
  const ia = order.indexOf(a), ib = order.indexOf(b)
  if (ia === -1 && ib === -1) return null
  if (ia === -1) return 1
  if (ib === -1) return -1
  return ia - ib
}

type Cfg = Ref<RowsConfig>
/** 品目の見方（隠したか・資材か・分類・入力済みか・行の形） */
function _useRowBasics(props: RowsSource, config: Cfg) {
  // 品目名の正規化はキャッシュする。1000品目の一覧では1打鍵ごとに全件を
  // normalize することになり、端末によっては入力が引っかかる。品目名は不変なので使い回せる。
  const _normCache = new Map<string, string>()
  function _normName(name: string): string {
    const hit = _normCache.get(name)
    if (hit !== undefined) return hit
    const v = String(normalize(name))   // normalize は JS（いつも文字を返す）
    _normCache.set(name, v)
    return v
  }

  const hiddenSet = computed(() => new Set(props.hiddenItems))

  function isSupply(item: string): boolean {
    return isSupplyItem(item, config.value.categories)
  }

  /** 分類は文字だけ（文字でなければ分類なし） */
  function _category(item: string): string | null {
    const c = config.value.categories?.[item]
    return typeof c === 'string' ? c : null
  }

  function _inScope(item: string): boolean {
    if (props.categoryScope === 'food')   return !isSupply(item)
    if (props.categoryScope === 'supply') return isSupply(item)
    return true
  }

  // 「入力済み」の意味。棚卸＝在庫を入れた／発注＝発注数を入れた（在庫は任意の参考値）。
  // 発注で在庫を数えても「入力済み」に数えると、発注していない品目が済みに見える（User報告 2026-09-29）。
  const _noneSet = computed(() => new Set(props.orderNone ?? []))
  const orderedZero = (item: string): boolean => _noneSet.value.has(item) && !(Number(props.orderMap?.[item]?.orderQty) > 0)
  function isFilled(item: string): boolean {
    // 発注は「発注数か在庫のどちらかが入っていれば確認済み」（User決定 2026-10-17。2026-09-29 の「発注数だけ」を置き換え）。
    // 発注なしで確定（0）も確認済み
    if (props.orderMode) return Number(props.orderMap?.[item]?.orderQty) > 0 || orderedZero(item) || props.inventory[item] != null
    return props.inventory[item] != null
  }

  function _row(item: string, index: number | '*', custom: boolean): ItemRow {
    const c = config.value
    return {
      type:      'item',
      item,
      index,
      entry:     props.inventory[item] ?? null,
      custom,
      unitPrice: c.prices?.[item]      ?? null,
      category:  _category(item),
      code:      c.codes?.[item]       ?? null,
      prevMonth: c.prevMonths?.[item]  ?? null,
      lotSize:   c.lotSizes?.[item]    ?? null,
      tagA:      c.tagsA?.[item]       ?? [],
      tagB:      c.tagsB?.[item]       ?? [],
      tagR:      c.tagsR?.[item]       ?? [],
    }
  }
  return { _normName, hiddenSet, isSupply, _category, _inScope, orderedZero, isFilled, _row }
}
type RowBasics = ReturnType<typeof _useRowBasics>

/** グループごとの実際の進捗（フィルターに依存しない・スコープ反映） */
function _useGroupStats(props: RowsSource, config: Cfg, { hiddenSet, _inScope, isFilled, _category }: RowBasics) {
  // ── グループごとの実際の進捗（フィルターに依存しない・スコープ反映）──────────
  function _groupStats(groupsOf: (item: string) => string[]): Record<string, GroupStat> {
    const map: Record<string, GroupStat> = {}
    const all = [
      ...config.value.order,
      ...Object.keys(props.inventory).filter(k => !config.value.order.includes(k)),
    ]
    for (const item of all) {
      if (!props.readOnly && hiddenSet.value.has(item)) continue
      if (!_inScope(item)) continue
      for (const grp of groupsOf(item)) {
        const stat = map[grp] ??= { total: 0, filled: 0 }
        stat.total++
        if (isFilled(item)) stat.filled++
      }
    }
    return map
  }
  // 汎用軸・導線は1品目が複数のグループに入る（どこにも無ければ emptyLabel）
  function _axisStats(tagMap: Record<string, string[]> | undefined, emptyLabel = 'その他'): Record<string, GroupStat> {
    return _groupStats(item => {
      const arr = tagMap?.[item]
      return (Array.isArray(arr) && arr.length) ? arr : [emptyLabel]
    })
  }
  const routeStats   = computed(() => _axisStats(config.value.tagsR, ROUTE_NONE))
  const catRealStats = computed(() => _groupStats(item => [_category(item) ?? 'その他']))
  const axisAStats   = computed(() => _axisStats(config.value.tagsA))
  const axisBStats   = computed(() => _axisStats(config.value.tagsB))
  return { routeStats, catRealStats, axisAStats, axisBStats }
}

/** グループに分けて見出しを挟む */
function _useGrouped(config: Cfg, { routeStats, catRealStats, axisAStats, axisBStats }: ReturnType<typeof _useGroupStats>) {
  // ジャンル / 汎用軸 / 導線によるグループ化（共通ロジック）
  // 軸・導線は多ロケーション対応: 1品目が複数グループに属する場合、各グループに複製して出す
  /** 並べ方ごとの、グループの数・品目の順・グループの順（ジャンルは品目・グループの順を持たない） */
  function _modeSource(mode: 'route' | 'category' | 'axisA' | 'axisB') {
    const c = config.value
    if (mode === 'category') return { statsMap: catRealStats.value, own: [], axisOrder: [] }
    if (mode === 'route') return { statsMap: routeStats.value, own: c.axisItemOrderR ?? [], axisOrder: c.axisGroupsR ?? [] }
    if (mode === 'axisA') return { statsMap: axisAStats.value, own: c.axisItemOrderA ?? [], axisOrder: c.axisGroupsA ?? [] }
    return { statsMap: axisBStats.value, own: c.axisItemOrderB ?? [], axisOrder: c.axisGroupsB ?? [] }
  }

  function _grouped(items: ItemRow[], mode: 'route' | 'category' | 'axisA' | 'axisB'): TableRow[] {
    const c = config.value
    const emptyLabel = mode === 'route' ? ROUTE_NONE : 'その他'
    const groupsOf = (row: ItemRow): string[] => {
      if (mode === 'category') return [row.category ?? 'その他']
      const arr = mode === 'route' ? row.tagR : mode === 'axisA' ? row.tagA : row.tagB
      return (Array.isArray(arr) && arr.length) ? arr : [emptyLabel]
    }
    const { statsMap, own, axisOrder } = _modeSource(mode)

    const groupMap = new Map<string, ItemRow[]>()
    for (const row of items) {
      for (const k of groupsOf(row)) {
        let arr = groupMap.get(k)
        if (!arr) { arr = []; groupMap.set(k, arr) }
        arr.push({ ...row, _grp: k })
      }
    }
    // グループの中の並び（User 2026-10-04）
    // - 並び替え（軸）: その並び替えで決めた順（振り分けの画面・数えた順）。無い品目は品目リストの順で後ろ
    // - ジャンル: 商品コードがあればコード順、無い品目は品目リスト（取込ファイル）の順で後ろ
    for (const arr of groupMap.values()) {
      if (mode === 'category') _sortByCode(arr); else _sortByOwnOrder(arr, own)
    }
    // ジャンルは分類コード順（未設定は末尾）、軸は五十音順（未設定は末尾）
    // 軸は「振り分けページで定義したグループ順」を優先（未定義グループは末尾）
    const sorted = [...groupMap.entries()].sort(([a], [b]) => {
      if (a === emptyLabel) return 1
      if (b === emptyLabel) return -1
      const first = mode === 'category' ? _byCategoryCode(a, b, c.categoryCodes) : _byDefinedOrder(a, b, axisOrder)
      return first ?? a.localeCompare(b, 'ja')
    })
    const result: TableRow[] = []
    for (const [key, groupRows] of sorted) {
      const real = statsMap[key] ?? { total: groupRows.length, filled: 0 }
      result.push({ type: 'group-header', label: key, count: real.total, filled: real.filled })
      result.push(...groupRows)
    }
    return result
  }
  return _grouped
}

/** 表の行（品目リスト順＋カスタム品目 → 絞り込み → 並べ替え） */
function _useRows(props: RowsSource, config: Cfg, { sortMode, filterMode }: { sortMode: Ref<string>, filterMode: Ref<string> },
  { _normName, hiddenSet, isSupply, isFilled, _row }: RowBasics, _grouped: ReturnType<typeof _useGrouped>) {
  /** 隠した品目・食材/資材・品目名・親の絞り込みを通す */
  function _visible(list: ItemRow[]): ItemRow[] {
    // 3. カテゴリスコープフィルター（食材 / 資材・備品）
    let all = list
    // 3.0 手動非表示（読み取り専用＝完了済み詳細では隠さない）
    if (!props.readOnly && hiddenSet.value.size) {
      all = all.filter(r => !hiddenSet.value.has(r.item))
    }
    if (props.categoryScope === 'food') {
      all = all.filter(r => !isSupply(r.item))
    } else if (props.categoryScope === 'supply') {
      all = all.filter(r => isSupply(r.item))
    }
    // 3.2 品目名の絞り込み（呼び出し元が検索欄を持つ画面のみ。既定は空＝素通り）
    //
    // 素の includes だと **ﾄﾏﾄ と トマト が別物**になる。品目名は取込元によって
    // 半角カナ・全角カナが混在する（実データで「ｽﾓｰｸｻｰﾓﾝ500g」と「サラダ油」が同居）。
    // 探す側はどちらで打つか分からないので、辞書マッチと同じ normalize を通して比べる。
    // NFKC（半角カナ→全角カナ / 全角英数→半角英数）+ 小文字化 + 空白除去 + カナ→ひらがな。
    const _term = props.searchTerm.trim()
    if (_term) {
      const nTerm = normalize(_term)
      if (nTerm) all = all.filter(r => _normName(r.item).includes(nTerm))
    }
    // 3.3 親が持つ絞り込み（filters スロットを差した画面。既定は null＝素通り）
    const itemFilter = props.itemFilter
    if (itemFilter) {
      all = all.filter(r => itemFilter(r.item, r))
    }
    return all
  }

  /** 入力済み/未入力の絞り込み */
  function _byFilled(all: ItemRow[]): ItemRow[] {
    // 4. 入力済み/未入力フィルター適用
    if (props.orderMode && filterMode.value === 'filled') {
      return all.filter(r => isFilled(r.item))
    } else if (props.orderMode && filterMode.value === 'empty') {
      return all.filter(r => !isFilled(r.item))
    } else if (filterMode.value === 'filled') {
      return all.filter(r => r.entry !== null)
    } else if (filterMode.value === 'empty') {
      // 未入力は config.value.order 内のみ（カスタム品目は常に入力済みなので対象外）
      return all.filter(r => !r.custom && r.entry === null)
    } else {
      return all
    }
  }

  // ── 行データ生成 ──────────────────────────────────────────────────────────────
  return computed((): TableRow[] => {
    // 1. config.value.order 順の行（すべて、entry=null もあり）
    const ordered = config.value.order.map((item, i) => _row(item, i + 1, false))

    // 2. config.value.order に含まれないカスタム品目
    const customs = Object.keys(props.inventory)
      .filter(k => !config.value.order.includes(k))
      .map(item => _row(item, '*', true))

    // 3〜4. 絞り込み
    const items = _byFilled(_visible([...ordered, ...customs]))

    // 5. 並べ替え適用
    const mode = sortMode.value
    if (mode === 'route' || mode === 'category' || mode === 'axisA' || mode === 'axisB') return _grouped(items, mode)

    // その他（フォールバック）: config.value.order 順のまま
    return items
  })
}

export function useInventoryRows(props: RowsSource, config: Cfg, sortMode: Ref<string>, filterMode: Ref<string>) {
  const b = _useRowBasics(props, config)
  const { hiddenSet, isSupply, isFilled, orderedZero, _inScope } = b
  const rows = _useRows(props, config, { sortMode, filterMode }, b, _useGrouped(config, _useGroupStats(props, config, b)))

  // フィルター後の実際の品目数（グループヘッダーを除く）
  const visibleItemCount = computed(() => rows.value.filter(r => r.type === 'item').length)

  // スコープ対応の品目数（ヘッダー表示用）
  const scopedTotal = computed(() => config.value.order.filter(_inScope).length)
  const scopedFilled = computed(() => {
    const src = props.orderMode ? config.value.order.filter(isFilled) : Object.keys(props.inventory)
    return src.filter(_inScope).length
  })

  return { rows, visibleItemCount, scopedTotal, scopedFilled, hiddenSet, isSupply, isFilled, orderedZero }
}
