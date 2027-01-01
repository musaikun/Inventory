// 振り分け画面（AxisAssignFocus）のまとめて動かす操作: 前回の棚卸の数えた順で並べる・まだ分けていない品目をまとめる。
// REF-001 で画面から分けた。
import { ref, computed, watch } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import { latestCountOrder, orderByCount } from '../services/countOrder.js'

import { ROUTE } from './useConfig.js'
import type { useConfig } from './useConfig.js'

export const REST_GROUP = 'その他'

/** 数えた順に並べ直す前に見せる、変わる場所ごとの今 → 後と、変わらない場所 */
export interface CountPreview {
  changed: { group: string, before: string[], after: string[], moved: number }[]
  same: string[]
}

type ConfigApi = ReturnType<typeof useConfig>
type CountPlace = Parameters<ConfigApi['applyCountPlaces']>[1][number]

export interface CountOrderDeps extends Pick<ConfigApi,
  'config' | 'axisItemSequence' | 'setAxisItemOrder' | 'axisLayoutSnapshot' | 'restoreAxisLayout' |
  'applyCountPlaces' | 'addAxisGroup' | 'addItemsToGroup'> {
  /** 棚卸履歴（新しい順） */
  snapshots: () => object[]
  activeAxis: Ref<number>
  groups: ComputedRef<string[]>
  hiddenSet: ComputedRef<Set<string>>
  visibleOrder: ComputedRef<string[]>
  itemGroups: (item: string) => string[]
  isUnmeasured: (item: string) => boolean
  withBusy: (label: string, fn: () => void) => Promise<void>
  offerUndo: (msg: string, sub: string, undo: () => void, opts?: { sticky?: boolean }) => void
  /** 見出しの ⋯ を閉じる */
  closeMore: () => void
  emitHideItems: (items: string[]) => void
  emitUnhideItems: (items: string[]) => void
}

/** 前回の棚卸の数えた順で並べる（User決定 2026-10-04） */
function _useCountOrder(d: CountOrderDeps) {
  const { activeAxis, groups, hiddenSet } = d
  // ── 前回の棚卸の数えた順で並べる（User決定 2026-10-04）────────────────
  // まだ振り分けていなければ場所を作る、振り分け済みなら各場所の中だけを並べ直す
  const countSource = computed(() => latestCountOrder(d.snapshots(), new Set(d.config.order)))
  const countMode = ref<'' | 'create' | 'reorder'>('')        // '' = 閉じている / 'create' / 'reorder'
  const axisHasAssignments = computed(() => {
    const c = d.config
    const map = (activeAxis.value === ROUTE ? c.tagsR : activeAxis.value === 0 ? c.tagsA : c.tagsB) ?? {}
    return Object.values(map).some(v => v?.length)
  })
  function openCountOrder(): void { d.closeMore(); countMode.value = axisHasAssignments.value ? 'reorder' : 'create' }

  /**
   * 振り分け済みで並べ直すときの「今 → 後」。場所ごとに、順番の変わる場所だけを出す
   * （User要望 2026-10-10: 何が変わったか分からない・押し間違えても気づかない を防ぐ）。
   * まだどこにも入っていない品目は、一覧での見え方と同じく「その他」として扱う。
   */
  // 数えた日（棚卸の記録の date）。読めなければ空
  const countDate = computed(() => {
    const snap = countSource.value?.snap
    return typeof snap === 'object' && snap !== null && 'date' in snap && typeof snap.date === 'string' ? snap.date : ''
  })
  const countPreview = computed((): CountPreview | null => {
    if (countMode.value !== 'reorder' || !countSource.value) return null
    const before = d.axisItemSequence(activeAxis.value)
    const after: string[] = orderByCount(before, countSource.value.seqs)
    const groupsOf = (i: string) => (d.itemGroups(i).length ? d.itemGroups(i) : [REST_GROUP])
    const names = [...groups.value]
    if (!names.includes(REST_GROUP)) names.push(REST_GROUP)
    const changed: CountPreview['changed'] = [], same: string[] = []
    for (const g of names) {
      const inG = (i: string) => !hiddenSet.value.has(i) && groupsOf(i).includes(g)
      const b = before.filter(inG), a = after.filter(inG)
      if (!b.length) continue
      const moved = a.filter((x, k) => b[k] !== x).length
      if (moved) changed.push({ group: g, before: b, after: a, moved }); else same.push(g)
    }
    return { changed, same }
  })

  // 並べ直した品目の印（↑前へ・↓後へ）。ページを出るか、元に戻すまで残す
  const movedMarks = ref<Record<string, 'up' | 'down'>>({})
  watch(activeAxis, () => { movedMarks.value = {} })

  function applyCountOrder(places?: CountPlace[] | null): Promise<void> {
    return d.withBusy('並べ直しています…', () => _applyCountOrder(places))
  }
  function _applyCountOrder(places?: CountPlace[] | null): void {
    const src = countSource.value
    if (!src) { countMode.value = ''; return }
    const preview = places ? null : countPreview.value
    const before = d.axisLayoutSnapshot(activeAxis.value)
    if (places) d.applyCountPlaces(activeAxis.value, places)
    d.setAxisItemOrder(activeAxis.value, orderByCount(d.axisItemSequence(activeAxis.value), src.seqs))
    countMode.value = ''
    if (places) {
      d.offerUndo(`${places.length}つの場所に分けて、数えた順に並べました`, '', () => d.withBusy('元に戻しています…', () => d.restoreAxisLayout(before)), { sticky: true })
      return
    }
    const marks: Record<string, 'up' | 'down'> = {}
    for (const c of preview?.changed ?? []) {
      c.after.forEach((x, k) => {
        const was = c.before.indexOf(x)
        if (was !== k && !marks[x]) marks[x] = k < was ? 'up' : 'down'
      })
    }
    movedMarks.value = marks
    const where = (preview?.changed ?? []).map(c => c.group).join('・')
    d.offerUndo(`数えた順に並べ直しました（${Object.keys(marks).length}品目）`, where, () => d.withBusy('元に戻しています…', () => {
      d.restoreAxisLayout(before)
      movedMarks.value = {}
    }), { sticky: true })
  }

  return { countSource, countDate, countMode, axisHasAssignments, openCountOrder, countPreview, movedMarks, applyCountOrder }
}

/** まだ分けていない品目をまとめる（User要望 2026-10-10） */
function _useRestToOther(d: CountOrderDeps) {
  const { activeAxis } = d
  // ── まだ分けていない品目をまとめる（User要望 2026-10-10）─────────────
  // 大きな店では、今は扱っていない品目もリストに残っている。振り分ける必要は無いのに、
  // 残っていると振り分けが完了にならない。残りを「その他」へまとめて完了にできるようにする。
  // 数えもしない品目は非表示も選べる（非表示は進捗の数に入らない）。
  const restOpen = ref(false)
  const restItems = computed(() => d.visibleOrder.value.filter(i => d.itemGroups(i).length === 0))
  const restUnused = computed(() => restItems.value.filter(i => d.isUnmeasured(i)))

  function restToOther({ hideUnused = false } = {}): Promise<void> {
    return d.withBusy('まとめています…', () => _restToOther(hideUnused))
  }
  function _restToOther(hideUnused: boolean): void {
    const axis = activeAxis.value
    const before = d.axisLayoutSnapshot(axis)
    const hide = hideUnused ? [...restUnused.value] : []
    const hideSet = new Set(hide)
    const toOther = restItems.value.filter(i => !hideSet.has(i))
    if (toOther.length) {
      d.addAxisGroup(axis, REST_GROUP)
      d.addItemsToGroup(axis, toOther, REST_GROUP)
    }
    if (hide.length) d.emitHideItems(hide)
    restOpen.value = false
    const msg = [toOther.length && `${toOther.length}品目を「${REST_GROUP}」にまとめました`, hide.length && `${hide.length}品目を非表示にしました`]
      .filter(Boolean).join('・')
    d.offerUndo(msg, 'あとから1つずつ別の場所へ移せます', () => {
      d.withBusy('元に戻しています…', () => {
        d.restoreAxisLayout(before)
        if (hide.length) d.emitUnhideItems(hide)
      })
    }, { sticky: true })
  }

  return { restOpen, restItems, restUnused, restToOther }
}

export function useAxisCountOrder(d: CountOrderDeps) {
  return { ..._useCountOrder(d), ..._useRestToOther(d) }
}
