// 表のグループの開閉（InventoryTable から移した → REF-001）。
// 開閉は「並べ方 + グループの名前」で持つ（軸を切り替えたとき、同じ名前のグループが混ざらない）。
// グループが3つまでなら最初から開く。人が一度でも開閉した並びには手を出さない（User 2026-11-13）。
// openStateKey があれば、開閉を sessionStorage に残して再読み込みで戻す（直近の1セッションぶんだけ）。
import { computed, nextTick, reactive, watch, type ComputedRef, type Ref } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { isRecord } from './configShape.js'
import type { GroupRow, ItemRow, TableRow } from './useInventoryRows.js'

export interface GroupOpenSource {
  /** 開閉を残すときの名前（棚卸・発注のセッション）。無ければ残さない */
  openStateKey: () => unknown
  /** 親の絞り込み。切り替えたら全部開く */
  itemFilter: () => unknown
  sortMode: Ref<string>
  grouped: Ref<boolean>
  rows: Ref<TableRow[]>
}

const SEP = '\u0000'
const AUTO_OPEN_MAX = 3

function _strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

export function useGroupOpen(src: GroupOpenSource) {
  const expandedGroups = reactive<Record<string, true>>({})
  function _gkey(label: string): string { return src.sortMode.value + SEP + label }

  // 開閉を人が触った／自動で開いた並び。グループが少ないときに一度だけ自動で開くための印
  const _touchedModes = new Set<string>()
  // 開閉の保存（sessionStorage・直近の1セッションぶんだけ）。下の自動オープンより先に読む
  function _loadOpenState(): void {
    const key = src.openStateKey()
    if (!key) return
    try {
      const v: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEYS.tableOpen) || 'null')
      if (!isRecord(v) || v.key !== key) return
      for (const k of _strings(v.open)) expandedGroups[k] = true
      for (const m of _strings(v.touched)) _touchedModes.add(m)
    } catch (_) { /* 読めなければ畳んだ状態から */ }
  }
  function _saveOpenState(): void {
    const key = src.openStateKey()
    if (!key) return
    try {
      sessionStorage.setItem(STORAGE_KEYS.tableOpen, JSON.stringify({ key, open: Object.keys(expandedGroups), touched: [..._touchedModes] }))
    } catch (_) { /* 保存できなくても操作は続ける */ }
  }
  _loadOpenState()
  watch(src.openStateKey, _loadOpenState)
  watch(expandedGroups, _saveOpenState, { deep: true })

  function toggleGroup(row: GroupRow): void {
    _touchedModes.add(src.sortMode.value)
    const k = _gkey(row.label)
    if (expandedGroups[k]) delete expandedGroups[k]
    else expandedGroups[k] = true
  }
  function isGroupExpanded(row: GroupRow): boolean { return !!expandedGroups[_gkey(row.label)] }

  function _groups(): GroupRow[] {
    return src.rows.value.filter((r): r is GroupRow => r.type === 'group-header')
  }

  function collapseAll(): void {
    _touchedModes.add(src.sortMode.value)
    const prefix = src.sortMode.value + SEP
    Object.keys(expandedGroups).forEach(k => { if (k.startsWith(prefix)) delete expandedGroups[k] })
  }

  function expandAll(): void {
    for (const row of _groups()) {
      expandedGroups[_gkey(row.label)] = true
    }
  }

  // 親の絞り込み（在庫タブの要補充・要確認など）に切り替えたら、当てはまる品目をすぐ見せる。
  // 閉じたグループの中に隠れていると、絞ったのに何も無いように見える
  watch(src.itemFilter, f => { if (f) nextTick(expandAll) })

  // 数を入れた・登録した品目のグループを開く（入れた直後に、その行が見えるように）
  function revealItem(item: unknown): void {
    if (!src.grouped.value) return
    const row = src.rows.value.find((r): r is ItemRow => r.type !== 'group-header' && r.item === item && r._grp != null)
    if (row?._grp != null) expandedGroups[_gkey(row._grp)] = true
  }

  // 表ヘッダーの ▶/▼ から全開閉する。グループ行と同じ操作・同じ記号で揃える
  // （文字ボタンを2つ並べるより、開いているかどうかが一目で分かる）。
  function toggleAllGroups(): void {
    if (hasAllExpanded.value) collapseAll()
    else expandAll()
  }

  const hasAllExpanded: ComputedRef<boolean> = computed(() => {
    const groups = _groups()
    if (groups.length === 0) return true
    return groups.every(r => isGroupExpanded(r))
  })

  // 閉じたグループの品目は見えない（グループにしない並びは全部見える）
  function isRowVisible(row: ItemRow): boolean {
    if (!src.grouped.value) return true
    if (row._grp == null) return true
    return !!expandedGroups[_gkey(row._grp)]
  }

  // グループが3つまでなら最初から開いておく。畳んだままだと、数えた数も品目も1つも見えない
  // 画面から始まる（User 2026-11-13）。人が一度でも開閉した並びには手を出さない。
  const _groupLabels = computed(() => (src.grouped.value ? _groups().map(r => r.label) : []))
  watch(() => [src.sortMode.value, _groupLabels.value.length] as const, ([mode, n]) => {
    if (!n || n > AUTO_OPEN_MAX || _touchedModes.has(mode)) return
    _touchedModes.add(mode)
    expandAll()
  }, { immediate: true })

  return { toggleGroup, isGroupExpanded, collapseAll, expandAll, revealItem, toggleAllGroups, hasAllExpanded, isRowVisible }
}
