<script setup>
import { useLayerWhile } from '../composables/useEscapeKey.js'
import { notify, askText } from '../composables/askConfirm.js'
import LineIcon from './LineIcon.vue'
import { ref, computed, reactive, watch, nextTick, onUnmounted } from 'vue'
import { useConfig, ROUTE } from '../composables/useConfig.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { useRowHideSwipe, REVEAL_AT } from '../composables/useRowHideSwipe.js'
import { sortHiddenByRecent, hiddenAtLabel } from '../utils/hiddenItems.js'
import { useHorizontalSwipe } from '../composables/useSwipe.js'
import { isSupplyItem, normalize } from '../utils/itemMatcher.js'
import { showAxisAssign, axisAssignInitial, registerInnerLayerCloser } from '../composables/appMenuState.js'
import { itemImageUrl } from '../services/itemImages.js'
import { canSeeMoney } from '../composables/useAuth.js'
import ItemImageViewer from './ItemImageViewer.vue'

const { config: liveConfig, setAxisName } = useConfig()

const props = defineProps({
  inventory:        { type: Object,  required: true },
  filledCount:      { type: Number,  required: true },
  readOnly:         { type: Boolean, default: false },
  recountFlags:     { type: Object,  default: null },
  // 目立たせたい品目 { 品目名: true }。履歴で「複数人が変更した品目」を示すのに使う。
  // 入力の可否には影響しない（表示だけ）。
  highlightItems:   { type: Object,  default: null },
  categoryScope:    { type: String,  default: 'all' },
  typingMap:        { type: Object,  default: null },
  conflictLocked:   { type: Object,  default: null },
  configSource:     { type: Object,  default: null },
  manualItems:      { type: Array,   default: () => [] },
  hiddenItems:      { type: Array,   default: () => [] }, // 手動で非表示にした品目名
  canManageList:    { type: Boolean, default: true },  // 並び替え/非表示/絞り込みの操作可否（ゲストは false）
  // ゲストが「非表示にしてほしい」とホストへ申請できるか。並び替えや絞り込みは開けない
  // （リストの正はホスト側にあるため、ゲストが直接変えられるものは増やさない）。
  canRequestHide:   { type: Boolean, default: false },
  preview:          { type: Boolean, default: false }, // 品目マスタ確認用: 数量欄に振り分け先を表示・入力/進捗なし
  orderMap:         { type: Object,  default: null },  // 発注セッション: { 品目: { orderQty, by } } を行に表示
  orderNone:        { type: Array,   default: null },  // 発注セッション: 「発注なしで確定」した品目（0 と出す・入力済みに数える）
  orderMode:        { type: Boolean, default: false }, // 発注セッションか（発注チップ表示の切替）
  itemNotes:        { type: Object,  default: null },  // 品目の備考 { [item]: { text } }。品目名の下に1行出す
  carriedStock:     { type: Object,  default: null },  // 発注: 参考に持ち込んだ前回の棚卸 { [item]: { qty, unit } }（確認済みには数えない）
  // ── 入出庫（棚卸・発注と同じ一覧を使うための調整。既定はすべて従来動作 ──
  noteMap:          { type: Object,  default: null },  // { 品目: 補足文字列 } を行のヒント欄へ出す（理論在庫など）
  hideAmount:       { type: Boolean, default: false }, // 金額列を出さない（在庫金額ではない画面用）
  searchTerm:       { type: String,  default: '' },    // 品目名の絞り込み（空=絞り込みなし）
  // 親が持つ絞り込み条件（filters スロットと対で使う）。null = 内蔵フィルターを使う
  itemFilter:       { type: Function, default: null },
  // 「非表示設定品目」「非表示にした順」を足し、並び替えをタブではなくチップで出す
  // （データ管理の設定済み品目一覧）。作ったグループは「設定済みグループ」の枠の中で切り替える。
  // どちらも非表示の品目だけを出す。前者は取込由来のジャンル別、後者は直前に隠したものが先頭で、
  // 誤って隠したものを遡って探せる。
  hiddenTabs:       { type: Boolean, default: false },
  // 表の上を左右にスワイプして並び替えのタブを切り替える（データ管理の設定済み品目一覧）。
  // 行の左スワイプ（非表示）と取り合うので、行を操作できない確認用の表でだけ使う
  swipeTabs:        { type: Boolean, default: false },
  // 一覧の行を左にスワイプで非表示にする（品目を管理しない画面でも・在庫タブ。User 2026-12-02）。押すと hide-item
  swipeHide:        { type: Boolean, default: false },
  // 連続入力・進捗のヘッダー行を出さない（ホームの在庫。件数はチップで出す・User決定 2026-10-04）
  hideHeader:       { type: Boolean, default: false },
  // 表を親の高さいっぱいに広げ、枠の中だけでスクロールする（ホームの在庫。見出し行は上に残る・User 2026-10-04）
  fillHeight:       { type: Boolean, default: false },
  // 「N / M 件入力済み」を押せるようにする（ひとりの棚卸で自分の変更履歴を開く。☰ から移した）
  progressTappable: { type: Boolean, default: false },
  // グループの帯に「入力済み/件数」と進捗バーを出さず、件数だけにする（在庫タブ。
  // 数える画面ではないので、0/3 と出ると「数えていない」と読める・User 2026-11-13）
  hideProgress:     { type: Boolean, default: false },
  // グループの開閉を、同じタブの再読み込みをまたいで覚える鍵（棚卸・発注のセッションID）。
  // 数えている途中で読み込み直すと全部畳まれ、どこまで見ていたかを失っていた（User 2026-11-14）
  openStateKey:     { type: String,  default: '' },
})

const emit = defineEmits(['update', 'remove', 'tap', 'edit-item', 'delete-item', 'hide-item', 'unhide-item', 'request-hide', 'progress-tap'])

// 品目名の正規化はキャッシュする。1000品目の一覧では1打鍵ごとに全件を
// normalize することになり、端末によっては入力が引っかかる。品目名は不変なので使い回せる。
const _normCache = new Map()
function _normName(name) {
  let v = _normCache.get(name)
  if (v === undefined) { v = normalize(name); _normCache.set(name, v) }
  return v
}

const manualSet = computed(() => new Set(props.manualItems))
const hiddenSet = computed(() => new Set(props.hiddenItems))
// 非表示シートの並びは「最後に隠した順」。引き切ったスワイプは確認なしで決まるので、
// 誤操作に気づいて開いたとき、直前に隠れたものが必ず先頭に来るようにする。
// 時刻を持たない品目（この記録より前に隠したもの）は後ろへ回り、時刻は出さない。
const hiddenRows = computed(() => {
  const at = config.value.hiddenAt ?? {}
  return sortHiddenByRecent(props.hiddenItems, at).map(name => ({ name, at: hiddenAtLabel(at[name]) }))
})
// リスト操作（並び替え・非表示・絞り込み）ができるか。ゲスト/読み取り専用は不可。
const canManage = computed(() => props.canManageList && !props.readOnly)
// 非表示スワイプを開けるか。ホストは自分で隠し、ゲストは申請だけを出せる。
// **申請は hide-item ではなく request-hide** を出す。同じイベントで区別を親に任せると、
// 親が分岐を落としたときにゲストの端末だけが隠れて、次の config 同期で戻る形になる。
const canSwipeHide  = computed(() => canManage.value || props.swipeHide || (props.canRequestHide && !props.readOnly))
const hideIsRequest = computed(() => !canManage.value && !props.swipeHide)

// 完了済み詳細では凍結スナップショットの config を使い、通常はライブ config を使う
const config = computed(() => props.configSource ?? liveConfig)

function _isSupply(item) {
  return isSupplyItem(item, config.value.categories)
}

// ── 並べ替え / フィルター ─────────────────────────────────────────────────────
// 'route'（棚卸の導線・User決定 2026-10-30）| 'category' | 'alpha' | 'axisA' | 'axisB' | 'hidden' | 'hiddenAt'
// 導線があれば最初は導線の順（作った導線を使う側。無ければ今までどおりジャンル）
const hasRoute     = computed(() => (config.value.axisGroupsR ?? []).length > 0)
const ROUTE_NONE   = '導線に入っていない'   // 導線の並びで、どの場所にも入っていない品目の見出し（最後に出す）
const sortMode     = ref(hasRoute.value ? 'route' : 'category')
const filterMode   = ref('all')       // 'all' | 'filled' | 'empty'

// 並べ替え軸の選択肢（軸名が設定されている汎用軸のみ追加）
const sortOpts = computed(() => {
  const opts = [
    ...(hasRoute.value ? [{ value: 'route', label: '導線' }] : []),
    { value: 'category', label: '分類' },
  ]
  const names = config.value.axisNames ?? ['', '']
  if (names[0]) opts.push({ value: 'axisA', label: names[0] })
  if (names[1]) opts.push({ value: 'axisB', label: names[1] })
  if (props.hiddenTabs) {
    opts.push({ value: 'hidden',   label: '非表示設定品目' })
    opts.push({ value: 'hiddenAt', label: '非表示にした順' })
  }
  return opts
})

// 「並び替えを追加」ボタン（空きスロットがあり、編集可能なときだけ）
const canAddAxis = computed(() => {
  if (props.readOnly) return false
  const names = config.value.axisNames ?? ['', '']
  return !names[0] || !names[1]
})
async function onAddAxis() {
  const names = config.value.axisNames ?? ['', '']
  const idx = !names[0] ? 0 : (!names[1] ? 1 : -1)
  if (idx < 0) return
  const other = (names[idx === 0 ? 1 : 0] || '').trim()
  const name = await askText({
    title: '並び替えの名前', placeholder: '例：場所・仕入先', ok: '追加する',
    validate: v => (v === other ? 'その名前は既に使われています' : ''),
  })
  if (!name) return
  // もう一方の並び替えと同じ名前は付けられない（タブが見分けられなくなる）
  if (!setAxisName(idx, name)) { notify('その名前は既に使われています'); return }
  sortMode.value = idx === 0 ? 'axisA' : 'axisB'  // 追加した並び替えに切替
  axisAssignInitial.value = idx
  showAxisAssign.value = true                      // 振り分けページへ
}
// アクティブな自作並び替えタブの ✎ から振り分けページへ
function openAxisEdit(value) {
  axisAssignInitial.value = value === 'route' ? ROUTE : value === 'axisA' ? 0 : 1
  showAxisAssign.value = true
}

// ── スワイプでタブを切り替える（swipeTabs のときだけ）──────────────
// 左へ払う＝右隣のタブ、右へ払う＝左隣のタブ。端では止まる（ループさせると今どこか見失う）
const tabSlide = ref('')   // 'fwd' | 'back' | ''（スワイプで切り替えた向き。表の入り方に使う）
function stepTab(d) {
  const opts = sortOpts.value
  const i = opts.findIndex(o => o.value === sortMode.value)
  const next = opts[i + d]
  if (!next) return
  tabSlide.value = d > 0 ? 'fwd' : 'back'
  sortMode.value = next.value
}
const _tabSwipe = useHorizontalSwipe({ onLeft: () => stepTab(1), onRight: () => stepTab(-1) })
const tabSwipe = {
  onTouchStart:  e => { if (props.swipeTabs) _tabSwipe.onTouchStart(e) },
  onTouchMove:   e => { if (props.swipeTabs) _tabSwipe.onTouchMove(e) },
  onTouchEnd:    e => { if (props.swipeTabs) _tabSwipe.onTouchEnd(e) },
  onTouchCancel: e => { if (props.swipeTabs) _tabSwipe.onTouchCancel(e) },
}
// タブを押して切り替えたときは向きの演出を付けない
function selectSort(v) { tabSlide.value = ''; sortMode.value = v }

// 未設定の軸を選んだ状態でも壊れないよう、実効モードにフォールバック
const _effectiveSort = computed(() => {
  const m = sortMode.value
  const names = config.value.axisNames ?? ['', '']
  if (m === 'axisA' && !names[0]) return 'order'
  if (m === 'axisB' && !names[1]) return 'order'
  if (m === 'route' && !hasRoute.value) return 'category'
  return m
})
// 非表示の品目だけを見るタブ（hiddenTabs のときだけ選べる）
const _isHiddenMode = computed(() => _effectiveSort.value === 'hidden' || _effectiveSort.value === 'hiddenAt')
const _isGroupedMode = computed(() => ['route', 'category', 'alpha', 'axisA', 'axisB', 'hidden'].includes(_effectiveSort.value))
// チップ表示（hiddenTabs）用: 作ったグループだけを枠に入れ、それ以外は並べて出す
const axisChipOpts  = computed(() => sortOpts.value.filter(o => o.value === 'axisA' || o.value === 'axisB'))
const plainChipOpts = computed(() => sortOpts.value.filter(o => o.value !== 'axisA' && o.value !== 'axisB'))

// アコーディオン展開状態は「モード + ラベル」でキー化し、軸切替時の同名グループ混線を防ぐ
const expandedGroups = reactive({})
const SEP = '\u0000'
function _gkey(label) { return _effectiveSort.value + SEP + label }

// 開閉を人が触った／自動で開いた並び。グループが少ないときに一度だけ自動で開くための印
const _touchedModes = new Set()
const AUTO_OPEN_MAX = 3
// 開閉の保存（sessionStorage・直近の1セッションぶんだけ）。下の自動オープンより先に読む
function _loadOpenState() {
  if (!props.openStateKey) return
  try {
    const v = JSON.parse(sessionStorage.getItem(STORAGE_KEYS.tableOpen) || 'null')
    if (v?.key !== props.openStateKey) return
    for (const k of v.open ?? []) expandedGroups[k] = true
    for (const m of v.touched ?? []) _touchedModes.add(m)
  } catch (_) { /* 読めなければ畳んだ状態から */ }
}
function _saveOpenState() {
  if (!props.openStateKey) return
  try {
    sessionStorage.setItem(STORAGE_KEYS.tableOpen, JSON.stringify({ key: props.openStateKey, open: Object.keys(expandedGroups), touched: [..._touchedModes] }))
  } catch (_) { /* 保存できなくても操作は続ける */ }
}
_loadOpenState()
watch(() => props.openStateKey, _loadOpenState)
watch(expandedGroups, _saveOpenState, { deep: true })
function toggleGroup(row) {
  _touchedModes.add(_effectiveSort.value)
  const k = _gkey(row.label)
  if (expandedGroups[k]) delete expandedGroups[k]
  else expandedGroups[k] = true
}
function isGroupExpanded(row) { return !!expandedGroups[_gkey(row.label)] }

// ── 開いているジャンルの帯を上に固定（User決定 2026-10-17）────────────────
// 見出しの下へ隠れた「開いている」グループの帯を、表の見出しのすぐ下に重ねて出す。
// 次のグループの帯が下から来たら、その分だけ押し上げる（連絡先アプリの「あ・か・さ」と同じ）。
const scrollRef = ref(null)
const theadH = ref(0)
const stuck = ref(null)   // { row, push }
const STUCK_H = 38        // 帯の高さ（押し上げの目安）
let _stickRaf = 0
function _computeStuck() {
  _stickRaf = 0
  const el = scrollRef.value
  if (!el || !(props.fillHeight || maxed.value) || props.preview || !_isGroupedMode.value) { stuck.value = null; return }
  const top = el.getBoundingClientRect().top
  theadH.value = el.querySelector('thead')?.getBoundingClientRect().height ?? 0
  const line = top + theadH.value
  const heads = [...el.querySelectorAll('tr.group-header-row')]
  let cur = -1
  for (let i = 0; i < heads.length; i++) {
    if (heads[i].getBoundingClientRect().top < line - 1) cur = i
    else break
  }
  const row = cur >= 0 ? rows.value.find(r => r.type === 'group-header' && r.label === heads[cur].dataset.glabel) : null
  if (!row || !isGroupExpanded(row)) { stuck.value = null; return }
  const next = heads[cur + 1]
  const gap = next ? next.getBoundingClientRect().top - line : Infinity
  stuck.value = { row, push: Math.min(0, gap - STUCK_H) }
}
function onScrollStick() { if (!_stickRaf) _stickRaf = requestAnimationFrame(_computeStuck) }
async function closeStuck() {
  const row = stuck.value?.row
  if (!row) return
  toggleGroup(row)
  await nextTick()
  const el = scrollRef.value
  const head = el?.querySelector(`tr.group-header-row[data-glabel="${CSS.escape(row.label)}"]`)
  if (el && head) el.scrollTop += head.getBoundingClientRect().top - el.getBoundingClientRect().top - theadH.value
  _computeStuck()
}

function collapseAll() {
  _touchedModes.add(_effectiveSort.value)
  const prefix = _effectiveSort.value + SEP
  Object.keys(expandedGroups).forEach(k => { if (k.startsWith(prefix)) delete expandedGroups[k] })
}

function expandAll() {
  for (const row of rows.value.filter(r => r.type === 'group-header')) {
    expandedGroups[_gkey(row.label)] = true
  }
}

// 親の絞り込み（在庫タブの要補充・要確認など）に切り替えたら、当てはまる品目をすぐ見せる。
// 閉じたグループの中に隠れていると、絞ったのに何も無いように見える
watch(() => props.itemFilter, f => { if (f) nextTick(expandAll) })

// 数を入れた・登録した品目のグループを開く（入れた直後に、その行が見えるように）
function revealItem(item) {
  if (!_isGroupedMode.value) return
  const row = rows.value.find(r => r.type !== 'group-header' && r.item === item && r._grp != null)
  if (row) expandedGroups[_gkey(row._grp)] = true
}

const hasExpanded = computed(() => {
  if (!_isGroupedMode.value) return false
  const prefix = _effectiveSort.value + SEP
  return Object.keys(expandedGroups).some(k => k.startsWith(prefix))
})

// 表ヘッダーの ▶/▼ から全開閉する。グループ行と同じ操作・同じ記号で揃える
// （文字ボタンを2つ並べるより、開いているかどうかが一目で分かる）。
function toggleAllGroups() {
  if (hasAllExpanded.value) collapseAll()
  else expandAll()
}

const hasAllExpanded = computed(() => {
  const groups = rows.value.filter(r => r.type === 'group-header')
  if (groups.length === 0) return true
  return groups.every(r => isGroupExpanded(r))
})

// 「入力済み」の意味。棚卸＝在庫を入れた／発注＝発注数を入れた（在庫は任意の参考値）。
// 発注で在庫を数えても「入力済み」に数えると、発注していない品目が済みに見える（User報告 2026-09-29）。
const _noneSet = computed(() => new Set(props.orderNone ?? []))
const _orderedZero = item => _noneSet.value.has(item) && !(Number(props.orderMap?.[item]?.orderQty) > 0)
function _isFilled(item) {
  // 発注は「発注数か在庫のどちらかが入っていれば確認済み」（User決定 2026-10-17。2026-09-29 の「発注数だけ」を置き換え）。
  // 発注なしで確定（0）も確認済み
  if (props.orderMode) return Number(props.orderMap?.[item]?.orderQty) > 0 || _orderedZero(item) || props.inventory[item] != null
  return props.inventory[item] != null
}

// ── カテゴリごとの実際の進捗（フィルターに依存しない・スコープ反映）──────────
// 導線の場所ごとの件数（rows より前に置く。rows は下の watch で作るときにすぐ読まれる）
const routeStats = computed(() => _axisStats(config.value.tagsR, ROUTE_NONE))
const catRealStats = computed(() => {
  const map = {}
  const all = [
    ...config.value.order,
    ...Object.keys(props.inventory).filter(k => !config.value.order.includes(k)),
  ]
  for (const item of all) {
    if (!props.readOnly && hiddenSet.value.has(item)) continue
    if (props.categoryScope === 'food'   && _isSupply(item)) continue
    if (props.categoryScope === 'supply' && !_isSupply(item)) continue
    const cat = config.value.categories?.[item] ?? 'その他'
    if (!map[cat]) map[cat] = { total: 0, filled: 0 }
    map[cat].total++
    if (_isFilled(item)) map[cat].filled++
  }
  return map
})

const filterOpts = computed(() => props.orderMode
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

// ── 表の最大化（PCのブラウザのタブのように・User 2026-10-06）────────────────
// 見出し行の右端のボタンで、表だけを画面いっぱいに広げる／元に戻す。戻る操作・Esc でも戻る
const maxed = ref(false)
let _unregMaxBack = null
watch(maxed, on => {
  _unregMaxBack?.(); _unregMaxBack = null
  if (on) _unregMaxBack = registerInnerLayerCloser(() => { if (!maxed.value) return false; maxed.value = false; return true })
})
onUnmounted(() => { _unregMaxBack?.() })
function onMaxKey(e) { if (e.key === 'Escape' && maxed.value) { e.stopPropagation(); maxed.value = false } }

// ── 行データ生成 ──────────────────────────────────────────────────────────────
const rows = computed(() => {
  // 1. config.value.order 順の行（すべて、entry=null もあり）
  const ordered = config.value.order.map((item, i) => ({
    type:      'item',
    item,
    index:     i + 1,
    entry:     props.inventory[item] ?? null,
    custom:    false,
    unitPrice: config.value.prices?.[item]      ?? null,
    category:  config.value.categories?.[item]  ?? null,
    code:      config.value.codes?.[item]       ?? null,
    prevMonth: config.value.prevMonths?.[item]  ?? null,
    lotSize:   config.value.lotSizes?.[item]    ?? null,
    tagA:      config.value.tagsA?.[item]       ?? [],
    tagB:      config.value.tagsB?.[item]       ?? [],
    tagR:      config.value.tagsR?.[item]       ?? [],
  }))

  // 2. config.value.order に含まれないカスタム品目
  const customs = Object.keys(props.inventory)
    .filter(k => !config.value.order.includes(k))
    .map(item => ({
      type:      'item',
      item,
      index:     '*',
      entry:     props.inventory[item],
      custom:    true,
      unitPrice: config.value.prices?.[item]      ?? null,
      category:  config.value.categories?.[item]  ?? null,
      code:      config.value.codes?.[item]       ?? null,
      prevMonth: config.value.prevMonths?.[item]  ?? null,
      lotSize:   config.value.lotSizes?.[item]    ?? null,
      tagA:      config.value.tagsA?.[item]       ?? [],
      tagB:      config.value.tagsB?.[item]       ?? [],
      tagR:      config.value.tagsR?.[item]       ?? [],
    }))

  // 3. カテゴリスコープフィルター（食材 / 資材・備品）
  let all = [...ordered, ...customs]
  // 3.0 手動非表示（読み取り専用＝完了済み詳細では隠さない）
  if (!props.readOnly && hiddenSet.value.size) {
    all = all.filter(r => !hiddenSet.value.has(r.item))
  }
  if (props.categoryScope === 'food') {
    all = all.filter(r => !_isSupply(r.item))
  } else if (props.categoryScope === 'supply') {
    all = all.filter(r => _isSupply(r.item))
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
  // 3.25 非表示タブは非表示の品目だけ
  if (_isHiddenMode.value) {
    all = all.filter(r => hiddenSet.value.has(r.item))
  }
  // 3.3 親が持つ絞り込み（filters スロットを差した画面。既定は null＝素通り）
  if (props.itemFilter) {
    all = all.filter(r => props.itemFilter(r.item, r))
  }

  // 4. 入力済み/未入力フィルター適用
  let items
  if (props.orderMode && filterMode.value === 'filled') {
    items = all.filter(r => _isFilled(r.item))
  } else if (props.orderMode && filterMode.value === 'empty') {
    items = all.filter(r => !_isFilled(r.item))
  } else if (filterMode.value === 'filled') {
    items = all.filter(r => r.entry !== null)
  } else if (filterMode.value === 'empty') {
    // 未入力は config.value.order 内のみ（カスタム品目は常に入力済みなので対象外）
    items = all.filter(r => !r.custom && r.entry === null)
  } else {
    items = all
  }

  // 5. 並べ替え適用
  const mode = _effectiveSort.value

  if (mode === 'alpha') {
    // 五十音アコーディオン
    const groupMap = new Map()
    for (const row of items) {
      const grp = _kanaGroup(row.item)
      if (!groupMap.has(grp)) groupMap.set(grp, [])
      groupMap.get(grp).push({ ...row, _grp: grp })
    }
    // グループ内は五十音順にソート
    for (const arr of groupMap.values()) {
      arr.sort((a, b) => a.item.localeCompare(b.item, 'ja'))
    }
    // 行順序でソート
    const sorted = [...groupMap.entries()].sort(([a], [b]) =>
      KANA_ORDER.indexOf(a) - KANA_ORDER.indexOf(b)
    )
    const result = []
    for (const [grp, groupRows] of sorted) {
      const real = kanaRealStats.value[grp] ?? { total: groupRows.length, filled: 0 }
      result.push({ type: 'group-header', label: grp, count: real.total, filled: real.filled, isKana: true })
      result.push(...groupRows)
    }
    return result
  }

  if (mode === 'route' || mode === 'category' || mode === 'axisA' || mode === 'axisB' || mode === 'hidden') {
    // ジャンル / 汎用軸 / 導線によるグループ化（共通ロジック）。非表示設定品目は取込由来のジャンル別
    // 軸・導線は多ロケーション対応: 1品目が複数グループに属する場合、各グループに複製して出す
    const emptyLabel = mode === 'route' ? ROUTE_NONE : 'その他'
    const groupsOf = (row) => {
      if (mode === 'category' || mode === 'hidden') return [row.category ?? 'その他']
      const arr = mode === 'route' ? row.tagR : mode === 'axisA' ? row.tagA : row.tagB
      return (Array.isArray(arr) && arr.length) ? arr : [emptyLabel]
    }
    // 非表示設定品目は見えている行（非表示の品目だけ）が件数そのもの
    const statsMap = mode === 'hidden' ? {}
      : mode === 'category' ? catRealStats.value
      : mode === 'route' ? routeStats.value
      : mode === 'axisA' ? axisAStats.value
      :                    axisBStats.value

    const groupMap = new Map()
    for (const row of items) {
      for (const k of groupsOf(row)) {
        if (!groupMap.has(k)) groupMap.set(k, [])
        groupMap.get(k).push({ ...row, _grp: k })
      }
    }
    // グループの中の並び（User 2026-10-04）
    // - 並び替え（軸）: その並び替えで決めた順（振り分けの画面・数えた順）。無い品目は品目リストの順で後ろ
    // - ジャンル: 商品コードがあればコード順、無い品目は品目リスト（取込ファイル）の順で後ろ
    if (mode === 'route' || mode === 'axisA' || mode === 'axisB') {
      const own = (mode === 'route' ? config.value.axisItemOrderR : mode === 'axisA' ? config.value.axisItemOrderA : config.value.axisItemOrderB) ?? []
      const rank = new Map()
      own.forEach((n, i) => { if (!rank.has(n)) rank.set(n, i) })
      const base = own.length
      for (const arr of groupMap.values()) {
        arr.sort((a, b) => (rank.get(a.item) ?? base + (a.index === '*' ? 1e9 : a.index)) - (rank.get(b.item) ?? base + (b.index === '*' ? 1e9 : b.index)))
      }
    } else {
      const code = r => { const c = r.code; return c == null || String(c).trim() === '' ? null : String(c) }
      for (const arr of groupMap.values()) {
        const pos = new Map(arr.map((r, i) => [r, i]))
        arr.sort((a, b) => {
          const ca = code(a), cb = code(b)
          if (ca && cb) return ca.localeCompare(cb, 'ja', { numeric: true }) || pos.get(a) - pos.get(b)
          if (ca) return -1
          if (cb) return 1
          return pos.get(a) - pos.get(b)
        })
      }
    }
    // ジャンルは分類コード順（未設定は末尾）、軸は五十音順（未設定は末尾）
    // 軸は「振り分けページで定義したグループ順」を優先（未定義グループは末尾）
    const axisOrder = mode === 'route' ? (config.value.axisGroupsR ?? [])
      : mode === 'axisA' ? (config.value.axisGroupsA ?? [])
      : mode === 'axisB' ? (config.value.axisGroupsB ?? [])
      : []
    const sorted = [...groupMap.entries()].sort(([a], [b]) => {
      if (a === emptyLabel) return 1
      if (b === emptyLabel) return -1
      if (mode === 'category' || mode === 'hidden') {
        const codeA = config.value.categoryCodes?.[a]
        const codeB = config.value.categoryCodes?.[b]
        if (codeA != null && codeB != null) return codeA - codeB
        if (codeA != null) return -1
        if (codeB != null) return  1
      } else {
        const ia = axisOrder.indexOf(a), ib = axisOrder.indexOf(b)
        if (ia !== -1 || ib !== -1) {
          if (ia === -1) return 1
          if (ib === -1) return -1
          return ia - ib
        }
      }
      return a.localeCompare(b, 'ja')
    })
    const result = []
    for (const [key, groupRows] of sorted) {
      const real = statsMap[key] ?? { total: groupRows.length, filled: 0 }
      result.push({ type: 'group-header', label: key, count: real.total, filled: real.filled, isKana: false })
      result.push(...groupRows)
    }
    return result
  }

  // 非表示にした順（新しい順・グループなし）。時刻の無い品目は元の順のまま後ろへ。
  if (mode === 'hiddenAt') {
    const byName = new Map(items.map(r => [r.item, r]))
    return sortHiddenByRecent([...byName.keys()], config.value.hiddenAt ?? {}).map(n => byName.get(n))
  }

  // その他（フォールバック）: config.value.order 順のまま
  return items
})

// フィルター後の実際の品目数（グループヘッダーを除く）
const visibleItemCount = computed(() =>
  rows.value.filter(r => r.type === 'item').length
)

// ── 価格・金額 ────────────────────────────────────────────────────────────────
const hasPrices = computed(() =>
  config.value.prices && Object.keys(config.value.prices).length > 0
)

// 商品コードは棚卸・発注どちらでも一覧に表示しない（視覚ノイズ）。
// データ自体は保持（バーコード照合／将来の発注送信で商品コードが必要になるため）。
const hasCodes = computed(() => false)

// preview では金額列は出さない（数値なしの確認用途）
const showAmount = computed(() => hasPrices.value && !props.preview && !props.hideAmount && canSeeMoney.value)   // アルバイトには金額を出さない（段 2-3）

// 「誰が発注したか」は、2人以上が発注しているときだけ出す。
// 1台で回している店ではどの行も同じ名前になり、狭い列で名前を削るだけの表示になる。
const showOrderBy = computed(() => {
  if (!props.orderMode || !props.orderMap) return false
  const who = new Set()
  for (const v of Object.values(props.orderMap)) {
    if (v?.orderQty > 0 && v.by) who.add(v.by)
    if (who.size > 1) return true
  }
  return false
})

// 品目の画像（LINE のアイコンのような丸）。写真が1枚も無くても最初から「no image」の丸を出す
// （User 2026-10-03：写真を付けられることが一覧から分かるように）。画像はタップで大きく見る。
// 写真の割り当てを持たない一覧（完了済みの詳細・閲覧用・取込の確認）と preview では出さない。
const hasImages = computed(() => {
  if (props.preview) return false
  const m = config.value.images
  return !!m && typeof m === 'object' && !Array.isArray(m)
})
const imageUrlOf = (item, v = 't') => itemImageUrl(config.value.images?.[item], v)
const viewImage = ref(null)   // 大きく見ている品目

// 列数（[画像列 +] 商品コード列 + 品目列 + 数量列 [+ 金額列]）
const totalCols = computed(() => {
  let n = 2 // 品目 + 数量
  if (hasImages.value)  n++
  if (hasCodes.value)   n++
  if (showAmount.value) n++
  return n
})

// 合計はスコープ対応（食材/資材・備品選択時はその範囲のみ集計）
const grandTotal = computed(() => {
  if (!hasPrices.value) return null
  let total = 0
  let has   = false
  for (const [item, entry] of Object.entries(props.inventory)) {
    if (props.categoryScope === 'food'   && _isSupply(item)) continue
    if (props.categoryScope === 'supply' && !_isSupply(item)) continue
    const price = config.value.prices?.[item]
    if (price == null) continue
    total += entry.qty * price
    has = true
  }
  return has ? Math.round(total) : null
})

// preview: 現在の並び替え軸で、その品目が振り分けられているグループ名（多ロケーションは複数）
function previewGroups(row) {
  const m = _effectiveSort.value
  if (m === 'route') return Array.isArray(row.tagR) ? row.tagR : []
  if (m === 'axisA') return Array.isArray(row.tagA) ? row.tagA : []
  if (m === 'axisB') return Array.isArray(row.tagB) ? row.tagB : []
  if (m === 'category') return row.category ? [row.category] : []
  return []
}

function hiddenAtOf(item) { return hiddenAtLabel(config.value.hiddenAt?.[item]) }

function rowClick(item) {
  if (props.preview) return
  if (swipeItem.value === item && swipeDx.value < 0) { resetSwipe(); return }  // 開いている→タップで閉じる
  if (consumeClick()) return                                                    // 直前がスワイプ操作
  if (props.conflictLocked?.has(item)) return
  emit('tap', item)
}

// ── キーボードナビゲーション ──────────────────────────────────────────────────
function _isRowVisible(row) {
  if (!_isGroupedMode.value) return true   // 非グループ表示は常に可視
  if (row._grp == null) return true
  return !!expandedGroups[_gkey(row._grp)]
}

function _getVisibleItems() {
  // 多ロケーションで同一品目が複数回出るため、品目名で重複排除
  const seen = new Set()
  const out = []
  for (const r of rows.value) {
    if (r.type !== 'item' || !_isRowVisible(r)) continue
    if (seen.has(r.item)) continue
    seen.add(r.item)
    out.push(r.item)
  }
  return out
}

function getNextVisibleItem(currentItem) {
  const list = _getVisibleItems()
  const idx  = list.indexOf(currentItem)
  return (idx >= 0 && idx < list.length - 1) ? list[idx + 1] : null
}

function getPrevVisibleItem(currentItem) {
  const list = _getVisibleItems()
  const idx  = list.indexOf(currentItem)
  return (idx > 0) ? list[idx - 1] : null
}

function _focusRow(item) {
  const els = document.querySelectorAll('.item-row[tabindex="0"]')
  for (const el of els) {
    if (el.dataset.item === item) {
      el.focus()
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      return
    }
  }
}

// 読み取り専用でも行はタップできる（履歴の品目一覧から変更履歴を開く）。
// 移動と tap しか行わないので readOnly でも塞がない。
function onRowKeydown(e, item) {
  switch (e.key) {
    case 'Enter':
    case ' ':
      e.preventDefault()
      rowClick(item)
      break
    case 'ArrowDown':
      e.preventDefault()
      { const next = getNextVisibleItem(item); if (next) _focusRow(next) }
      break
    case 'ArrowUp':
      e.preventDefault()
      { const prev = getPrevVisibleItem(item); if (prev) _focusRow(prev) }
      break
    case 'Tab':
      e.preventDefault()
      if (e.shiftKey) {
        const prev = getPrevVisibleItem(item); if (prev) _focusRow(prev)
      } else {
        const next = getNextVisibleItem(item); if (next) _focusRow(next)
      }
      break
  }
}

// 開閉・並べ方・中身が変わったら、固定する帯を選び直す
watch([rows, maxed, () => props.fillHeight], () => nextTick(_computeStuck), { deep: false })
onUnmounted(() => { if (_stickRaf) cancelAnimationFrame(_stickRaf) })

defineExpose({ getNextVisibleItem, getPrevVisibleItem, revealItem, getVisibleItems: () => _getVisibleItems() })

// グループが3つまでなら最初から開いておく。畳んだままだと、数えた数も品目も1つも見えない
// 画面から始まる（User 2026-11-13）。人が一度でも開閉した並びには手を出さない。
const _groupLabels = computed(() => (_isGroupedMode.value ? rows.value.filter(r => r.type === 'group-header').map(r => r.label) : []))
watch(() => [_effectiveSort.value, _groupLabels.value.length], ([mode, n]) => {
  if (!n || n > AUTO_OPEN_MAX || _touchedModes.has(mode)) return
  _touchedModes.add(mode)
  expandAll()
}, { immediate: true })


const pendingDelete = ref(null)  // 削除確認中の品目名

function requestDelete(item) { pendingDelete.value = item }
function cancelDelete()      { pendingDelete.value = null }
function confirmDelete(item) {
  pendingDelete.value = null
  emit('delete-item', item)
}

// ── 手動非表示（左スワイプ）──────────────────────────────────────────────────
// 操作そのものは useRowHideSwipe が持つ（振り分けの品目一覧と同じ操作にするため）。
const {
  swipeItem, swipeDx, swipeDragging, swipeFull, swipeActionW, swipeActionColor,
  hideDialogItem,
  onRowTouchStart, onRowTouchMove, onRowTouchEnd, onRowTouchCancel,
  openHideDialog, confirmHideDialog, cancelHideDialog, consumeClick, resetSwipe,
} = useRowHideSwipe({
  enabled: () => canSwipeHide.value,   // 読み取り専用・申請も不可な画面ではスワイプしない
  // ゲストは自分では隠せないので、ホストへの「申請」として送る
  onHide: item => emit(hideIsRequest.value ? 'request-hide' : 'hide-item', item),
})

const manageHiddenOpen = ref(false)
useLayerWhile(() => manageHiddenOpen.value, () => { manageHiddenOpen.value = false })
useLayerWhile(() => hideDialogItem.value, () => cancelHideDialog())

// ── 五十音グループ ─────────────────────────────────────────────────────────────
const KANA_ROWS = [
  { label: 'あ行', chars: 'あいうえお' },
  { label: 'か行', chars: 'かきくけこがぎぐげご' },
  { label: 'さ行', chars: 'さしすせそざじずぜぞ' },
  { label: 'た行', chars: 'たちつてとだぢづでど' },
  { label: 'な行', chars: 'なにぬねの' },
  { label: 'は行', chars: 'はひふへほばびぶべぼぱぴぷぺぽ' },
  { label: 'ま行', chars: 'まみむめも' },
  { label: 'や行', chars: 'やゆよ' },
  { label: 'ら行', chars: 'らりるれろ' },
  { label: 'わ行', chars: 'わをん' },
]
const KANA_ORDER = [...KANA_ROWS.map(r => r.label), '漢字', '英字', '数字', '記号']

function _toHira(str) {
  return str
    .normalize('NFKC')
    .replace(/[\u30A1-\u30F6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
}

function _kanaGroup(item) {
  const first = _toHira(item.trim())[0] ?? ''
  for (const row of KANA_ROWS) {
    if (row.chars.includes(first)) return row.label
  }
  if (/[一-鿿㐀-䶿]/.test(first)) return '漢字'
  if (/[A-Za-z]/.test(first)) return '英字'
  if (/[0-9]/.test(first)) return '数字'
  return '記号'
}

// 五十音ごとの進捗（フィルターに依存しない実数値・スコープ反映）
const kanaRealStats = computed(() => {
  const map = {}
  const all = [
    ...config.value.order,
    ...Object.keys(props.inventory).filter(k => !config.value.order.includes(k)),
  ]
  for (const item of all) {
    if (!props.readOnly && hiddenSet.value.has(item)) continue
    if (props.categoryScope === 'food'   && _isSupply(item)) continue
    if (props.categoryScope === 'supply' && !_isSupply(item)) continue
    const grp = _kanaGroup(item)
    if (!map[grp]) map[grp] = { total: 0, filled: 0 }
    map[grp].total++
    if (_isFilled(item)) map[grp].filled++
  }
  return map
})

// 汎用軸ごとの進捗（catRealStats と同じくフィルター非依存・スコープ反映）
function _axisStats(tagMap, emptyLabel = 'その他') {
  const map = {}
  const all = [
    ...config.value.order,
    ...Object.keys(props.inventory).filter(k => !config.value.order.includes(k)),
  ]
  for (const item of all) {
    if (!props.readOnly && hiddenSet.value.has(item)) continue
    if (props.categoryScope === 'food'   && _isSupply(item)) continue
    if (props.categoryScope === 'supply' && !_isSupply(item)) continue
    const arr = tagMap?.[item]
    const groups = (Array.isArray(arr) && arr.length) ? arr : [emptyLabel]
    for (const grp of groups) {
      if (!map[grp]) map[grp] = { total: 0, filled: 0 }
      map[grp].total++
      if (_isFilled(item)) map[grp].filled++
    }
  }
  return map
}
const axisAStats = computed(() => _axisStats(config.value.tagsA))
const axisBStats = computed(() => _axisStats(config.value.tagsB))

// スコープ対応の品目数（ヘッダー表示用）
const scopedTotal = computed(() => {
  const inScope = props.categoryScope === 'all'
    ? config.value.order
    : config.value.order.filter(item => props.categoryScope === 'food' ? !_isSupply(item) : _isSupply(item))
  return inScope.length
})

const scopedFilled = computed(() => {
  const src = props.orderMode
    ? config.value.order.filter(_isFilled).map(n => [n])
    : Object.entries(props.inventory)
  return src.filter(([item]) => {
    if (props.categoryScope === 'food')   return !_isSupply(item)
    if (props.categoryScope === 'supply') return _isSupply(item)
    return true
  }).length
})

// 発注数の単位。入数が2以上なら「口」（まとめて頼む単位）、1なら棚卸の単位
function _orderUnit(row) {
  const d = props.orderMap?.[row.item]
  const lot = Number(d?.lot) || 1
  return lot > 1 ? '口' : (d?.unit || row.entry?.unit || '')
}

function subtotal(row) {
  if (!row.entry || row.unitPrice == null) return null
  return Math.round(row.entry.qty * row.unitPrice)
}

function fmtYen(n) {
  return '¥' + Math.round(n).toLocaleString('ja-JP')
}

</script>

<template>
  <section
    class="inventory-section" :class="{ 'inv-preview': preview, fill: fillHeight || maxed, maxed }"
    :role="maxed ? 'dialog' : undefined" :aria-label="maxed ? '品目の表（最大化）' : undefined"
    @keydown="onMaxKey"
    @touchstart.passive="tabSwipe.onTouchStart"
    @touchmove.passive="tabSwipe.onTouchMove"
    @touchend.passive="tabSwipe.onTouchEnd"
    @touchcancel.passive="tabSwipe.onTouchCancel"
  >
    <!-- ヘッダー行（連続入力も進捗も出さない画面＝ホームの在庫では行ごと出さない） -->
    <div v-if="!hideHeader" class="section-header">
      <!-- 連続入力は常にON（User決定 2026-10-17・トグルは外した） -->
      <div></div>
      <div class="header-right">
        <!-- 進捗。入力画面以外（在庫の閲覧など）は親が差し替える -->
        <slot name="progress" :filled="scopedFilled" :total="scopedTotal">
          <button v-if="!preview && progressTappable" type="button" class="progress progress-tap" title="自分の変更履歴を見る" @click="emit('progress-tap')">
            <strong>{{ scopedFilled }}</strong> / {{ scopedTotal }} 件{{ orderMode ? '確認済み' : '入力済み' }}<span class="progress-more" aria-hidden="true">›</span>
          </button>
          <span v-else-if="!preview" class="progress">
            <strong>{{ scopedFilled }}</strong> / {{ scopedTotal }} 件{{ orderMode ? '確認済み' : '入力済み' }}
          </span>
        </slot>
      </div>
    </div>

    <!-- 並べ替え / フィルター ツールバー -->
    <div class="toolbar">
      <!-- 並べ替え（軸の切替はゲストも可。作成・編集＝✎/＋ はホストのみ） -->
      <div v-if="hiddenTabs" class="sort-chips">
        <button
          v-for="opt in plainChipOpts.slice(0, 1)" :key="opt.value" type="button"
          :class="['sort-chip', { active: sortMode === opt.value }]" :aria-pressed="sortMode === opt.value"
          @click="selectSort(opt.value)"
        >{{ opt.label }}</button>
        <div v-if="axisChipOpts.length" class="sort-chip-box" role="group" aria-label="設定済みグループ">
          <span class="sort-chip-box-label">設定済みグループ</span>
          <button
            v-for="opt in axisChipOpts" :key="opt.value" type="button"
            :class="['sort-chip', { active: sortMode === opt.value }]" :aria-pressed="sortMode === opt.value"
            @click="selectSort(opt.value)"
          >{{ opt.label }}<span
              v-if="sortMode === opt.value && canManage"
              class="seg-edit"
              title="この並び替えのグループを編集"
              @click.stop="openAxisEdit(opt.value)"
            >✎</span></button>
        </div>
        <button
          v-for="opt in plainChipOpts.slice(1)" :key="opt.value" type="button"
          :class="['sort-chip', { active: sortMode === opt.value }]" :aria-pressed="sortMode === opt.value"
          @click="selectSort(opt.value)"
        >{{ opt.label }}</button>
      </div>
      <div v-else class="seg-group">
        <button
          v-for="opt in sortOpts"
          :key="opt.value"
          :class="['seg-btn', { active: sortMode === opt.value }]"
          @click="selectSort(opt.value)"
        >{{ opt.label }}<span
            v-if="sortMode === opt.value && (opt.value === 'route' || opt.value === 'axisA' || opt.value === 'axisB') && canManage"
            class="seg-edit"
            title="この並び替えのグループを編集"
            @click.stop="openAxisEdit(opt.value)"
          >✎</span></button>
        <button
          v-if="canAddAxis && canManage"
          class="seg-btn seg-add"
          title="場所・仕入先など、並び替えを追加"
          @click="onAddAxis"
        >＋</button>
      </div>
      <!-- 絞り込み。画面ごとに意味が違う（棚卸=入力済み/未入力、在庫=在庫あり/要補充）ので
           親が差し替えられるようにする。差し替えたときは itemFilter で行も絞る。 -->
      <slot name="filters">
        <div v-if="!preview" class="seg-group">
          <button
            v-for="opt in filterOpts"
            :key="opt.value"
            :class="['seg-btn', { active: filterMode === opt.value }]"
            @click="filterMode = opt.value"
          >{{ opt.label }}</button>
        </div>
      </slot>
    </div>

    <!-- 非表示の管理（左スワイプで隠した品目。ゲストは操作不可） -->
    <div v-if="canManage && hiddenSet.size > 0" class="hidden-notice" @click="manageHiddenOpen = true">
      非表示 {{ hiddenSet.size }}件 ・ <strong>タップで管理</strong>
    </div>

    <!-- テーブル（fillHeight のときはこの枠の中だけでスクロール） -->
    <div ref="scrollRef" class="inv-scroll" @scroll.passive="onScrollStick">
    <!-- 開いているジャンルの帯を、表の見出しのすぐ下に固定する（User決定 2026-10-17）。
         いま見ている（見出しの下へ隠れた）開いたグループの帯だけ。次の開いた帯が来たら押し上げて入れ替わる。
         押すとそのグループを閉じ、閉じた帯の位置へ戻る。枠の中でスクロールするとき（棚卸・発注）だけ -->
    <div v-if="stuck" class="stuck-wrap" :style="{ top: theadH + 'px' }">
      <div class="stuck-band" :style="{ transform: `translateY(${stuck.push}px)` }" role="button" tabindex="0"
        :aria-label="`${stuck.row.label}を閉じる`" @click="closeStuck" @keydown.enter.prevent="closeStuck">
        <div class="cat-info-row">
          <span class="cat-arrow">▼</span>
          <span class="cat-label">{{ stuck.row.label }}</span>
          <span class="cat-badge"><template v-if="hideProgress">{{ stuck.row.count }}</template><template v-else>{{ stuck.row.filled }}<span class="cat-badge-sep">/</span>{{ stuck.row.count }}</template></span>
        </div>
        <div v-if="!hideProgress" class="cat-progress-track">
          <div class="cat-progress-fill" :class="{ complete: stuck.row.filled === stuck.row.count && stuck.row.count > 0 }"
            :style="{ width: (stuck.row.count > 0 ? stuck.row.filled / stuck.row.count * 100 : 0) + '%' }"></div>
        </div>
      </div>
    </div>
    <table
      :key="swipeTabs ? sortMode : undefined"
      :class="['inv-table', swipeTabs && tabSlide ? `tab-in-${tabSlide}` : '']"
    >
      <thead>
        <!-- グループ表示のときは、この行をタップで全グループを開閉する。
             記号はグループ行と同じ ▶/▼ で、開いているかどうかも兼ねて示す。
             列は分けたまま（数量・金額の見出しを元の位置に残す）。 -->
        <tr
          :class="{ 'thead-toggle': _isGroupedMode }"
          :role="_isGroupedMode ? 'button' : undefined"
          :tabindex="_isGroupedMode ? 0 : undefined"
          :aria-expanded="_isGroupedMode ? String(hasAllExpanded) : undefined"
          :aria-label="_isGroupedMode ? (hasAllExpanded ? 'すべて閉じる' : 'すべて開く') : undefined"
          @click="_isGroupedMode && toggleAllGroups()"
          @keydown.enter.prevent="_isGroupedMode && toggleAllGroups()"
          @keydown.space.prevent="_isGroupedMode && toggleAllGroups()"
        >
          <th v-if="hasImages" class="th-avatar" aria-label="写真"></th>
          <th v-if="hasCodes" class="th-code">商品コード</th>
          <th class="th-name">
            <span class="th-name-in">
              <span><span v-if="_isGroupedMode" class="th-arrow">{{ hasAllExpanded ? '▼' : '▶' }}</span>品目</span>
              <button
                v-if="!preview" type="button" class="th-max"
                :aria-label="maxed ? '表を元の大きさに戻す' : '表を画面いっぱいに広げる'"
                :title="maxed ? '元の大きさに戻す' : '画面いっぱいに広げる'"
                @click.stop="maxed = !maxed" @keydown.enter.stop @keydown.space.stop
              >
                <svg v-if="!maxed" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
                <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>
              </button>
            </span>
          </th>
          <th class="th-qty" :class="{ 'th-qty-order': orderMode }">{{
            preview ? ($slots.qty ? '設定' : _isHiddenMode ? '非表示日時' : '分け先') : '数量' }}</th>
          <th v-if="showAmount" class="th-amount">金額</th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="_isHiddenMode && visibleItemCount === 0" class="hidden-tab-empty-row">
          <td :colspan="totalCols" class="hidden-tab-empty">非表示の品目はありません。</td>
        </tr>
        <template v-for="(row, rowIdx) in rows" :key="row.type === 'group-header' ? `__g__${row.label}` : `${rowIdx}_${row.item}`">

          <!-- グループヘッダー行（クリックでアコーディオン開閉・ジャンル/五十音共通） -->
          <tr v-if="row.type === 'group-header'" class="group-header-row" :data-glabel="row.label" @click="toggleGroup(row)">
            <td :colspan="totalCols" class="group-header-cell">
              <div class="cat-info-row">
                <span class="cat-arrow">{{ isGroupExpanded(row) ? '▼' : '▶' }}</span>
                <span class="cat-label">{{ row.label }}</span>
                <span class="cat-badge">
                  <template v-if="preview || hideProgress">{{ row.count }}</template>
                  <template v-else>{{ row.filled }}<span class="cat-badge-sep">/</span>{{ row.count }}</template>
                </span>
              </div>
              <div v-if="!preview && !hideProgress" class="cat-progress-track">
                <div
                  class="cat-progress-fill"
                  :style="{ width: (row.count > 0 ? row.filled / row.count * 100 : 0) + '%' }"
                  :class="{ complete: row.filled === row.count && row.count > 0 }"
                ></div>
              </div>
            </td>
          </tr>

          <!-- 品目行（展開中のみ表示） -->
          <tr v-else
              v-show="_isRowVisible(row)"
              :class="{ filled: orderMode ? _isFilled(row.item) : row.entry !== null, 'read-only': readOnly, typing: typingMap?.[row.item], conflict: conflictLocked?.has(row.item), highlight: highlightItems?.[row.item], 'swipe-dragging': swipeDragging && swipeItem === row.item }"
              :style="swipeItem === row.item ? { transform: `translateX(${swipeDx}px)` } : null"
              :tabindex="0"
              :data-item="row.item"
              class="item-row"
              @click="rowClick(row.item)"
              @keydown="onRowKeydown($event, row.item)"
              @touchstart.passive="onRowTouchStart($event, row.item)"
              @touchmove.passive="onRowTouchMove"
              @touchend="onRowTouchEnd($event)"
              @touchcancel="onRowTouchCancel">
            <td v-if="hasImages" class="td-avatar">
              <button v-if="imageUrlOf(row.item)" type="button" class="row-avatar" :aria-label="`${row.item}の写真を見る`" @click.stop="viewImage = row.item">
                <img :src="imageUrlOf(row.item)" alt="" loading="lazy" decoding="async" />
              </button>
              <span v-else class="row-avatar row-noimg" aria-hidden="true">no<br>image</span>
            </td>
            <td v-if="hasCodes" class="td-code">{{ row.code ?? '' }}</td>
            <td class="td-name">
              <!-- 左スワイプで現れる非表示アクション（右端に固定表示） -->
              <button
                v-if="swipeItem === row.item && -swipeDx >= REVEAL_AT"
                :class="['row-action', { full: swipeFull }]"
                :style="{ transform: `translateX(${-swipeDx}px)`, width: swipeActionW + 'px', background: swipeActionColor }"
                @click.stop="openHideDialog(row.item)"
              >{{ hideIsRequest ? (swipeFull ? '離すと申請' : '申請') : (swipeFull ? '離すと非表示' : '非表示') }}</button>
              <div class="name-main">
                {{ row.item }}
                <span v-if="row.custom" class="badge">追加</span>
                <span v-if="preview && hiddenSet.has(row.item)" class="badge badge-hidden">非表示</span>
                <span
                  v-if="recountFlags?.[row.item]"
                  class="recount-flag-badge"
                  title="あとで数えるフラグが立っています"
                ><LineIcon name="bookmark" /></span>
                <span v-if="!readOnly && manualSet.has(row.item)" class="manual-actions" @click.stop>
                  <button class="manual-btn-edit" @click="emit('edit-item', row.item)">編集</button>
                  <button class="manual-btn-delete" @click="requestDelete(row.item)">削除</button>
                </span>
              </div>
              <div v-if="itemNotes?.[row.item]?.text" class="item-note" :title="itemNotes[row.item].text"><LineIcon name="note" /> {{ itemNotes[row.item].text }}</div>
              <div v-if="pendingDelete === row.item" class="delete-confirm" @click.stop>
                <span class="delete-confirm-msg">「{{ row.item }}」を削除しますか？</span>
                <button class="delete-confirm-yes" @click="confirmDelete(row.item)">削除</button>
                <button class="delete-confirm-no"  @click="cancelDelete">キャンセル</button>
              </div>
              <div v-else-if="conflictLocked?.has(row.item)" class="conflict-indicator">
                <LineIcon name="zap" /> 競合中 — まとめ役が解決中
              </div>
              <div v-else-if="typingMap?.[row.item]" class="typing-indicator">
                <LineIcon name="pencil" /> {{ typingMap[row.item].name }}が入力中…
              </div>
              <div v-else-if="(preview && $slots.qty) || row.lotSize || row.prevMonth || noteMap?.[row.item]" class="hints-row">
                <template v-if="preview && $slots.qty">
                  <span v-for="g in previewGroups(row)" :key="g" class="prev-hint group-hint">{{ g }}</span>
                  <span v-if="previewGroups(row).length === 0" class="prev-hint">まだ</span>
                </template>
                <span v-if="noteMap?.[row.item]" class="prev-hint note-hint">{{ noteMap[row.item] }}</span>
                <span v-if="row.lotSize"   class="prev-hint lot-hint">ケース入数: {{ row.lotSize }}</span>
                <span v-if="row.prevMonth" class="prev-hint">前月: {{ row.prevMonth }}</span>
              </div>
            </td>
            <td class="td-qty" :class="{ 'td-qty-order': orderMode }">
              <!-- 発注セッション: 発注数と在庫を1つの枠に、それぞれ名前を付けて並べる。
                   数字だけを2か所に置くと、どちらが発注でどちらが在庫か一瞬読めなかった（User報告 2026-09-29）。 -->
              <div
                v-if="orderMode && !preview"
                :class="['oq-box', { filled: orderMap?.[row.item]?.orderQty > 0, zero: _orderedZero(row.item) }]"
                :title="orderMap?.[row.item]?.by ? `${orderMap[row.item].by} が発注` : undefined"
              >
                <span :class="['oq-cell', 'oq-order', { on: orderMap?.[row.item]?.orderQty > 0, zero: _orderedZero(row.item) }]">
                  <span class="oq-label">発注</span>
                  <span class="oq-val">
                    <template v-if="orderMap?.[row.item]?.orderQty > 0">{{ orderMap[row.item].orderQty }}<span class="qty-unit">{{ _orderUnit(row) }}</span></template>
                    <template v-else-if="_orderedZero(row.item)">0<span class="qty-unit">{{ _orderUnit(row) }}</span></template>
                    <template v-else>—</template>
                  </span>
                  <span v-if="showOrderBy && orderMap?.[row.item]?.by" class="order-qty-by">{{ orderMap[row.item].by }}</span>
                </span>
                <span class="oq-sep" aria-hidden="true"></span>
                <span :class="['oq-cell', 'oq-stock', { on: row.entry !== null }]">
                  <span class="oq-label">在庫</span>
                  <span class="oq-val">
                    <template v-if="row.entry !== null">{{ row.entry.qty }}<span v-if="row.entry.unit" class="qty-unit">{{ row.entry.unit }}</span></template>
                    <span v-else-if="carriedStock?.[row.item]" class="oq-carried" title="前回の棚卸の数（この発注ではまだ数えていない）">前回 {{ carriedStock[row.item].qty }}<span v-if="carriedStock[row.item].unit" class="qty-unit">{{ carriedStock[row.item].unit }}</span></span>
                    <template v-else>—</template>
                  </span>
                </span>
              </div>
              <div v-else-if="preview && !$slots.qty && _isHiddenMode" class="preview-groups">
                <span class="preview-hidden-at">{{ hiddenAtOf(row.item) ? `${hiddenAtOf(row.item)} に非表示` : '非表示' }}</span>
              </div>
              <div v-else-if="preview && !$slots.qty" class="preview-groups">
                <span v-for="g in previewGroups(row)" :key="g" class="preview-group-chip">{{ g }}</span>
                <span v-if="previewGroups(row).length === 0" class="preview-group-none">まだ</span>
              </div>
              <!-- 数量セル。画面ごとに出す値が違う（棚卸=入力値、在庫=理論在庫）ので親が差し替える -->
              <slot v-else name="qty" :row="row">
                <div :class="['qty-display', { filled: row.entry !== null }]">
                  <template v-if="row.entry !== null">
                    {{ row.entry.qty }}<span v-if="row.entry.unit" class="qty-unit">{{ row.entry.unit }}</span>
                  </template>
                  <template v-else>—</template>
                </div>
              </slot>
            </td>
            <td v-if="showAmount" class="td-amount">
              <span v-if="subtotal(row) != null" class="amount-value">
                {{ fmtYen(subtotal(row)) }}
              </span>
              <span v-else class="amount-na">—</span>
            </td>
          </tr>

        </template>

        <!-- フィルター結果が0件のとき -->
        <tr v-if="visibleItemCount === 0" class="empty-row">
          <td :colspan="totalCols" class="empty-cell">
            <template v-if="config.order.length === 0">上のフォームから品目を追加してください</template>
            <template v-else-if="filterMode === 'filled'">{{ orderMode ? '確認済みの品目がありません' : '入力済みの品目がありません' }}</template>
            <template v-else-if="filterMode === 'empty'">{{ orderMode ? 'すべての品目を確認しました' : 'すべての品目が入力済みです' }}</template>
            <template v-else>品目がありません</template>
          </td>
        </tr>
      </tbody>

      <!-- 合計行（価格設定済みかつ在庫あり） -->
      <tfoot v-if="grandTotal != null">
        <tr class="total-row">
          <td :colspan="totalCols - 1" class="td-total-label">在庫合計</td>
          <td class="td-total-value">{{ fmtYen(grandTotal) }}</td>
        </tr>
      </tfoot>
    </table>
    </div>

    <!-- 非表示の確認ダイアログ（小さめ・中央）。ゲストは「申請」になる -->
    <div v-if="hideDialogItem" class="hide-dialog-overlay pt-fade" @click.self="cancelHideDialog">
      <div class="hide-dialog pt-dialog">
        <div class="hide-dialog-title">
          {{ hideIsRequest ? 'この品目の非表示をまとめ役に申請しますか？' : 'この品目を非表示にしますか？' }}
        </div>
        <div class="hide-dialog-name">{{ hideDialogItem }}</div>
        <div v-if="hideIsRequest" class="hide-dialog-note">
          まとめ役が承認すると、参加者全員の一覧から外れます
        </div>
        <div class="hide-dialog-actions">
          <button class="hide-dialog-cancel" @click="cancelHideDialog">キャンセル</button>
          <button class="hide-dialog-ok" @click="confirmHideDialog">
            {{ hideIsRequest ? '申請する' : '非表示にする' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 手動非表示の管理シート -->
    <div v-if="manageHiddenOpen" class="hidden-overlay pt-fade" @click.self="manageHiddenOpen = false">
      <div class="hidden-sheet pt-sheet">
        <div class="hidden-sheet-head">
          <span class="hidden-sheet-title">非表示の品目（{{ hiddenSet.size }}）</span>
          <button class="hidden-sheet-close" @click="manageHiddenOpen = false">閉じる</button>
        </div>
        <p class="hidden-sheet-sub">最後に隠したものが上です。戻すと一覧・進捗に再び含まれます。</p>
        <div class="hidden-list">
          <div v-for="r in hiddenRows" :key="r.name" class="hidden-row">
            <span class="hidden-row-name">{{ r.name }}</span>
            <span v-if="r.at" class="hidden-row-at">{{ r.at }}</span>
            <button class="hidden-row-restore" @click="emit('unhide-item', r.name)">戻す</button>
          </div>
          <div v-if="hiddenSet.size === 0" class="hidden-empty">非表示の品目はありません</div>
        </div>
      </div>
    </div>

    <!-- 写真を大きく見る -->
    <ItemImageViewer v-if="viewImage && config.images?.[viewImage]" :item="viewImage" :image-ref="config.images[viewImage]" @close="viewImage = null" />
  </section>
</template>

<style scoped>
.item-note { font-size: 11.5px; font-weight: 600; color: #92400e; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.oq-carried { color: var(--text-muted); font-weight: 500; font-size: 0.85em; white-space: nowrap; }
/* 表は横いっぱいに（棚卸・発注・ホームで同じ・User 2026-10-01）。左右の余白は 6px だけ */
.inventory-section { padding: 0 6px; overflow-x: clip; }
.progress-tap { border: none; background: none; font: inherit; color: inherit; cursor: pointer; padding: 4px 2px; }
.progress-more { margin-left: 4px; color: var(--primary); font-weight: 800; }
/* 親の高さいっぱい：表の見出し行だけを上に残し、行は枠の中でスクロール */
.inventory-section.fill { flex: 1; min-height: 240px; display: flex; flex-direction: column; }
.inventory-section.fill .inv-scroll {
  flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  border-radius: 14px; background: var(--surface); box-shadow: var(--shadow); margin-bottom: 8px;
}
.inventory-section.fill .inv-table { overflow: visible; box-shadow: none; border-radius: 0; }
.inventory-section.fill .inv-table thead th { position: sticky; top: 0; z-index: 2; background: var(--primary-deep); }
.inventory-section.inv-preview { padding: 0; }
/* 開いているジャンルの帯を見出しの下に固定（高さ0の箱を貼り付け、帯はその上に重ねる＝行を押し下げない） */
/* 帯の高さぶんの窓を貼り付け、行の上に重ねる（下の負の余白で行を押し下げない）。
   押し上げられた帯は窓の上端＝表の見出しの下端で切る（表の見出しの上へは出さない） */
.stuck-wrap { position: sticky; z-index: 3; height: 38px; margin-bottom: -38px; overflow: hidden; pointer-events: none; }
.stuck-wrap .stuck-band { pointer-events: auto; }
.stuck-band {
  position: absolute; left: 0; right: 0; top: 0;
  background: #f6fafb; border-left: 3px solid var(--primary); padding: 8px 14px 0;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.12); cursor: pointer; user-select: none;
}
/* 最大化：表だけを画面いっぱいに（モーダル z-index:100 より下・ヘッダーやナビより上） */
.inventory-section.maxed {
  position: fixed; inset: 0; z-index: 90; background: var(--bg); min-height: 0;
  padding: calc(6px + env(safe-area-inset-top, 0px)) 6px calc(6px + env(safe-area-inset-bottom, 0px));
}
.inventory-section.maxed .inv-scroll { margin-bottom: 0; }
.th-name-in { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.th-max {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 24px; margin: -4px -2px -4px 0; border: none; border-radius: 6px;
  background: rgba(255, 255, 255, .16); color: inherit; cursor: pointer;
}
.th-max:active { background: rgba(255, 255, 255, .3); }
.th-max:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }

/* ── セクションヘッダー ── */
.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 4px 10px;
}


.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.progress {
  font-size: 12px;
  color: var(--text-muted);
}

.progress strong {
  color: var(--primary);
  font-weight: 700;
}

/* ── ツールバー ── */
.toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 6px;
  flex-wrap: wrap;
}

.seg-full {
  flex: 1;
}

.seg-group {
  display: flex;
  flex: 1;
  background: #edf5f7;
  border-radius: 10px;
  padding: 3px;
  gap: 2px;
}

.seg-btn {
  flex: 1;
  padding: 6px 2px;
  font-size: 11px;
  font-weight: 600;
  border: none;
  background: transparent;
  border-radius: 8px;
  cursor: pointer;
  color: var(--text-muted);
  transition: background 0.15s, color 0.15s;
  white-space: nowrap;
  line-height: 1.3;
}

.seg-btn.active {
  background: white;
  color: var(--primary);
  box-shadow: 0 1px 3px rgba(0,0,0,0.12);
}

.sort-chips {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.sort-chip {
  min-height: 36px;
  padding: 4px 12px;
  border: 1.5px solid #bfd6dc;
  border-radius: 16px;
  background: #fff;
  color: var(--text-muted);
  font-size: 12.5px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.sort-chip.active {
  border-color: var(--primary);
  background: #ecfeff;
  color: var(--primary);
}
.sort-chip-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 4px 6px 4px 10px;
  border: 1px dashed #bfd6dc;
  border-radius: 12px;
  background: #f6fafb;
}
.sort-chip-box-label {
  font-size: 10.5px;
  font-weight: 700;
  color: #7d969c;
}

.seg-add {
  flex: 0 0 auto;
  color: var(--primary);
  font-weight: 800;
}

.seg-edit {
  display: inline-block;
  margin-left: 5px;
  padding: 0 4px;
  font-size: 12px;
  border-radius: 5px;
  background: rgba(14, 116, 144, 0.12);
}

/* ── よく使う品目トグル ── */




.hidden-notice {
  font-size: 12px;
  color: #3d5a62;
  background: #edf5f7;
  border: 1.5px solid #bfd6dc;
  border-radius: 8px;
  padding: 7px 12px;
  margin-bottom: 8px;
  cursor: pointer;
  line-height: 1.5;
}
.hidden-notice strong { color: #1f3d45; }

/* 非表示の確認ダイアログ（小さめ・中央） */
.hide-dialog-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 70;
  padding: 24px;
}
.hide-dialog-note {
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-muted, #4c6a72);
  margin-top: 6px;
}
.hide-dialog {
  width: 100%;
  max-width: 320px;
  background: #fff;
  border-radius: 16px;
  padding: 20px 18px 16px;
  box-shadow: 0 12px 40px rgba(0,0,0,0.25);
  text-align: center;
}
.hide-dialog-title { font-size: 15px; font-weight: 800; color: #12303a; }
.hide-dialog-name {
  font-size: 14px; font-weight: 700; color: #3d5a62;
  background: #edf5f7; border-radius: 8px; padding: 8px 12px; margin: 12px 0 16px;
  word-break: break-all;
}
.hide-dialog-actions { display: flex; gap: 10px; }
.hide-dialog-cancel, .hide-dialog-ok {
  flex: 1; border-radius: 10px; font-size: 14px; font-weight: 700; padding: 11px; cursor: pointer;
}
.hide-dialog-cancel { border: 1px solid #d6e6ea; background: #fff; color: #4c6a72; }
.hide-dialog-ok { border: none; background: #4c6a72; color: #fff; }
.hide-dialog-ok:active { background: #3d5a62; }

/* 管理シート */
.hidden-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.4);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  z-index: 60;
}
.hidden-sheet {
  width: 100%;
  max-width: 520px;
  max-height: 70vh;
  background: #fff;
  border-radius: 18px 18px 0 0;
  padding: 16px 18px 24px;
  display: flex;
  flex-direction: column;
}
.hidden-sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
}
.hidden-sheet-title { font-size: 15px; font-weight: 800; color: #12303a; }
.hidden-sheet-close {
  border: none; background: none; color: #4c6a72;
  font-size: 13px; font-weight: 700; cursor: pointer; padding: 4px 6px;
}
.hidden-sheet-sub { font-size: 12px; color: #7d969c; margin: 0 0 10px; }
.hidden-list { overflow-y: auto; }
.hidden-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 4px;
  border-bottom: 1px solid #edf5f7;
}
.hidden-row-name { flex: 1; min-width: 0; font-size: 14px; color: #1f3d45; }
.hidden-row-at { flex-shrink: 0; font-size: 11px; font-weight: 700; color: #7d969c; margin-right: 8px; white-space: nowrap; }
.hidden-row-restore {
  border: 1px solid var(--primary-border, #a5f3fc);
  background: #fff;
  color: var(--primary, #0e7490);
  border-radius: 8px;
  font-size: 12px;
  font-weight: 700;
  padding: 5px 14px;
  cursor: pointer;
}
.preview-hidden-at { font-size: 11px; font-weight: 700; color: #dc2626; white-space: nowrap; }
.hidden-empty { font-size: 13px; color: #7d969c; text-align: center; padding: 20px 0; }

/* ── テーブル ── */
.inv-table {
  width: 100%;
  border-collapse: collapse;
  background: var(--surface);
  border-radius: 14px;
  overflow: hidden;
  box-shadow: var(--shadow);
}

.inv-table thead tr {
  background: var(--primary-deep);
  color: white;
}

.inv-table th {
  padding: 11px 14px;
  text-align: left;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
}

/* グループ表示のヘッダーは全開閉ボタンを兼ねる。行そのものが操作対象と分かるようにする */
.inv-table thead tr.thead-toggle { cursor: pointer; user-select: none; }
.inv-table thead tr.thead-toggle:hover { background: var(--primary); }
.inv-table thead tr.thead-toggle:focus { outline: 2px solid #fff; outline-offset: -3px; }
.inv-table thead tr.thead-toggle:focus:not(:focus-visible) { outline: none; }
.th-arrow { display: inline-block; width: 14px; font-size: 10px; }

.th-code   { width: 76px; white-space: nowrap; }
.th-qty    { text-align: center; width: 86px; }
.th-amount { text-align: right;  width: 76px; padding-right: 12px; }

.inv-table tbody tr {
  border-bottom: 1px solid var(--border);
  transition: background 0.15s;
}

.inv-table tbody tr:last-child { border-bottom: none; }
.inv-table tbody tr.filled     { background: #f0fdf4; }

/* ── ジャンルヘッダー行 ── */
.group-header-row {
  background: #f6fafb !important;
  cursor: pointer;
  user-select: none;
}
.group-header-row:hover { background: var(--primary-weak) !important; }

.group-header-cell {
  padding: 8px 14px 0;
  border-left: 3px solid var(--primary);
}

.cat-info-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 700;
  color: var(--primary);
  letter-spacing: 0.04em;
  white-space: nowrap;
  overflow: hidden;
  padding-bottom: 6px;
}

.cat-arrow {
  font-size: 10px;
  width: 12px;
  flex-shrink: 0;
}

.cat-label {
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
  min-width: 0;
}

.cat-badge {
  margin-left: auto;
  font-size: 11px;
  font-weight: 600;
  background: var(--primary-soft);
  color: var(--primary);
  border-radius: 20px;
  padding: 1px 8px;
  white-space: nowrap;
}
.cat-badge-sep { opacity: 0.5; margin: 0 1px; }

/* プログレスバー */
.cat-progress-track {
  height: 5px;
  background: #dcfce7;
  border-radius: 0 0 2px 2px;
  overflow: hidden;
  margin: 0 -14px;
}

.cat-progress-fill {
  height: 100%;
  background: var(--success);
  border-radius: 2px;
  transition: width 0.4s ease;
}

.cat-progress-fill.complete {
  background: #16a34a;
  box-shadow: 0 0 4px rgba(22,163,74,0.5);
}

/* ── 品目行タップ ── */
.item-row {
  cursor: pointer;
  -webkit-tap-highlight-color: rgba(59,130,246,0.1);
  position: relative;
  transition: transform 0.28s cubic-bezier(0.22, 0.61, 0.36, 1);
}
.item-row.swipe-dragging { transition: none; }   /* ドラッグ中は指に即追従 */

/* 左スワイプで現れる非表示アクション（行の右端に固定） */
.row-action {
  position: absolute;
  top: 0;
  bottom: 0;
  right: 0;
  width: 96px;
  border: none;
  background: #4c6a72;
  color: #fff;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.04em;
  cursor: pointer;
  z-index: 3;
  -webkit-tap-highlight-color: transparent;
  transition: background-color 0.18s linear;
}
/* ドラッグ中は指の位置＝色。追従が遅れると「あとどれだけ引くか」が読めなくなる */
.item-row.swipe-dragging .row-action { transition: none; }
/* 背景色は引いた量に応じて inline style が持つので、押下は明度で示す */
.row-action:active { filter: brightness(0.85); }
/* 引き切った状態。離すと確認を挟まず非表示になるので、色に加えて縁でも示す */
.row-action.full { box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.4); }
.item-row:active             { background: var(--primary-weak) !important; }
.item-row:focus              { outline: 2px solid var(--primary); outline-offset: -2px; background: var(--primary-weak) !important; }
.item-row:focus:not(:focus-visible) { outline: none; }
.item-row.read-only          { cursor: default; }
.item-row.read-only:active   { background: inherit !important; }
.item-row.typing             { background: #fefce8 !important; }
.item-row.typing .td-name    { border-left: 2px solid #f59e0b; }
/* 複数人が変更した品目（履歴の調査用）。入力の可否には関係しないので色だけ変える */
.item-row.highlight          { background: #fff7ed; }
.item-row.highlight .td-name { border-left: 2px solid #fb923c; }
.item-row.conflict           { background: #fef2f2 !important; cursor: default; }
.item-row.conflict .td-name  { border-left: 2px solid #ef4444; }

.typing-indicator {
  font-size: 10px;
  color: #92400e;
  margin-top: 2px;
  font-style: italic;
}

.conflict-indicator {
  font-size: 10px;
  color: #dc2626;
  margin-top: 2px;
  font-style: italic;
}

/* ── 品目セル ── */
.td-name {
  padding: 9px 14px;
  font-size: 13px;
  line-height: 1.4;
  word-break: keep-all;
  overflow-wrap: break-word;
}

.name-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.hints-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}

.prev-hint {
  font-size: 11px;
  color: var(--text-muted);
}

.lot-hint {
  color: #7c3aed;  /* 紫: 入数は前月と区別 */
}

/* 呼び出し元が渡す補足（入出庫の理論在庫など）。入数・前月より先に出す */
.note-hint {
  color: #0f766e;
  font-weight: 700;
}

.badge {
  font-size: 10px;
  background: var(--primary-soft);
  color: var(--primary);
  border-radius: 4px;
  padding: 1px 5px;
  vertical-align: middle;
}
.badge-hidden { background: #fef2f2; color: #dc2626; }
.tab-in-fwd  { animation: tab-in-fwd  0.18s ease-out; }
.tab-in-back { animation: tab-in-back 0.18s ease-out; }
@keyframes tab-in-fwd  { from { transform: translateX(24px);  opacity: 0.4; } to { transform: none; opacity: 1; } }
@keyframes tab-in-back { from { transform: translateX(-24px); opacity: 0.4; } to { transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .tab-in-fwd, .tab-in-back { animation: none; } }
.hidden-tab-empty { padding: 18px 12px; text-align: center; font-size: 12px; color: #7d969c; }

/* ── 商品コードセル ── */
.th-avatar { width: 44px; padding: 0; }
.td-avatar { width: 44px; padding: 6px 0 6px 8px; vertical-align: middle; }
.row-avatar {
  width: 36px; height: 36px; border-radius: 50%; overflow: hidden; display: flex;
  align-items: center; justify-content: center; border: 1px solid #d6e6ea; background: #edf5f7; padding: 0;
}
button.row-avatar { cursor: zoom-in; }
.row-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
.row-noimg { font-size: 7.5px; line-height: 1.05; font-weight: 700; color: #7d969c; text-align: center; }
.td-code {
  padding: 11px 8px 11px 14px;
  font-size: 11px;
  font-family: monospace;
  color: var(--text-muted);
  white-space: nowrap;
  vertical-align: middle;
}


/* ── 数量セル ── */
.td-qty {
  padding: 7px 10px;
  text-align: center;
  white-space: nowrap;
}

.qty-display {
  display: inline-flex;
  align-items: baseline;
  gap: 2px;
  min-width: 54px;
  border: 1.5px solid var(--border);
  border-radius: 8px;
  padding: 6px 8px;
  font-size: 16px;
  font-weight: 700;
  color: var(--text-muted);
  background: #f6fafb;
  justify-content: center;
}

/* 入力済みの欄は、行の淡い緑より一段濃くして、欄そのものが色で分かるように（User 2026-10-17） */
.qty-display.filled {
  color: #047857;
  border-color: #22c55e;
  background: #dcfce7;
}

.qty-unit {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-muted);
  margin-left: 1px;
}

/* ── preview: 数量欄に振り分け先グループを表示 ── */
.inv-preview .th-qty { width: 168px; text-align: left; padding-left: 10px; }
.inv-preview .td-qty { text-align: left; padding: 7px 8px; }
.preview-groups { display: flex; flex-wrap: wrap; gap: 4px; }
.preview-group-chip {
  font-size: 10px; font-weight: 700; color: var(--primary);
  background: var(--primary-weak); border: 1px solid var(--primary-border);
  border-radius: 6px; padding: 2px 7px; white-space: nowrap;
}
.preview-group-none { font-size: 11px; color: var(--text-muted); }
/* 数量欄を親へ明け渡したときの振り分け先（品目名の下のヒント欄に出る） */
.group-hint { color: var(--primary, #0e7490); background: var(--primary-weak, #ecfeff); }

/* ── 金額セル ── */
.td-amount {
  padding: 7px 12px 7px 4px;
  text-align: right;
  white-space: nowrap;
}

.amount-value {
  font-size: 12px;
  font-weight: 700;
  color: var(--text);
}

.amount-na {
  font-size: 12px;
  color: var(--text-muted);
}

.empty-row { background: white !important; }

.empty-cell {
  padding: 28px 20px;
  text-align: center;
  font-size: 14px;
  color: var(--text-muted);
}

/* ── 合計行 ── */
.total-row {
  background: #f0fdf4;
  border-top: 2px solid #86efac;
}

.td-total-label {
  padding: 10px 14px;
  font-size: 13px;
  font-weight: 700;
  color: var(--text-muted);
}

.td-total-value {
  padding: 10px 12px;
  font-size: 14px;
  font-weight: 700;
  color: var(--success);
  text-align: right;
}

.recount-flag-badge {
  font-size: 12px;
  flex-shrink: 0;
}

/* 発注セッション: 発注数を在庫の欄の左に、数字として置く。
   上から下へ「いくつ発注したか」を1列として読めるようにする。 */
.td-qty-order { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
.th-qty-order { width: 130px; }
.order-qty {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.2;
  min-width: 34px;
  flex-shrink: 0;
}
.order-qty-n {
  font-size: 17px;
  font-weight: 800;
  color: #047857;
  font-variant-numeric: tabular-nums;
}
.order-qty-by {
  font-size: 9.5px;
  font-weight: 700;
  color: #059669;
  opacity: 0.8;
  max-width: 54px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 発注と在庫を1つの枠に。発注が主（大きく・緑）、在庫は参考（小さく・灰） */
.oq-box {
  display: inline-flex; align-items: stretch;
  border: 1.5px solid var(--border); border-radius: 8px; background: #fff;
  padding: 3px 0; min-width: 112px;
}
.oq-box.filled { border-color: #22c55e; }
/* 入れた欄だけ色を付ける（発注＝緑・在庫＝水色・発注なし＝灰）。行の淡い緑と見分けられる濃さに（User 2026-10-17） */
.oq-cell.on, .oq-cell.zero { border-radius: 6px; margin: 0 3px; }
.oq-order.on { background: #dcfce7; }
.oq-order.zero { background: #e2e8f0; }
.oq-order.zero .oq-val { color: #475569; }
.oq-stock.on { background: #e0f2fe; }
.oq-stock.on .oq-val { color: #0369a1; }
.oq-cell { flex: 1; display: flex; flex-direction: column; align-items: center; padding: 0 8px; min-width: 48px; }
.oq-label { font-size: 9.5px; font-weight: 700; color: var(--text-muted); line-height: 1.2; }
.oq-val { font-size: 16px; font-weight: 800; color: var(--text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.oq-box.filled .oq-order .oq-val { color: #047857; }
.oq-stock .oq-val { font-size: 14px; font-weight: 700; }
.oq-sep { width: 1px; background: var(--border); margin: 2px 0; }

/* ── 手動品目 編集・削除ボタン ── */
.manual-actions {
  margin-left: auto;
  display: flex;
  gap: 2px;
  flex-shrink: 0;
}

.manual-btn-edit,
.manual-btn-delete {
  padding: 2px 7px;
  border: 1px solid;
  cursor: pointer;
  font-size: 11px;
  font-weight: 600;
  border-radius: 4px;
  line-height: 1.6;
  white-space: nowrap;
}

.manual-btn-edit {
  background: var(--primary-weak);
  color: var(--primary);
  border-color: var(--primary-border);
}

.manual-btn-delete {
  background: #fef2f2;
  color: #dc2626;
  border-color: #fecaca;
}

.manual-btn-edit:active   { background: var(--primary-soft); }
.manual-btn-delete:active { background: #fee2e2; }

/* ── 削除インライン確認 ── */
.delete-confirm {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
  padding: 6px 8px;
  background: #fff7ed;
  border: 1px solid #fed7aa;
  border-radius: 6px;
  font-size: 12px;
}

.delete-confirm-msg { flex: 1; color: #92400e; font-weight: 500; min-width: 0; }

.delete-confirm-yes {
  padding: 4px 10px;
  background: #dc2626;
  color: white;
  border: none;
  border-radius: 5px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  flex-shrink: 0;
}

.delete-confirm-no {
  padding: 4px 10px;
  background: #edf5f7;
  color: #3d5a62;
  border: none;
  border-radius: 5px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}
</style>
