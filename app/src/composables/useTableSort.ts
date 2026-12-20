// 品目の表の並べ方と絞り込みの選び方（InventoryTable から移した → REF-001）。
// 'route'（棚卸の導線・User決定 2026-10-30）| 'category' | 'axisA' | 'axisB'（名前の無い軸は 'order' に倒す）。
// 導線があれば最初は導線の順（作った導線を使う側。無ければ今までどおり分類）。
import { computed, ref, type Ref } from 'vue'
import { notify, askText } from './askConfirm.js'
import { ROUTE } from './configAxis.js'
import { showAxisAssign, axisAssignInitial } from './appMenuState.js'
import type { ItemConfig } from './configTypes.js'
import type { ItemRow } from './useInventoryRows.js'

/** 並べ替え・絞り込みのボタン1つ */
export interface SegOpt { value: string, label: string }

export type SortConfig = Partial<Pick<ItemConfig, 'axisNames' | 'axisGroupsR'>>

export interface TableSortSource {
  config: Ref<SortConfig>
  readOnly: () => boolean
  orderMode: () => boolean
  /** 並び替えの名前を付ける（もう一方と同じ名前なら false） */
  setAxisName: (index: number, name: string) => boolean
}

const GROUPED = ['route', 'category', 'axisA', 'axisB']

export function useTableSort(src: TableSortSource) {
  const _names = (): string[] => src.config.value.axisNames ?? ['', '']
  const hasRoute = computed(() => (src.config.value.axisGroupsR ?? []).length > 0)
  const sortMode = ref(hasRoute.value ? 'route' : 'category')
  const filterMode = ref('all')       // 'all' | 'filled' | 'empty'

  // 並べ替え軸の選択肢（軸名が設定されている汎用軸のみ追加）
  const sortOpts = computed<SegOpt[]>(() => {
    const opts: SegOpt[] = [
      ...(hasRoute.value ? [{ value: 'route', label: '導線' }] : []),
      { value: 'category', label: '分類' },
    ]
    const names = _names()
    if (names[0]) opts.push({ value: 'axisA', label: names[0] })
    if (names[1]) opts.push({ value: 'axisB', label: names[1] })
    return opts
  })

  // 「並び替えを追加」ボタン（空きスロットがあり、編集可能なときだけ）
  const canAddAxis = computed(() => {
    if (src.readOnly()) return false
    const names = _names()
    return !names[0] || !names[1]
  })
  async function onAddAxis(): Promise<void> {
    const names = _names()
    const idx = !names[0] ? 0 : (!names[1] ? 1 : -1)
    if (idx < 0) return
    const other = (names[idx === 0 ? 1 : 0] || '').trim()
    const name: unknown = await askText({
      title: '並び替えの名前', placeholder: '例：場所・仕入先', ok: '追加する',
      validate: (v: string) => (v === other ? 'その名前は既に使われています' : ''),
    })
    if (!name || typeof name !== 'string') return
    // もう一方の並び替えと同じ名前は付けられない（タブが見分けられなくなる）
    if (!src.setAxisName(idx, name)) { notify('その名前は既に使われています'); return }
    sortMode.value = idx === 0 ? 'axisA' : 'axisB'  // 追加した並び替えに切替
    axisAssignInitial.value = idx
    showAxisAssign.value = true                      // 振り分けページへ
  }
  // アクティブな自作並び替えタブの ✎ から振り分けページへ
  function openAxisEdit(value: string): void {
    axisAssignInitial.value = value === 'route' ? ROUTE : value === 'axisA' ? 0 : 1
    showAxisAssign.value = true
  }

  function selectSort(v: string): void { sortMode.value = v }

  // 未設定の軸を選んだ状態でも壊れないよう、実効モードにフォールバック
  const effectiveSort = computed(() => {
    const m = sortMode.value
    const names = _names()
    if (m === 'axisA' && !names[0]) return 'order'
    if (m === 'axisB' && !names[1]) return 'order'
    if (m === 'route' && !hasRoute.value) return 'category'
    return m
  })
  const isGroupedMode = computed(() => GROUPED.includes(effectiveSort.value))

  const filterOpts = computed<SegOpt[]>(() => src.orderMode()
    ? [
        { value: 'all',    label: 'すべて' },
        { value: 'filled', label: '確認済み' },
        { value: 'empty',  label: '未確認' },
      ]
    : [
        { value: 'all',    label: 'すべて' },
        { value: 'filled', label: '入力済み' },
        { value: 'empty',  label: '未入力' },
      ])

  // preview: 現在の並び替え軸で、その品目が振り分けられているグループ名（多ロケーションは複数）
  function previewGroups(row: ItemRow): string[] {
    const m = effectiveSort.value
    if (m === 'route') return Array.isArray(row.tagR) ? row.tagR : []
    if (m === 'axisA') return Array.isArray(row.tagA) ? row.tagA : []
    if (m === 'axisB') return Array.isArray(row.tagB) ? row.tagB : []
    if (m === 'category') return row.category ? [row.category] : []
    return []
  }

  return {
    sortMode, filterMode, sortOpts, filterOpts, canAddAxis, onAddAxis, openAxisEdit, selectSort,
    effectiveSort, isGroupedMode, previewGroups,
  }
}
