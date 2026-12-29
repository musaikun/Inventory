// 振り分け画面（AxisAssignFocus）の品目プール: 検索・絞り込み・使う順・ジャンルの畳み。REF-001 で画面から分けた。
import { ref, reactive, computed, nextTick } from 'vue'
import type { ComputedRef } from 'vue'
import type { useConfig } from './useConfig.js'

/** 棚卸履歴の1回分のうち、ここで見るところ */
export interface PoolSnapshot { items?: { item: string, qty?: number | null }[] }

type ConfigApi = ReturnType<typeof useConfig>

export interface PoolFilterDeps extends Pick<ConfigApi, 'config'> {
  hiddenSet: ComputedRef<Set<string>>
  itemGroups: (item: string) => string[]
  isMore: (item: string) => boolean
  isRoute: ComputedRef<boolean>
  snapshots: () => PoolSnapshot[]
  startUnassigned: boolean
  /** 「〜のみ」を切り替えたとき（開きかけのスワイプを戻す） */
  onOnlyChange: () => void
}

/** 品目一覧の1行。ジャンルの見出し（head あり・item は空）か品目（head は undefined） */
export interface PoolListRow { head: string | undefined, count: number, item: string }

export const USAGE = 3
const OTHER = 'その他'

/** 検索と「だけ」の絞り込み（使った・数えていない・新しい・非表示は互いに素） */
function _useFilterToggles(d: PoolFilterDeps) {
  const search = ref('')
  const unassignedOnly = ref(d.startUnassigned)
  const usedOnly = ref(false)        // 直近の棚卸で入力があった品目だけ
  const neverUsedOnly = ref(false)   // 逆に、一度も数えていない品目だけ（非表示にする候補を探す用）
  const newOnly = ref(false)         // 前回の棚卸の時点でリストに無かった品目だけ
  // 非表示にした品目だけ。ここでは左スワイプが「表示に戻す」（青）になる
  const hiddenOnly = ref(false)
  // この4つは互いに素。1つ押したら他は降ろす
  function _onlyFilter(which: '' | 'used' | 'never' | 'new' | 'hidden'): void {
    usedOnly.value      = which === 'used'
    neverUsedOnly.value = which === 'never'
    newOnly.value       = which === 'new'
    hiddenOnly.value    = which === 'hidden'
    d.onOnlyChange()
  }
  function toggleUsedOnly(): void      { _onlyFilter(usedOnly.value ? '' : 'used') }
  function toggleNeverUsedOnly(): void { _onlyFilter(neverUsedOnly.value ? '' : 'never') }
  function toggleNewOnly(): void       { _onlyFilter(newOnly.value ? '' : 'new') }
  function toggleHiddenOnly(): void    { _onlyFilter(hiddenOnly.value ? '' : 'hidden') }
  const searchEl = ref<HTMLInputElement | null>(null)
  function clearSearch(): void { search.value = ''; nextTick(() => searchEl.value?.focus()) }

  return { search, searchEl, clearSearch, unassignedOnly, usedOnly, neverUsedOnly, newOnly, hiddenOnly, toggleUsedOnly, toggleNeverUsedOnly, toggleNewOnly, toggleHiddenOnly }
}

/** 直近の棚卸で使った品目・新しい品目と、絞り込んだ品目の一覧 */
function _usePool(d: PoolFilterDeps, f: Filters) {
  const { config } = d
  const { search, unassignedOnly, usedOnly, neverUsedOnly, newOnly, hiddenOnly } = f
  const usage = computed(() => {
    const m: Record<string, number> = {}
    for (const s of d.snapshots().slice(0, USAGE)) for (const it of (s.items || [])) {
      if (it.qty !== null && it.qty !== undefined) m[it.item] = (m[it.item] || 0) + 1
    }
    return m
  })
  const hasUsage = computed(() => Object.keys(usage.value).length > 0)

  /**
   * 「新規」と「未計測」の見分け。
   *
   * 以前は `未使用` の1種類しか無く、**何が未使用なのか読めなかった**。実際に見ているのは
   * 消費ではなく**計測の有無**なので、名前を `未計測` にし、窓（直近3回）も画面に出す。
   *
   * そのうえで、数えていない理由は2つに分かれる:
   *   新規   … 前回の棚卸の時点で**リストに無かった**（だから数えようが無い）
   *   未計測 … リストには居たのに、直近3回とも数量が入っていない
   * 両方とも `usage` は0なので、分けないと新しく入れた品目まで「ずっと数えていない」に
   * 見える。**前回のスナップショットに居たかどうか**で先に切り分ける。
   *
   * 棚卸が1度も無ければ、どちらも比べる相手が無いので出さない。
   */
  const lastSnapItems = computed(() => {
    const s = d.snapshots()[0]
    return s ? new Set((s.items || []).map(it => it.item)) : null
  })
  const isNew = (item: string): boolean => (lastSnapItems.value ? !lastSnapItems.value.has(item) : false)
  const isUnmeasured = (item: string): boolean => hasUsage.value && !usage.value[item] && !isNew(item)
  /** いま掛けている絞り込みの意味。短いチップだけでは読めないので、押したときに1行出す */
  const filterNote = computed(() => {
    if (hiddenOnly.value)    return '非表示にした品目です。左にスワイプすると一覧に戻せます。'
    if (neverUsedOnly.value) return '直近3回の棚卸で、一度も数量が入っていない品目です。'
    if (newOnly.value)       return '前回の棚卸の時点では、リストに無かった品目です。'
    if (usedOnly.value)      return '直近3回の棚卸で、1回でも数量が入った品目です。'
    if (unassignedOnly.value) return d.isRoute.value ? 'まだどの場所にも入れていない品目と、「まだ」（他の場所にもある）の品目です。' : 'まだどの分類先にも入れていない品目です。'
    return ''
  })

  const _norm = (s: string): string => (s || '').normalize('NFKC').toLowerCase()

  const poolItems = computed(() => {
    const q = _norm(search.value.trim())
    let arr = config.order.filter(i =>
      (hiddenOnly.value ? d.hiddenSet.value.has(i) : !d.hiddenSet.value.has(i)) &&
      (!q || _norm(i).includes(q)) &&
      (!usedOnly.value || (usage.value[i] ?? 0) > 0) &&
      (!neverUsedOnly.value || isUnmeasured(i)) &&
      (!newOnly.value || isNew(i)) &&
      (!unassignedOnly.value || d.itemGroups(i).length === 0 || d.isMore(i))
    )
    // 振り分け状態では並べ替えない（タップした品目がその場から動かないように）。
    // 使用頻度のみで安定ソート（頻度は棚卸履歴由来でセッション中は不変＝並びが動かない）。
    arr = [...arr].sort((a, b) => (usage.value[b] ?? 0) - (usage.value[a] ?? 0))
    // 導線の未振り分け: 入れ忘れの「まだ」を先に片付けるので上へ寄せる
    if (unassignedOnly.value && d.isRoute.value) arr = [...arr.filter(d.isMore), ...arr.filter(i => !d.isMore(i))]
    return arr
  })

  return { usage, hasUsage, lastSnapItems, isNew, isUnmeasured, filterNote, poolItems }
}

/** ジャンル別アコーディオン（取込元にジャンルがある場合） */
function _useGenres(d: PoolFilterDeps, pool: Pool, f: Filters) {
  const { config } = d
  const { poolItems } = pool
  const { search, unassignedOnly, usedOnly, neverUsedOnly, newOnly, hiddenOnly } = f
  // ── ジャンル別アコーディオン（取込元にジャンルがある場合）───────
  const hasGenres = computed(() => Object.keys(config.categories || {}).length > 0)
  const groupedPool = computed(() => {
    const map = new Map<string, string[]>()
    for (const it of poolItems.value) {
      const cat = String(config.categories?.[it] || OTHER)
      const list = map.get(cat)
      if (list) list.push(it); else map.set(cat, [it])
    }
    const entries = [...map.entries()].sort(([a], [b]) => {
      if (a === OTHER) return 1
      if (b === OTHER) return -1
      const ca = config.categoryCodes?.[a], cb = config.categoryCodes?.[b]
      if (ca != null && cb != null) return Number(ca) - Number(cb)
      if (ca != null) return -1
      if (cb != null) return 1
      return a.localeCompare(b, 'ja')
    })
    return entries.map(([cat, items]) => ({ cat, items }))
  })
  const openCat = reactive<Record<string, boolean>>({})   // 既定は閉じた状態（未キー=閉）
  function toggleCat(c: string): void { openCat[c] = !openCat[c] }
  /** 一覧に並べる順: ジャンルがあれば見出しと開いたジャンルの品目、無ければ品目だけ（見出しの行は item が空） */
  const listRows = computed<PoolListRow[]>(() => hasGenres.value
    ? groupedPool.value.flatMap(g => [
        { head: g.cat, count: g.items.length, item: '' },
        ...(openCat[g.cat] ? g.items.map(item => ({ head: undefined, count: 0, item })) : []),
      ])
    : poolItems.value.map(item => ({ head: undefined, count: 0, item })))

  /** 一覧のどこにあるか見せるため、絞り込みを外して品目のジャンルを開く */
  function revealItem(item: string): void {
    search.value = ''
    unassignedOnly.value = false
    usedOnly.value = false
    neverUsedOnly.value = false
    newOnly.value = false
    hiddenOnly.value = false
    if (hasGenres.value) openCat[String(config.categories?.[item] || OTHER)] = true
  }

  return { hasGenres, groupedPool, openCat, toggleCat, listRows, revealItem }
}

type Filters = ReturnType<typeof _useFilterToggles>
type Pool = ReturnType<typeof _usePool>

export function useAxisPoolFilter(d: PoolFilterDeps) {
  const f = _useFilterToggles(d)
  const pool = _usePool(d, f)
  return { ...f, ...pool, ..._useGenres(d, pool, f) }
}
