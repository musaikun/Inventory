// 振り分け画面（AxisAssignFocus）の「分類先の中の品目の並び」: 振り分け済みシートの並び替え・タップ順、
// 導線の「入れる｜順番」、シートから外す。REF-001 で画面から分けた。
import { ref, computed, watch, nextTick } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import { useListDragReorder } from './useListDragReorder.js'
import type { useConfig } from './useConfig.js'

type ConfigApi = ReturnType<typeof useConfig>

export interface SheetOrderDeps extends Pick<ConfigApi,
  'reorderAxisItems' | 'axisItemSequence' | 'addItemToGroup' | 'removeItemFromGroup'> {
  activeAxis: Ref<number>
  target: ComputedRef<string>
  hiddenSet: ComputedRef<Set<string>>
  itemGroups: (item: string) => string[]
  showFlash: (msg: string, item: string) => void
  offerUndo: (msg: string, sub: string, undo: () => void) => void
  /** 導線の「入れる｜順番」を切り替えたとき（画面下の一言を消す） */
  onRouteModeChange: () => void
}

/** 振り分け済みシートの品目と、その並び替え（運ぶ・タップ順） */
function _useSheetSort(d: SheetOrderDeps) {
  const { activeAxis, target } = d
  // 件数は畳んだ帯でも押せる。ここで面積を広げると、シートを閉じた後に品目一覧の
  // 位置が変わり、次に押す行を探し直すことになるので、回転だけ止めて開く。
  const assignedItems = computed(() =>
    target.value ? d.axisItemSequence(activeAxis.value).filter(i => !d.hiddenSet.value.has(i) && d.itemGroups(i).includes(target.value)) : []
  )
  // ── 振り分け済みシートの並び替え ─────────────────────────────
  // 棚卸・発注カードの「分類先の中の並び」は、並び替えごとの品目の並び（axisItemOrderA/B）で出る。
  // ここで並べ替えると、その分類先の品目が今いる位置の集合へ新しい順で置き直される
  // （他の分類先の並びも、品目全体の並び＝ジャンル順の元も動かない）。
  const sheetListEl = ref<HTMLElement | null>(null)
  const sheetSorting = ref(false)     // 並び替えモードか
  const tapOrderOn = ref(false)       // その中の「タップ順で並べる」
  const tapSeq = ref<string[]>([])    // タップした順の品目名

  function _applyItemOrder(next: string[]): void {
    const before = [...assignedItems.value]
    if (next.join('|') === before.join('|')) return
    const axis = activeAxis.value
    if (!d.reorderAxisItems(axis, next)) return
    d.offerUndo('並び順を変えました', `${target.value} の中の ${next.length} 件`, () => {
      d.reorderAxisItems(axis, before)
      d.showFlash('並び順を戻しました', '')
    })
  }

  const sheetDrag = useListDragReorder({
    listEl: sheetListEl,
    rowSelector: '.af-sheet-item',
    // 「外す」「確認」は押せるままにする（押し続けても掴みにしない）
    ignoreSelector: '.af-sheet-off, .af-sheet-item-go',
    keyAttr: 'item',
    currentOrder: () => assignedItems.value,
    commitOrder: _applyItemOrder,
    focusAfterKeyboard: (row: HTMLElement) => nextTick(() => row.querySelector<HTMLElement>('.af-sheet-handle')?.focus()),
  })

  function enterSheetSorting(): void { sheetSorting.value = true }
  function exitSheetSorting(): void  { sheetSorting.value = false; exitTapOrder() }
  // 品目は分類先より数が多く、1件ずつ運ぶと時間がかかる。
  // 上から順にタップしていくだけで並ぶ道を別に用意する。
  function enterTapOrder(): void {
    sheetDrag.cleanup()
    tapSeq.value = []
    tapOrderOn.value = true
  }
  function exitTapOrder(): void { tapOrderOn.value = false; tapSeq.value = [] }
  function tapOrderNo(item: string): number {
    const i = tapSeq.value.indexOf(item)
    return i < 0 ? 0 : i + 1
  }
  function tapOrderPick(item: string): void {
    const i = tapSeq.value.indexOf(item)
    // もう一度タップしたら列から外す。後ろの番号は自動で繰り上がる
    if (i >= 0) tapSeq.value.splice(i, 1)
    else tapSeq.value.push(item)
  }
  function applyTapOrder(): void {
    if (!tapSeq.value.length) { exitTapOrder(); return }
    // タップした順が上。触らなかったものは今の順のまま後ろへ回す
    const picked = tapSeq.value.filter(n => assignedItems.value.includes(n))
    const rest = assignedItems.value.filter(n => !picked.includes(n))
    _applyItemOrder([...picked, ...rest])
    d.showFlash(`${picked.length}件をタップした順に並べました`, '')
    exitTapOrder()
  }

  return { assignedItems, sheetListEl, sheetSorting, tapOrderOn, tapSeq, sheetDrag, enterSheetSorting, exitSheetSorting, enterTapOrder, exitTapOrder, tapOrderNo, tapOrderPick, applyTapOrder, _applyItemOrder }
}

/** 導線の「入れる｜順番」（User決定 2026-10-30） */
function _useRouteMode(d: SheetOrderDeps, sheet: Sheet) {
  const { target } = d
  const { assignedItems, _applyItemOrder, tapSeq, exitTapOrder } = sheet
  // ── 導線の「入れる｜順番」（User決定 2026-10-30）──────────────────────
  // 順番は奥のシート（件数 → ⇅ 並び替え → タップ順）に隠れていて気づけなかったので、画面の上で切り替える。
  // 順番: 今の場所の品目だけを並べ、棚の上から押すと 1, 2, 3…（タップ順の仕組みをそのまま使う）。
  // ⋮⋮ を長押しで運ぶ（押した行が番号になるのと取り合わないよう、掴めるのはつまみだけ）
  const routeMode = ref<'put' | 'order'>('put')   // 'put' 入れる | 'order' 順番
  const placeNo = computed(() => new Map(assignedItems.value.map((n, i) => [n, i + 1])))
  const ordListEl = ref<HTMLElement | null>(null)
  const ordDrag = useListDragReorder({
    listEl: ordListEl,
    rowSelector: '.af-ord-row',
    keyAttr: 'item',
    currentOrder: () => assignedItems.value,
    commitOrder: _applyItemOrder,
    focusAfterKeyboard: undefined,
  })
  function onOrdDown(e: PointerEvent): void {
    const t = e.target instanceof Element ? e.target : null
    if (tapSeq.value.length || !t?.closest('.af-ord-handle')) return
    ordDrag.onDown(e)
  }
  function setRouteMode(m: 'put' | 'order'): void {
    routeMode.value = m
    d.onRouteModeChange()
    exitTapOrder()
    ordDrag.cleanup()
  }
  watch(target, () => { if (routeMode.value === 'order') { exitTapOrder(); ordDrag.cleanup() } })

  return { routeMode, placeNo, ordListEl, ordDrag, onOrdDown, setRouteMode }
}

/** シートから振り分けを外す（戻り道を出す） */
function _useUnassign(d: SheetOrderDeps) {
  const { activeAxis, target } = d
  // シートから振り分けを外す。外すと一覧のどこにあるか分からなくなるので戻り道を出す。
  function unassign(item: string): void {
    const g = target.value
    if (!g) return
    d.removeItemFromGroup(activeAxis.value, item, g)
    d.offerUndo(`「${item}」を ${g} から外しました`, '', () => {
      d.addItemToGroup(activeAxis.value, item, g)
    })
  }

  return { unassign }
}

type Sheet = ReturnType<typeof _useSheetSort>

export function useAxisSheetOrder(d: SheetOrderDeps) {
  const sheet = _useSheetSort(d)
  const route = _useRouteMode(d, sheet)
  const { _applyItemOrder, ...sheetApi } = sheet
  function dispose(): void {
    sheet.sheetDrag.cleanup()
    route.ordDrag.cleanup()
  }
  return { ...sheetApi, ...route, ..._useUnassign(d), dispose }
}
