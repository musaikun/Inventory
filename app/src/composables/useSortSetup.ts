// 並び替え（保管場所などでの振り分け）の進み具合と、振り分けの画面を開く操作。
// ホームの「並び替え」タイルと、はじめて使うときの大きなおすすめで共通（User決定 2026-10-04）。
// 名前の付いた並び替えのうち、いちばん振り分けが進んでいるもので判断する。
import { notify, askText } from './askConfirm.js'
import { computed } from 'vue'
import { useConfig, ROUTE } from './useConfig.js'
import { showAxisAssign, axisAssignInitial, axisAssignUnassigned } from './appMenuState.js'
import { can, denyMessage } from './useAuth.js'

/** 状態と、使う他の composable */
function _sortSetupSetup() {
  const { config, setAxisName } = useConfig()

  // 名前の付いた並び替えごとの進み具合（在庫タブの並び替えカードのボタン・User決定 2026-10-10）
  const axesProgress = computed(() => {
    const hidden = new Set(config.hiddenItems ?? [])
    const items = (config.order ?? []).filter(n => !hidden.has(n))
    const names = config.axisNames ?? ['', '']
    const out: { idx: number, name: string, assigned: number, total: number }[] = []
    for (const idx of [0, 1]) {
      if (!(names[idx] || '').trim()) continue
      const tags = (idx === 0 ? config.tagsA : config.tagsB) ?? {}
      const assigned = items.reduce((n, it) => n + (tags[it]?.length ? 1 : 0), 0)
      out.push({ idx, name: names[idx] ?? '', assigned, total: items.length })
    }
    return out
  })
  const sortProgress = computed(() => {
    let best: (typeof axesProgress.value)[number] | null = null
    for (const a of axesProgress.value) if (!best || a.assigned > best.assigned) best = a
    const total = (config.order ?? []).filter(n => !new Set(config.hiddenItems ?? []).has(n)).length
    return { best, total }
  })
  /** 空いている並び替えの枠（0/1）。2つとも使っていれば -1 */
  const freeSlot = computed(() => {
    const names = config.axisNames ?? ['', '']
    if (!(names[0] || '').trim()) return 0
    if (!(names[1] || '').trim()) return 1
    return -1
  })
  // 'none' = まだ1つも振り分けていない / 'half' = 途中まで / 'done' = すべて振り分け済み / '' = 品目なし
  const sortStage = computed(() => {
    const { best, total } = sortProgress.value
    if (!total) return ''
    if (!best || best.assigned === 0) return 'none'
    return best.assigned < total ? 'half' : 'done'
  })

  // ── 棚卸の導線（並び替えとは別の枠・User決定 2026-10-30）──────────────
  // places: 場所の名前（歩く順）／ missing: どの場所にも入っていない品目（非表示は除く）／ more: 「まだ他にある」
  const routeStats = computed(() => {
    const hidden = new Set(config.hiddenItems ?? [])
    const items = (config.order ?? []).filter(n => !hidden.has(n))
    const tags = config.tagsR ?? {}
    const more = new Set(config.routeMore ?? [])
    let missing = 0, moreN = 0
    for (const it of items) {
      if (!tags[it]?.length) missing++
      else if (more.has(it)) moreN++
    }
    return { places: [...(config.axisGroupsR ?? [])], total: items.length, missing, more: moreN, done: items.length - missing - moreN }
  })
  return {
    config, setAxisName, axesProgress, sortProgress, freeSlot, sortStage, routeStats,
  }
}
type SortSetupAx = ReturnType<typeof _sortSetupSetup>

/** 振り分けの画面を開く。並び替えがまだ無ければ名前（既定は「保管場所」）を決めてから */
async function openSort(ax: SortSetupAx): Promise<boolean> {
  if (!can('sort')) { notify(denyMessage('sort')); return false }
  let idx = ax.sortProgress.value.best?.idx
  if (idx == null) {
    const names = ax.config.axisNames ?? ['', '']
    idx = (names[0] || '').trim() ? ((names[1] || '').trim() ? 0 : 1) : 0
    if (!(names[idx] || '').trim()) {
      const name = await _askAxisName(ax, idx, '保管場所')
      if (!name) return false
      if (!ax.setAxisName(idx, name)) { notify('その名前は既に使われています'); return false }
    }
  }
  axisAssignInitial.value = idx
  showAxisAssign.value = true
  return true
}

/** 決まった並び替えの振り分けの画面を開く */
function openSortAxis(idx: number): boolean {
  if (!can('sort')) { notify(denyMessage('sort')); return false }
  axisAssignInitial.value = idx
  axisAssignUnassigned.value = false
  showAxisAssign.value = true
  return true
}

// 並び替えの名前を訊く。もう一方と同じ名前は、閉じずにその場で伝える
function _askAxisName(ax: SortSetupAx, idx: number, initial = ''): Promise<string | null> {
  const other = ((ax.config.axisNames ?? [])[idx === 0 ? 1 : 0] || '').trim()
  return askText({
    title: '並び替えの名前', placeholder: '例：保管場所・仕入先', initial, ok: '追加する',
    validate: v => (v === other ? 'その名前は既に使われています' : ''),
  })
}

/**
 * 並び替えを1つ足して、その振り分けの画面を開く。name を渡さなければ名前を訊く
 */
async function addSortAxis(ax: SortSetupAx, name: string | null = null): Promise<boolean> {
  if (!can('sort')) { notify(denyMessage('sort')); return false }
  const idx = ax.freeSlot.value
  if (idx < 0) return false
  const n = (name ?? (await _askAxisName(ax, idx)) ?? '').trim()
  if (!n) return false
  if (!ax.setAxisName(idx, n)) { notify('その名前は既に使われています'); return false }
  return openSortAxis(idx)
}

/** 導線の振り分けを開く。unassigned = 入っていない品目だけを出して開く */
function openRoute({ unassigned = false }: { unassigned?: boolean } = {}): boolean {
  if (!can('sort')) { notify(denyMessage('sort')); return false }
  axisAssignInitial.value = ROUTE
  axisAssignUnassigned.value = unassigned
  showAxisAssign.value = true
  return true
}

export function useSortSetup() {
  const ax = _sortSetupSetup()
  const bind = <A extends unknown[], R>(f: (ax: SortSetupAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  return {
    sortProgress: ax.sortProgress, sortStage: ax.sortStage, axesProgress: ax.axesProgress, freeSlot: ax.freeSlot, openSort: bind(openSort),
    openSortAxis, addSortAxis: bind(addSortAxis), routeStats: ax.routeStats, openRoute,
  }
}
