// 振り分け画面（AxisAssignFocus）が見ている分け方と、その中身（分類先・品目の所属・件数）。
// 分け方そのもの（グループ）の作成・名前の変更・削除の欄もここ。REF-001 で画面から分けた。
import { ref, computed, watch } from 'vue'
import { ROUTE } from './useConfig.js'
import type { useConfig } from './useConfig.js'
import { useLayerWhile } from './useEscapeKey.js'
import { askConfirm } from './askConfirm.js'

type ConfigApi = ReturnType<typeof useConfig>

export interface AxisChoiceDeps extends Pick<ConfigApi, 'config' | 'setAxisName' | 'clearAxis'> {
  /** 開いたときの分け方（導線なら ROUTE） */
  initialAxis: () => number
}

export interface NamedAxis { index: number, name: string }

export function useAxisChoice({ config, setAxisName, clearAxis, initialAxis }: AxisChoiceDeps) {
  // ── 対象の軸（分類）─────────────────────────────────────────
  // 棚卸の導線（initialAxis = ROUTE・User決定 2026-10-30）。並び替えとは別の枠で、この画面を紫で使う。
  // 導線の名前は変えない・もう一方への切り替えも無い。場所の中の順番は「入れる｜順番」で見える所に出す
  const isRoute = computed(() => initialAxis() === ROUTE)
  const G = computed(() => (isRoute.value ? '場所' : '分類先'))   // 画面の言葉
  const namedAxes = computed<NamedAxis[]>(() => {
    if (isRoute.value) return [{ index: ROUTE, name: '導線' }]
    const names = config.axisNames ?? ['', '']
    const out: NamedAxis[] = []
    if (names[0]) out.push({ index: 0, name: names[0] })
    if (names[1]) out.push({ index: 1, name: names[1] })
    return out
  })
  const activeAxis = ref(initialAxis() ?? 0)
  watch(namedAxes, arr => {
    if (!arr.some(a => a.index === activeAxis.value)) activeAxis.value = arr[0]?.index ?? 0
  }, { immediate: true })

  /**
   * グループ（保管場所・仕入先など）そのものの作成・名前の変更・削除。
   *
   * 以前はデータ管理の画面にあり、ここは未設定だと「管理画面で追加してください」と
   * 突き放すだけだった。**設定する場所と使う場所が離れている**と、作りに戻って、
   * また開き直して、の往復になる。作るのも使うのもここで完結させる。
   */
  const axisPanel = ref(false)
  const axisDraft = ref('')
  const axisErr   = ref('')
  const editingAxis = ref(-1)   // -1 = 追加中 / 0,1 = その番号の名前を変更中
  const freeAxisSlot = computed(() => {
    const names = config.axisNames ?? []
    if (!(names[0] || '').trim()) return 0
    if (!(names[1] || '').trim()) return 1
    return -1
  })
  // ジャンルは取込元データ由来。並び順の選択肢としては同格だが、名前も中身も編集できない
  const genreCount = computed(() =>
    new Set(Object.values(config.categories || {}).filter(Boolean)).size)

  function openAxisPanel(idx = -1): void {
    editingAxis.value = idx
    axisDraft.value = idx >= 0 ? (config.axisNames?.[idx] ?? '') : ''
    axisErr.value = ''
    axisPanel.value = true
  }
  function closeAxisPanel(): void { axisPanel.value = false; axisErr.value = ''; editingAxis.value = -1 }
  useLayerWhile(() => axisPanel.value, closeAxisPanel)
  function saveAxis(): void {
    const n = axisDraft.value.trim()
    if (!n) return
    const idx = editingAxis.value >= 0 ? editingAxis.value : freeAxisSlot.value
    if (idx < 0) { axisErr.value = 'グループは2つまでです'; return }
    if (!setAxisName(idx, n)) { axisErr.value = 'ほかのグループと同じ名前です'; return }
    activeAxis.value = idx
    closeAxisPanel()
  }
  async function dropAxis(idx: number): Promise<void> {
    const name = config.axisNames?.[idx]
    if (!await askConfirm({ title: `グループ「${name}」を削除しますか？`, body: '分類先も、品目を分けた先もすべて外れます。', ok: '削除する', danger: true })) return
    clearAxis(idx)
    closeAxisPanel()
  }

  // 見ている並び替えの名前と、もう一方（見出しの「⇄ 切り替える」。タブは外した・User決定 2026-10-10）
  const axisName  = computed(() => namedAxes.value.find(a => a.index === activeAxis.value)?.name || '')
  const otherAxis = computed(() => namedAxes.value.find(a => a.index !== activeAxis.value) || null)

  const tagMap  = computed(() => activeAxis.value === ROUTE ? (config.tagsR ?? {}) : activeAxis.value === 0 ? (config.tagsA ?? {}) : (config.tagsB ?? {}))
  const defined = computed(() => activeAxis.value === ROUTE ? (config.axisGroupsR ?? []) : activeAxis.value === 0 ? (config.axisGroupsA ?? []) : (config.axisGroupsB ?? []))
  const groups  = computed(() => {
    const set = new Set(defined.value)
    for (const v of Object.values(tagMap.value)) for (const g of (v || [])) set.add(g)
    const extras = [...set].filter(g => !defined.value.includes(g))
    return [...defined.value, ...extras]
  })
  function itemGroups(item: string): string[] { return tagMap.value[item] || [] }

  // 非表示品目は振り分け対象外（進捗・プール・件数すべてから除外）
  const hiddenSet = computed(() => new Set(config.hiddenItems))
  const visibleOrder = computed(() => config.order.filter(i => !hiddenSet.value.has(i)))

  const groupCount = computed(() => {
    const m: Record<string, number> = {}
    for (const g of groups.value) m[g] = 0
    for (const it of visibleOrder.value) for (const g of itemGroups(it)) m[g] = (m[g] || 0) + 1
    return m
  })

  return {
    isRoute, G, namedAxes, activeAxis,
    axisPanel, axisDraft, axisErr, editingAxis, freeAxisSlot, genreCount,
    openAxisPanel, closeAxisPanel, saveAxis, dropAxis,
    axisName, otherAxis, defined, groups, itemGroups, hiddenSet, visibleOrder, groupCount,
  }
}
