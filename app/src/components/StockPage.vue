<script setup>
/**
 * 品目・在庫（ホームの主役の1枚）。
 *
 * 一般的な在庫アプリは「品目の一覧」が主役で、そこに「＋」がある。pantopsでは品目は
 * データ管理の奥（設定済み品目一覧・確認専用）と、棚卸の画面の中にしか無く、1品目を
 * 足すにも棚卸を始める必要があった（User相談 2026-09-29・参考画面で合意）。
 *
 * - 一覧は棚卸・発注と同じ InventoryTable。数字は在庫＝理論在庫（直近の棚卸＋入庫−出庫・PROD-001 2026-11-25。v0.187.0 の「棚卸の数だけ」を置き換え）
 *   （仕入れの在庫タブと同じ計算＝composables/useStockView）。何を元にした数かを添える
 * - ここでは在庫数を書き換えない。数を変えるのは棚卸（実測）か入出庫の記録だけ
 *   （一覧で書き換えられると、見込みの根拠も発注の推奨も崩れる）
 * - 入庫の日付（期限・買った日）から、期限が近い・切れた品目を一覧に出す（User決定 2026-10-27）
 * - 右下の「＋」で1品目ずつ追加。行をタップすると品目シート（品目の情報・品目のカレンダー・入れる/減らすはテンキーへ）
 * - そのまま入出庫（User決定 2026-12-03）: 行の在庫の両側の＋−、数を押すとテンキー（StockQtySheet）。
 *   押しただけでは保存しない（下書き・端末に残す）。下の帯の「記録」で入庫・出庫として残す（services/stockAdjust.js）。
 *   入出庫の権限が無い人・棚卸の最中・要確認/非表示の絞り込みでは出さない
 */
import { registerRestorer } from '../composables/nav.js'
import { useEscapeKey, useLayerWhile } from '../composables/useEscapeKey.js'
import ModeTabs from './ModeTabs.vue'
import { notify, askText } from '../composables/askConfirm.js'
import LineIcon from './LineIcon.vue'
import { ref, computed, watch, onUnmounted } from 'vue'
import { can, denyMessage } from '../composables/useAuth.js'
import HelpTip from './HelpTip.vue'
import { useConfig, itemIdOf } from '../composables/useConfig.js'
import { useStockView } from '../composables/useStockView.js'
import { completionBusy } from '../composables/useSession.js'
import InventoryTable from './InventoryTable.vue'
import ItemStockSheet from './ItemStockSheet.vue'
import { useMovements, deliveryLinesFromOrder, unreflectedOrders } from '../composables/useMovements.js'
import { useOrders } from '../composables/useOrders.js'
import { saveMovementToD1 } from '../composables/useStore.js'
import { deviceName, actorId } from '../composables/useDeviceId.js'
import ItemFormModal from './ItemFormModal.vue'
import DuplicateItemsSheet from './DuplicateItemsSheet.vue'
import { findDuplicatePairs } from '../services/duplicateItems.js'
import { useHistory } from '../composables/useHistory.js'
import { itemCheckRows, ITEM_CHECKS } from '../utils/itemCheck.js'
import { stockDatesOf, expiryOf, expiryLabel, lastDateKind } from '../services/stockDates.js'
import StockQtySheet from './StockQtySheet.vue'
import { bump, setQty, draftRecords, draftLabel } from '../services/stockAdjust.js'
import { packOf, breakdown } from '../services/packUnits.js'
import { reorderChoices } from '../services/reorderBulk.js'
import ReorderSheet from './ReorderSheet.vue'
import ReorderBulkSheet from './ReorderBulkSheet.vue'
import { shopCode } from '../composables/useStore.js'
import { localDateKey } from '../utils/localDate.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

// embedded: ホーム（SessionListPage）の中に置くとき。見出しと戻るを出さず、上の段は #top スロットで差し込む
const props = defineProps({
  embedded: { type: Boolean, default: false },
  stocktakeOpen: { type: Boolean, default: false },   // 棚卸の最中（中断中を含む）。品目シートの入出庫を止める
})
const emit = defineEmits(['back', 'openMaster', 'startSession'])

const { config, unhideItem, undoMerge, setItemPack, setReorderPoint, patchItem, updateConfigItem } = useConfig()
const { getSnapshots } = useHistory()
const {
  allItems, needsReorder, reorderCount, reorderSetCount, stockOf, remainForDatesOf, unitOf, basisLabel, baseShort, _snaps, _moves, dailyUseOf,
} = useStockView()
const { saveMovement, getAllMovements, voidMovement, restoreMovement, markMovementSynced } = useMovements()
// 品目シートの明細は、取り消した記録も「取り消し済み」として見せる
const allMoves = computed(() => getAllMovements())
async function _send(rec) {
  if (!rec) return
  if (await saveMovementToD1(rec)) markMovementSynced(rec.id)
}
// 取り消し・元に戻す（記録は消さずに印を付け外す。サーバーは保存と同じ経路で受け取る）
function onVoid(id) { if (!locked.value && !props.stocktakeOpen) _send(voidMovement(id)) }
function onRestore(id) { if (!locked.value && !props.stocktakeOpen) _send(restoreMovement(id)) }

// ── そのまま入出庫（User決定 2026-12-03）──────────────────────────────
// ── 3つのモード（品目・在庫・User決定 2026-12-03・モック https://claude.ai/artifact/ERVVWA7oyY5iDQEtbYrzrT）──
// 在庫: 今の数（行を押すと品目の情報）／入出庫: ＋−・テンキー・下の帯で記録／発注点: 発注点のテンキー・まとめて。
// 表（分類の開け閉め・検索・絞り込み）はどのモードでも同じ。行の右に出すのはモードごとに1つ（横にはみ出さない）
const canMoveMode = computed(() => !locked.value && !props.stocktakeOpen && can('move'))
const canReorderMode = computed(() => !locked.value && can('orderSettings'))
const modes = computed(() => [
  { k: 'stock', label: '在庫' },
  ...(canMoveMode.value ? [{ k: 'move', label: '入出庫' }] : []),
  ...(canReorderMode.value ? [{ k: 'reorder', label: '発注点' }] : []),
])
// モードの色（入出庫は緑・発注点は橙。タブの線と文字）
const MODE_COLOR = { stock: '', move: '#15803d', reorder: '#b45309' }
const _mode = ref('stock')   // 開くといつも「在庫」（記録していない入出庫があれば「入出庫」）
const mode = computed({ get: () => (modes.value.some(m => m.k === _mode.value) ? _mode.value : 'stock'), set: v => { _mode.value = v } })
const canAdjust = computed(() => mode.value === 'move' && canMoveMode.value && activeFilter.value !== 'check')
// 入出庫の＋−の単位（個で・ケースで）。前に使った方を覚える（端末ごと）
const MOVE_UNIT_KEY = '_move_unit_v1'
const moveUnit = ref((() => { try { return localStorage.getItem(MOVE_UNIT_KEY) === 'case' ? 'case' : 'unit' } catch (_) { return 'unit' } })())
function setMoveUnit(u) { moveUnit.value = u; try { localStorage.setItem(MOVE_UNIT_KEY, u) } catch (_) {} }
const hasCaseItems = computed(() => allItems.value.some(i => packOf(i, config).caseSize > 1))
// ＋−1回で動く数（在庫の単位）。ケースで: ケースのある品目は1ケース、無い品目は1
function stepOfItem(item) { const c = packOf(item, config).caseSize; return moveUnit.value === 'case' && c > 1 ? c : 1 }
function _loadDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(STORAGE_KEYS.stockAdjust) || 'null')
    if (d && typeof d.lines === 'object' && d.shop === (shopCode.value || '')) return d
  } catch (_) { /* 読めなければ空から */ }
  return null
}
const _d0 = _loadDraft()
const draft = ref(_d0?.lines ?? {})
const draftDate = ref(_d0?.date || localDateKey())
const draftNote = ref(_d0?.note || '')
const draftOrder = ref(_d0?.order ?? null)   // 発注から入れた: { id, label }（入庫の記録に発注 ID を付け、反映済みにする）
// 別のアプリへ行って戻っても消えないように、記録するまで端末に残す
watch([draft, draftDate, draftNote, draftOrder], () => {
  try {
    if (Object.keys(draft.value).length) localStorage.setItem(STORAGE_KEYS.stockAdjust, JSON.stringify({ shop: shopCode.value || '', date: draftDate.value, note: draftNote.value, order: draftOrder.value, lines: draft.value }))
    else localStorage.removeItem(STORAGE_KEYS.stockAdjust)
  } catch (_) { /* 残せなくても今は動く */ }
}, { deep: true })
const hasDraft = computed(() => Object.keys(draft.value).length > 0)
if (Object.keys(draft.value).length) _mode.value = 'move'
// ＋で入れた品目には、前にその品目で仕入れ日を使っていれば今日（記録の日付）を付ける。期限はテンキーで
function _autoLot(item) {
  if (draft.value[item]?.lotDate) return null
  return lastDateKind(item, _moves.value) === 'buy' ? { lotDate: draftDate.value, lotKind: 'buy' } : null
}
function onStep(item, dir) {
  if (!canAdjust.value) return
  draft.value = bump(draft.value, item, dir * stepOfItem(item), dir > 0 ? _autoLot(item) : null)
}
const qtyOpen = ref(null)   // テンキーを開いている品目
const qtyDir = ref('')      // 品目の情報の「入れる・減らす」から開いたときの向き
// 品目の情報の「入れる・減らす」: 情報を閉じて、その向きでテンキーを開く
function onAdjustFromSheet(dir) { const it = detailTarget.value; if (!it || !canMoveMode.value) return; detailTarget.value = null; mode.value = 'move'; qtyDir.value = dir; qtyOpen.value = it }
// ケース入数をその場で一度だけ決めた（D-050）
function onSetPack(p) { if (qtyOpen.value && can('item.edit')) setItemPack(qtyOpen.value, p) }
function onQtyConfirm(p) { const item = qtyOpen.value; qtyOpen.value = null; qtyDir.value = ''; if (item) draft.value = setQty(draft.value, item, p.qty, p) }
function draftAfter(item) {
  const d = draft.value[item]?.qty ?? 0, st = stockOf(item)
  return st == null ? null : Math.round((st + d) * 1000) / 1000
}
const fmtDelta = q => `${q > 0 ? '+' : '−'}${Math.abs(q)}`
// ケースで入れているときは、ケースで割り切れる分を「+2ケース」と出す
function deltaLabel(item, q) {
  const c = packOf(item, config).caseSize, a = Math.abs(q)
  if (moveUnit.value === 'case' && c > 1 && a % c === 0) return `${q > 0 ? '+' : '−'}${a / c}${packOf(item, config).caseName}（${a}${unitOf(item)}）`
  return `${fmtDelta(q)}${unitOf(item)}`
}
function clearDraft() { draft.value = {}; draftNote.value = ''; draftOrder.value = null }
// 発注から入庫（以前は入出庫の画面の「入庫へ」・D-050）: 直近30日でまだ入庫していない発注を、下書きに入れる
const { getOrders } = useOrders()
const _mdOf = d => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '')
const pendingOrder = computed(() => (canMoveMode.value && !hasDraft.value ? unreflectedOrders(getOrders(), _moves.value, 30)[0] ?? null : null))
function importOrder(o) {
  const lines = deliveryLinesFromOrder(o)
  if (!lines.length) return
  mode.value = 'move'
  let d = draft.value
  for (const l of lines) d = bump(d, l.item, l.qty, _autoLot(l.item))
  draft.value = d
  const label = `${_mdOf(o.date)} ${o.supplier || ''}`.trim()
  draftOrder.value = { id: o.id, label }
  if (!draftNote.value) draftNote.value = `${_mdOf(o.date)}発注分の納品`
}
// 記録したあと: 変えた品目を少しの間だけ色で示す・数秒「元に戻す」
const flash = ref({})
const recMsg = ref(null)   // { text, ids }
let _flashT = null, _recT = null
function recordDraft() {
  if (!hasDraft.value || !canMoveMode.value) return
  const label = draftLabel(draft.value)
  const marks = Object.fromEntries(Object.entries(draft.value).map(([k, v]) => [k, v.qty > 0 ? 'in' : 'out']))
  const ids = []
  for (const r of draftRecords(draft.value, { unitOf, order: config.order })) {
    const rec = saveMovement({ type: r.type, date: draftDate.value, note: draftNote.value, orderId: r.type === 'in' ? draftOrder.value?.id ?? null : null, by: deviceName.value || '', byId: actorId(), lines: r.lines })
    if (rec) { ids.push(rec.id); _send(rec) }
  }
  draft.value = {}; draftNote.value = ''; draftOrder.value = null; draftDate.value = localDateKey()
  flash.value = marks
  clearTimeout(_flashT); _flashT = setTimeout(() => { flash.value = {} }, 3000)
  recMsg.value = { text: `${label}を記録しました`, ids }
  clearTimeout(_recT); _recT = setTimeout(() => { recMsg.value = null }, 6000)
}
function undoRecord() {
  for (const id of recMsg.value?.ids ?? []) _send(voidMovement(id))
  recMsg.value = null; flash.value = {}
  clearTimeout(_recT)
}
onUnmounted(() => { clearTimeout(_flashT); clearTimeout(_recT) })

const search = ref('')

// ── 絞り込み（User決定 2026-10-03：管理の「整える・確認」を在庫タブへ）──────────
// すべて / 要補充（発注点を手で入れた品目だけ。1つも無ければチップごと出さない）/
// 要確認（空欄・しばらく数えていない）/ 非表示（戻せる・取込で除外した行も）
// 「すべて」のチップは置かない。何も選んでいない状態が「すべて」で、選んだチップをもう一度押すと外れる（User決定 2026-10-04）
const filter = ref('')   // '' | 'low' | 'exp' | 'check'
// 期限: 残っている束のいちばん近い期限が3日以内・切れた品目（期限を入れた入庫が無ければチップごと出さない）
const expiryMap = computed(() => {
  const out = new Map()
  for (const item of allItems.value) {
    const e = expiryOf(stockDatesOf(item, _moves.value, remainForDatesOf(item)))
    if (e && e.level !== 'ok') out.set(item, e)
  }
  return out
})
function expiryText(item) { return expiryLabel(expiryMap.value.get(item)) }
const checkMap = computed(() => new Map(itemCheckRows(config, { snapshots: _snaps.value }).map(r => [r.item, r])))
const chips = computed(() => {
  const out = []
  if (mode.value === 'reorder') {
    const unset = allItems.value.filter(i => config.reorderPoints?.[i] == null).length
    out.push({ key: 'unset', label: '未設定だけ', n: unset, warn: false })
  }
  if (reorderSetCount.value) out.push({ key: 'low', label: '要補充', n: reorderCount.value, warn: reorderCount.value > 0 })
  if (expiryMap.value.size) out.push({ key: 'exp', label: '期限', n: expiryMap.value.size, warn: true })
  out.push({ key: 'check', label: '情報不足', n: checkMap.value.size, warn: checkMap.value.size > 0 })
  // 同じ品目らしい組があるときだけ（ITEM-001 I-5）。押すと候補の一覧（絞り込みではない）
  if (dupCount.value) out.push({ key: 'dup', label: '重複かも', n: dupCount.value, warn: false })
  return out
})
const dupCount = computed(() => findDuplicatePairs({
  order: config.order, units: config.units, codes: config.codes, hidden: config.hiddenItems,
  notDuplicates: config.notDuplicates, idOf: itemIdOf,
}).length)
// 重複の候補・統合（ITEM-001 I-5）。'' | 'list' | 品目名（その品目とまとめる相手を選ぶ）
const dupOpen = ref('')
// 絞り込みのプルダウン（チップから替えた・User 2026-12-04）。「重複かも」は絞り込みではなく候補の一覧を開く
const filterSel = computed({
  get: () => activeFilter.value,
  set: v => { if (v === 'dup') { dupOpen.value = 'list'; return } filter.value = v || '' },
})
function onChip(c) {
  if (c.key === 'dup') { dupOpen.value = 'list'; return }
  filter.value = activeFilter.value === c.key ? '' : c.key
}
const mergeMsg = ref(null)   // { text, undo }
let _mergeT = null
function onMerged({ keep, drop, undo }) {
  dupOpen.value = ''
  detailTarget.value = null
  mergeMsg.value = { text: `「${drop}」を「${keep}」にまとめました`, undo }
  clearTimeout(_mergeT); _mergeT = setTimeout(() => { mergeMsg.value = null }, 8000)
}
function undoMergeNow() {
  if (mergeMsg.value?.unhide) unhideItem(mergeMsg.value.unhide)
  if (mergeMsg.value?.undo) undoMerge(mergeMsg.value.undo)
  mergeMsg.value = null
  clearTimeout(_mergeT)
}
function onMergeFrom(item) { form.value = null; dupOpen.value = item }
// 品目の詳細の前後（一覧に今見えている並び・InventoryTable が持つ）。User 2026-12-02
const tableRef = ref(null)
const _visible = () => { void config.order.length; void search.value; void filter.value; return tableRef.value?.getVisibleItems?.() ?? [] }
function neighbor(item, d) {
  const list = _visible(), i = list.indexOf(item)
  return i < 0 ? null : (list[i + d] ?? null)
}
function positionOf(item) {
  const list = _visible(), i = list.indexOf(item)
  return i < 0 ? '' : `${i + 1} / ${list.length}`
}
// チップが消えた（発注点を全部外した等）ら絞り込みを外す
const activeFilter = computed(() => (chips.value.some(c => c.key === filter.value) ? filter.value : ''))
const itemFilter = computed(() => {
  if (activeFilter.value === 'unset') return item => config.reorderPoints?.[item] == null
  if (activeFilter.value === 'low') return item => needsReorder(item)
  if (activeFilter.value === 'exp') return item => expiryMap.value.has(item)
  if (activeFilter.value === 'check') return item => checkMap.value.has(item)
  return null
})
// ── 発注点のモード ──
const reorderOpen = ref(null)   // テンキーを開いている品目
const reorderFromSheet = ref(false)   // 品目の情報の「直す」から（次へは進まない）
const bulkOpen = ref(false)
const reorderMsg = ref('')
let _rpT = null
function _say(t) { reorderMsg.value = t; clearTimeout(_rpT); _rpT = setTimeout(() => { reorderMsg.value = '' }, 3000) }
const rpOf = item => { const v = Number(config.reorderPoints?.[item]); return config.reorderPoints?.[item] != null && Number.isFinite(v) ? v : null }
function onReorderSet(v, { next } = {}) {
  const item = reorderOpen.value
  if (!item || !canReorderMode.value) return
  setReorderPoint(item, v)
  const nx = next ? neighbor(item, 1) : null
  reorderOpen.value = nx || null
  if (!reorderOpen.value) reorderFromSheet.value = false
}
// まとめて: 今の検索・絞り込みで見えている品目（閉じた分類も含む）を、分類ごとに
const bulkGroups = computed(() => {
  const q = search.value.trim().toLowerCase(), f = itemFilter.value
  const items = allItems.value.filter(i => (!q || i.toLowerCase().includes(q)) && (!f || f(i)))
  const byCat = new Map()
  for (const i of items) { const c = config.categories?.[i] || '分類なし'; if (!byCat.has(c)) byCat.set(c, []); byCat.get(c).push(i) }
  return [...[...byCat].map(([c, list]) => ({ key: `c:${c}`, label: c, items: list })), ...(byCat.size > 1 ? [{ key: '*', label: '見えている品目すべて', items }] : [])]
})
function onBulkApply(list) {
  if (!canReorderMode.value) return
  for (const r of list) setReorderPoint(r.item, r.value)
  bulkOpen.value = false
  _say(`${list.length}品目の発注点を入れました`)
}
onUnmounted(() => clearTimeout(_rpT))
const CHECK_CHIP = Object.fromEntries(ITEM_CHECKS.map(c => [c.key, c.chip]))
function checkLabel(item) {
  const r = checkMap.value.get(item)
  return r ? r.missing.map(k => CHECK_CHIP[k]).filter(Boolean).join('・') : ''
}

// サンプルの品目リスト（まだ自分のリストを持っていない）も「0件」として扱う。
// サンプルを在庫として並べると、自分の店の品目と区別がつかない
const isEmpty = computed(() => (config.order || []).length === 0 || !config.isCustom)
defineExpose({ reorderCount, importOrder, openAdd: () => openAdd(), showCheck: () => { filter.value = 'check' }, hasDraft: () => hasDraft.value, draftSize: () => Object.keys(draft.value).length, clearDraft,
  // 上に何か開いている（品目の情報・テンキーなど）
  hasOverlay: () => !!(detailTarget.value || qtyOpen.value || form.value || reorderOpen.value || bulkOpen.value || dupOpen.value) })

// ── シート ───────────────────────────────
const detailTarget = ref(null)   // 品目シート
const form = ref(null)           // null | { mode: 'add' } | { mode: 'edit', item }
// 完了の結果がサーバーで確定するまでは、品目・在庫の設定を変えない（User指示 2026-09-30）。
// 完了要求と端末の品目がずれた状態で確定させない＝完了は「確定するまで何も動かさない」
const locked = computed(() => completionBusy.value)
function openAdd()  { if (!locked.value) form.value = { mode: 'add' } }
function openEdit() {
  if (locked.value) return
  if (!can('item.edit')) { notify(denyMessage('item.edit')); return }
  form.value = { mode: 'edit', item: detailTarget.value }
}
function closeForm() { form.value = null }
// 登録の由来。手で足したものはいつ足したか（棚卸・発注の最中なら添える）、ほかは取り込み
function originOf(name) {
  const a = config.itemAdded?.[name]
  if (a?.at) {
    const d = new Date(a.at)
    return `手入力 ${d.getMonth() + 1}/${d.getDate()}${a.session ? '（棚卸・発注中）' : ''}`
  }
  return (config.manualItems ?? []).includes(name) ? '手入力' : '取り込み'
}
// 品目の情報の1項目をその場で直す（「編集する」ボタンはやめた・User 2026-12-05）。空にすれば消える（名前を除く）
const FIELD = {
  name: { title: '名前', max: 60 },
  unit: { title: '単位', max: 10, hint: '例：個・本・袋', key: 'unit', cur: n => config.units?.[n] },
  lot: { title: 'ケース入数', max: 20, hint: '例：12', key: 'lotSize', cur: n => config.lotSizes?.[n] },
  category: { title: '分類', max: 30, hint: '例：野菜', key: 'category', cur: n => config.categories?.[n] },
  price: { title: '単価（円）', max: 10, hint: '例：120', key: 'price', cur: n => config.prices?.[n], num: true },
  code: { title: '商品コード', max: 40, hint: '', key: 'code', cur: n => config.codes?.[n] },
}
async function onField(k) {
  const name = detailTarget.value
  const f = FIELD[k]
  if (!name || !f || locked.value) return
  if (!can('item.edit')) { notify(denyMessage('item.edit')); return }
  if (k === 'name') {
    const v = await askText({ title: '名前を直す', body: '名前を変えても、前の棚卸・入出庫・期限はこの品目の記録として続きます。', initial: name, maxLength: f.max,
      validate: x => (x !== name && config.order.includes(x) ? '同じ名前の品目があります' : '') })
    if (v == null || v === name) return
    const to = updateConfigItem(name, v, config.prices?.[name] ?? null, config.categories?.[name] ?? '', undefined)
    if (to) { detailTarget.value = to; _flash(`名前を「${to}」にしました`) }
    return
  }
  const v = await askText({ title: f.title, initial: String(f.cur(name) ?? ''), placeholder: f.hint, maxLength: f.max, allowEmpty: true,
    validate: x => (f.num && !(Number(x) >= 0) ? '数字で入れてください' : '') })
  if (v == null) return
  patchItem(name, { [f.key]: v })
}
function _flash(msg) {
  deletedMsg.value = msg
  clearTimeout(_delT); _delT = setTimeout(() => { deletedMsg.value = '' }, 2400)
}
// 品目を削除したら、シートも閉じて一言だけ知らせる
const deletedMsg = ref('')
let _delT = null
function onItemDeleted(name) {
  form.value = null; detailTarget.value = null
  deletedMsg.value = `「${name}」を削除しました`
  clearTimeout(_delT); _delT = setTimeout(() => { deletedMsg.value = '' }, 2600)
}
onUnmounted(() => { clearTimeout(_delT); clearTimeout(_mergeT) })
// 端末の戻る操作は、ページを閉じる前に上のシートから閉じる（既存の段に乗せる）
useLayerWhile(() => detailTarget.value, () => { detailTarget.value = null }, { key: () => `item:${detailTarget.value}` })
onUnmounted(registerRestorer('item', name => { if (name && allItems.value.includes(name)) detailTarget.value = name }))
useLayerWhile(() => form.value, () => closeForm())
useLayerWhile(() => dupOpen.value, () => { dupOpen.value = '' })
useLayerWhile(() => qtyOpen.value, () => { qtyOpen.value = null })
useLayerWhile(() => reorderOpen.value, () => { reorderOpen.value = null })
useLayerWhile(() => bulkOpen.value, () => { bulkOpen.value = false })
</script>

<template>
  <div :class="['sp', `m-${mode}`, { embedded }]">
    <header v-if="!embedded" class="sp-header">
      <button class="sp-back" @click="emit('back')">‹ 戻る</button>
      <span class="sp-title"><LineIcon name="box" /> 品目・在庫</span>
    </header>

    <slot name="top" :empty="isEmpty" />

    <div v-if="locked" class="sp-locked" role="status">
      <LineIcon name="hourglass" /> 棚卸・発注の完了をサーバーで確認しています。確定するまで品目の追加・変更はできません。
    </div>

    <!-- 品目が0件：一覧の代わりに、登録の入口を大きく出す -->
    <div v-if="isEmpty" class="sp-empty">
      <div class="sp-empty-ico"><LineIcon name="box" /></div>
      <div class="sp-empty-title">最初の品目を追加</div>
      <p class="sp-empty-sub">在庫を数える品目を登録します</p>
      <button class="sp-btn pri" type="button" @click="openAdd">＋ 1つずつ追加</button>
      <!-- ファイルは押したその場でファイル選択を開く（管理へ移さない）。棚卸しながら登録も同じ大きさのカードに（2026-10-14） -->
      <button v-if="can('item.admin')" class="sp-btn sec" type="button" @click="emit('openMaster')"><LineIcon name="file" /> ファイルからまとめて取込</button>
      <button v-if="can('stock.start')" class="sp-btn sec" type="button" @click="emit('startSession')"><LineIcon name="users" /> 棚卸をしながら登録する</button>
    </div>

    <div v-else class="sp-body">
      <ModeTabs v-if="modes.length > 1" v-model="mode" :class="['sp-modes', mode]" label="モード" :tabs="modes" :color="MODE_COLOR[mode]" />
      <input v-model="search" type="text" class="sp-search" placeholder="品目名で絞り込み" />
      <!-- 絞り込みとモードごとの道具を1行に（高さ固定）。モードを替えても表の位置が動かない（User 2026-12-04） -->
      <div class="sp-tools">
        <select v-model="filterSel" :class="['sp-filter', { on: !!activeFilter }]" aria-label="絞り込み">
          <option value="">すべての品目（{{ allItems.length }}）</option>
          <option v-for="c in chips" :key="c.key" :value="c.key">{{ c.key === 'dup' ? `${c.label}（${c.n}組）を見る` : `${c.label}（${c.n}）` }}</option>
        </select>
        <div v-if="mode === 'move' && hasCaseItems" class="sp-unit" role="group" aria-label="＋−で動く数">
          <button type="button" :class="{ on: moveUnit === 'unit' }" :aria-pressed="moveUnit === 'unit'" @click="setMoveUnit('unit')">1つずつ</button>
          <button type="button" :class="{ on: moveUnit === 'case' }" :aria-pressed="moveUnit === 'case'" @click="setMoveUnit('case')">ケースずつ</button>
        </div>
        <button v-else-if="mode === 'reorder'" type="button" class="sp-bulk" @click="bulkOpen = true">まとめて</button>
        <!-- 説明は「?」で開く（UI-006）。絞り込み中はその説明 -->
        <HelpTip class="sp-help" label="この数字とは">
          <template v-if="mode === 'reorder'">在庫がこの数を下回ると「要補充」になります。「確定して次へ」で続けて入れられ、「まとめて」で分類ごとに同じ数・使う量の◯日分を入れられます。</template>
          <template v-else-if="mode === 'move'">＋−は押しただけでは保存しません。下の「記録」で入庫・出庫として残ります。「ケースずつ」にすると、ケース入数のある品目は＋−が1ケースずつ動きます（青）。</template>
          <template v-else-if="activeFilter === 'low'">発注点を設定した {{ reorderSetCount }}品目のうち、在庫が発注点以下の品目です。</template>
          <template v-else-if="activeFilter === 'exp'">入庫のときに入れた期限が3日以内・切れた品目です。残りは古い入庫から使ったとみなして出しています。</template>
          <template v-else-if="activeFilter === 'check'">空欄のある品目・しばらく数えていない品目です。行を押して品目シートの「直す」で埋めると、一覧から外れます。</template>
          <template v-else>数字は<b>棚卸の数に入庫・出庫を足し引きした数</b>です。使った分は出庫で減らします。</template>
        </HelpTip>
      </div>

      <!-- 発注から入庫（まだ入庫していない発注・D-050） -->
      <button v-if="pendingOrder" type="button" class="sp-ord" @click="importOrder(pendingOrder)">
        <span>{{ _mdOf(pendingOrder.date) }} の発注{{ pendingOrder.supplier ? `（${pendingOrder.supplier}）` : '' }}を入庫にする</span><b>入れる ›</b>
      </button>
      <p v-if="draftOrder && hasDraft" class="sp-ordon">{{ draftOrder.label }} の発注から入れています（記録すると入庫済みになります）</p>

      <InventoryTable
        ref="tableRef"
        :inventory="{}"
        :filled-count="0"
        :search-term="search"
        :item-filter="itemFilter"
        :can-manage-list="false"
        :hidden-items="config.hiddenItems ?? []"
        hide-amount
        hide-header
        hide-progress
        fill-height
        @tap="item => (mode === 'reorder' ? (reorderOpen = item) : (detailTarget = item))"
      >
        <template #qty="{ row }">
          <!-- 数の箱は3つのモードで同じ大きさ・同じ位置（User 2026-12-05）。
               左右の − ＋ の場所は入出庫でないときも空けておく（モードを替えても箱が動かない） -->
          <div :class="['sp-adj', { on: canAdjust }]">
          <template v-if="mode === 'reorder' && activeFilter !== 'check'">
            <span class="sp-pm ph" aria-hidden="true"></span>
            <!-- 発注点のモード: 上に今の数、下に発注点（未設定は点線）。押すとテンキー -->
            <button type="button" :class="['sp-cell', 'rp', { none: rpOf(row.item) == null, low: needsReorder(row.item) }]" :aria-label="`${row.item}の発注点`" @click.stop="reorderOpen = row.item">
              <span class="sp-cell-basis">{{ stockOf(row.item) != null ? `今 ${stockOf(row.item)}` : '発注点' }}</span>
              <span class="sp-cell-val">{{ rpOf(row.item) ?? '—' }}</span>
            </button>
            <span class="sp-pm ph" aria-hidden="true"></span>
          </template>
          <template v-else-if="activeFilter === 'check'">
            <span class="sp-pm ph" aria-hidden="true"></span>
            <div class="sp-cell chk"><span class="sp-cell-why">{{ checkLabel(row.item) }}</span></div>
            <span class="sp-pm ph" aria-hidden="true"></span>
          </template>
          <template v-else>
            <span v-if="!canAdjust" class="sp-pm ph" aria-hidden="true"></span>
            <button v-if="canAdjust" type="button" :class="['sp-pm', 'm', { case: stepOfItem(row.item) > 1 }]" :aria-label="`${row.item}を${stepOfItem(row.item)}減らす`" @click.stop="onStep(row.item, -1)">−</button>
            <component
              :is="canAdjust ? 'button' : 'div'" :type="canAdjust ? 'button' : undefined"
              :aria-label="canAdjust ? `${row.item}の数を入れる` : undefined"
              :class="['sp-cell', { low: needsReorder(row.item), none: stockOf(row.item) == null && !draft[row.item], [`exp-${expiryMap.get(row.item)?.level}`]: expiryMap.has(row.item),
                         'd-in': draft[row.item]?.qty > 0, 'd-out': draft[row.item]?.qty < 0, 'f-in': flash[row.item] === 'in', 'f-out': flash[row.item] === 'out' }]"
              @click.stop="canAdjust ? (qtyOpen = row.item) : (detailTarget = row.item)"
            >
              <span v-if="draft[row.item]" class="sp-cell-basis d">{{ deltaLabel(row.item, draft[row.item].qty) }}<template v-if="draft[row.item].lotKind === 'exp'"> ・ 期限 {{ draft[row.item].lotDate.slice(5).replace('-', '/') }}</template></span>
              <span v-else class="sp-cell-basis">{{ expiryMap.has(row.item) ? expiryText(row.item) : needsReorder(row.item) ? `要補充 ・ 発注点 ${config.reorderPoints?.[row.item]}` : (breakdown(stockOf(row.item), packOf(row.item, config)) || baseShort(row.item) || '棚卸なし') }}</span>
              <span class="sp-cell-val">
                <template v-if="draft[row.item] && draftAfter(row.item) != null">{{ draftAfter(row.item) }}<span class="qty-unit">{{ unitOf(row.item) }}</span></template>
                <template v-else-if="draft[row.item]">{{ fmtDelta(draft[row.item].qty) }}<span class="qty-unit">{{ unitOf(row.item) }}</span></template>
                <template v-else-if="stockOf(row.item) != null">{{ stockOf(row.item) }}<span class="qty-unit">{{ unitOf(row.item) }}</span></template>
                <template v-else>—</template>
              </span>
            </component>
            <button v-if="canAdjust" type="button" :class="['sp-pm', 'p', { case: stepOfItem(row.item) > 1 }]" :aria-label="`${row.item}を${stepOfItem(row.item)}入れる`" @click.stop="onStep(row.item, 1)">＋</button>
            <span v-else class="sp-pm ph" aria-hidden="true"></span>
          </template>
          </div>
        </template>
        <template #filters><span></span></template>
      </InventoryTable>

      <button v-if="!locked && !hasDraft" class="app-fab sp-fab" type="button" aria-label="品目を追加" @click="openAdd"><LineIcon name="plus" size="28" stroke="2.4" /></button>

      <!-- そのまま入出庫の帯: 記録するまで保存しない（User決定 2026-12-03） -->
      <div v-if="hasDraft && canMoveMode" class="sp-bar" role="region" aria-label="入出庫の記録">
        <div class="sp-bar-r">
          <input v-model="draftDate" type="date" class="sp-bar-in date" aria-label="日付" />
          <input v-model="draftNote" type="text" maxlength="60" class="sp-bar-in" placeholder="メモ（任意）例: 火曜の納品分" aria-label="メモ" />
        </div>
        <div class="sp-bar-r">
          <button type="button" class="sp-bar-x" @click="clearDraft">やめる</button>
          <button type="button" class="sp-bar-go" @click="recordDraft">記録（{{ draftLabel(draft) }}）</button>
        </div>
      </div>
      <div v-if="reorderMsg" class="sp-rec" role="status"><span>{{ reorderMsg }}</span></div>
      <div v-if="recMsg" class="sp-rec" role="status"><span>{{ recMsg.text }}</span><button type="button" @click="undoRecord">元に戻す</button></div>
    </div>

    <ReorderSheet
      v-if="reorderOpen"
      :item="reorderOpen" :unit="unitOf(reorderOpen)" :stock="stockOf(reorderOpen)" :current="rpOf(reorderOpen)"
      :choices="reorderChoices(dailyUseOf(reorderOpen), packOf(reorderOpen, config).caseSize)" :daily="dailyUseOf(reorderOpen)"
      :next="reorderFromSheet ? '' : (neighbor(reorderOpen, 1) ?? '')"
      @set="onReorderSet" @close="reorderOpen = null; reorderFromSheet = false"
    />
    <ReorderBulkSheet
      v-if="bulkOpen && bulkGroups.length"
      :groups="bulkGroups" :current="config.reorderPoints ?? {}" :daily-of="dailyUseOf" :unit-of="unitOf"
      @apply="onBulkApply" @close="bulkOpen = false"
    />
    <StockQtySheet
      v-if="qtyOpen"
      :item="qtyOpen" :unit="unitOf(qtyOpen)" :stock="stockOf(qtyOpen)" :current="draft[qtyOpen] ?? null"
      :pack="packOf(qtyOpen, config)" :can-set-pack="can('item.edit')" :date-kind="lastDateKind(qtyOpen, _moves)"
      :initial-dir="qtyDir"
      @confirm="onQtyConfirm" @cancel="qtyOpen = null; qtyDir = ''" @set-pack="onSetPack"
    />

    <ItemStockSheet
      v-if="detailTarget && !form"
      :item="detailTarget"
      :unit="unitOf(detailTarget)"
      :counted="stockOf(detailTarget)"
      :basis="basisLabel(detailTarget)"
      :lot="config.lotSizes?.[detailTarget] ?? null"
      :price="config.prices?.[detailTarget] ?? null"
      :category="config.categories?.[detailTarget] ?? ''"
      :code="config.codes?.[detailTarget] ?? ''"
      :image-ref="config.images?.[detailTarget] ?? ''"
      :movements="allMoves"
      :snapshots="_snaps"
      :editable="!locked"
      :stocktake-open="stocktakeOpen"
      :origin="originOf(detailTarget)"
      :dates="stockDatesOf(detailTarget, _moves, remainForDatesOf(detailTarget))"
      :can-prev="!!neighbor(detailTarget, -1)"
      :can-next="!!neighbor(detailTarget, 1)"
      :position="positionOf(detailTarget)"
      @prev="detailTarget = neighbor(detailTarget, -1) || detailTarget"
      @next="detailTarget = neighbor(detailTarget, 1) || detailTarget"
      :date-kind="lastDateKind(detailTarget, _moves)"
      :can-move="canMoveMode"
      :reorder="rpOf(detailTarget)"
      :can-reorder="canReorderMode"
      @reorder="reorderFromSheet = true; reorderOpen = detailTarget"
      @adjust="onAdjustFromSheet"
      @void="onVoid"
      @restore="onRestore"
      @edit="openEdit"
      @field="onField"
      @close="detailTarget = null"
    />


    <ItemFormModal
      v-if="form"
      :mode="form.mode"
      :item="form.item || ''"
      @saved="closeForm"
      @close="closeForm"
      @deleted="onItemDeleted"
      @merge="onMergeFrom"
    />
    <DuplicateItemsSheet
      v-if="dupOpen"
      :start="dupOpen === 'list' ? '' : dupOpen"
      :stock-of="stockOf" :base-short="baseShort" :unit-of="unitOf" :snaps="_snaps" :moves="_moves"
      @close="dupOpen = ''"
      @merged="onMerged"
    />
    <Teleport to="body">
      <Transition name="toast">
        <div v-if="deletedMsg" class="toast" data-type="success" role="status">{{ deletedMsg }}</div>
      </Transition>
      <Transition name="toast">
        <div v-if="mergeMsg" class="toast sp-merge-toast" data-type="success" role="status">
          <span>{{ mergeMsg.text }}</span><button type="button" @click="undoMergeNow">元に戻す</button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
/* ホームでは枠（.home-panels）の高さいっぱい。上の段・検索・チップは固定で、表だけが枠の中でスクロール */
.sp.embedded { min-height: 0; padding-bottom: 0; height: 100%; flex: 1 1 auto !important; display: flex; flex-direction: column; }
.sp.embedded > .sp-body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; }
/* ホームでは下部ナビの上に出す */
.sp-locked { margin: 0 12px 8px; padding: 9px 12px; border-radius: 10px; background: #fff7ed; border: 1px solid #fed7aa; color: #9a3412; font-size: 12.5px; font-weight: 700; line-height: 1.5; }
.sp.embedded .sp-body > :not(.inventory-section) { flex: none; }
.sp { min-height: 100vh; background: var(--bg, #edf5f7); padding-bottom: 96px; }
.sp-header {
  position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 10px;
  padding: 12px 14px; background: #fff; border-bottom: 1px solid #d6e6ea;
}
.sp-back { border: none; background: none; color: var(--primary, #0e7490); font-size: 14px; font-weight: 700; cursor: pointer; padding: 4px 2px; }
.sp-title { font-size: 16px; font-weight: 800; color: #12303a; }
.sp-body { padding: 12px 0 0; }
.sp-body > .sp-search, .sp-body > .sp-hint { margin-left: 12px; margin-right: 12px; width: calc(100% - 24px); }
/* 表の左右の余白は InventoryTable 側（6px） */
.sp-search { width: 100%; box-sizing: border-box; border: 1.5px solid #d6e6ea; border-radius: 10px; padding: 10px 12px; font-size: 14px; margin-bottom: 6px; background: #fff; }
.sp-search:focus { outline: none; border-color: #7d969c; }
.sp-hint { font-size: 11.5px; color: #7d969c; margin: 0 2px 8px; line-height: 1.6; }
.sp-hint b { color: #4c6a72; }

.sp-help { margin-left: auto; align-self: center; padding-left: 2px; color: #64748b; }
.sp-cell.chk { border-color: #fcd34d; background: #fffbeb; justify-content: center; }
.sp-cell-why { font-size: 10.5px; font-weight: 700; color: #a16207; line-height: 1.25; text-align: center; white-space: normal; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }

/* 数量セル：数字に「何を元にした数か」を添える（素の数字だと実測か見込みか分からない） */
.sp-cell {
  /* 大きさは固定（中身で伸び縮みしない）。一番長い添え書き（要補充・期限）に合わせた幅 */
  flex: none; box-sizing: border-box; width: 88px; height: 42px;
  display: inline-flex; flex-direction: column; align-items: center; justify-content: center;
  border: 1.5px solid var(--border, #d6e6ea); border-radius: 8px; padding: 2px 4px; background: #f6fafb;
}
.sp-cell-basis { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: 9.5px; font-weight: 700; color: #7d969c; line-height: 1.2; white-space: nowrap; }
.sp-cell-val { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: 16px; font-weight: 800; color: #1f3d45; white-space: nowrap; font-variant-numeric: tabular-nums; }
.sp-cell.rp { border-color: #f59e0b; background: #fffbeb; font: inherit; cursor: pointer; }
.sp-cell.rp .sp-cell-val { color: #b45309; font-weight: 900; }
.sp-cell.rp.none { border-style: dashed; border-color: #cbd5e1; background: #fff; }
.sp-cell.rp.none .sp-cell-val { color: #cbd5e1; }
.sp-cell.rp.low { border-color: #fdba74; background: #fff7ed; }
.sp-cell.rp.low .sp-cell-val { color: #c2410c; }
.sp-pm.ph { visibility: hidden; pointer-events: none; }
.sp-cell.low { border-color: #fdba74; background: #fff7ed; }
.sp-cell.low .sp-cell-basis, .sp-cell.low .sp-cell-val { color: #c2410c; }
.sp-cell.none .sp-cell-val { color: #bfd6dc; }
/* 3つのモード（品目・在庫・User決定 2026-12-03） */
.sp-tools { display: flex; align-items: center; gap: 6px; min-height: 40px; margin: 0 12px 6px; }
.sp-filter { flex: 1; min-width: 0; max-width: 220px; min-height: 36px; border: 1.5px solid #d6e6ea; border-radius: 10px; padding: 0 8px; font: inherit; font-size: 13px; font-weight: 800; color: #4c6a72; background: #fff; }
.sp-filter.on { border-color: #0e7490; color: #0e7490; background: #ecfeff; }
.sp-tools .sp-help { margin-left: auto; }
.sp-unit { flex: none; display: flex; gap: 2px; padding: 2px; border-radius: 9px; background: #eef4f6; }
.sp-pm.case { background: #dbeafe; color: #1d4ed8; }
.sp-unit button { border: none; background: none; border-radius: 7px; padding: 6px 9px; font: inherit; font-size: 12px; font-weight: 800; color: #4c6a72; cursor: pointer; white-space: nowrap; }
.sp-unit button.on { background: #fff; color: #1d4ed8; box-shadow: 0 1px 2px rgba(0,0,0,.1); }
.sp-bulk { flex: none; border: 1.5px solid #f59e0b; background: #fff; color: #b45309; border-radius: 999px; padding: 4px 12px; font: inherit; font-size: 12px; font-weight: 900; cursor: pointer; }
/* 入出庫のモードは行の右に ＋ 数 − が並ぶ。狭いスマホ（375px）ではみ出さないよう、数の枠と余白を詰める */
.sp :deep(.td-qty) { padding-left: 4px; padding-right: 6px; }
/* そのまま入出庫（User決定 2026-12-03） */
.sp-adj { display: flex; align-items: center; justify-content: flex-end; gap: 3px; }
.sp-adj > button.sp-cell { font: inherit; cursor: pointer; }
.sp-pm { flex: none; width: 28px; height: 30px; border-radius: 9px; border: none; background: #eef4f6; color: #7d969c; font: inherit; font-size: 17px; font-weight: 900; line-height: 1; cursor: pointer; padding: 0; -webkit-tap-highlight-color: transparent; }
.sp-pm:active { transform: scale(.94); }
.sp-pm.p:active, .sp-adj:has(.d-in) .sp-pm.p { background: #dcfce7; color: #15803d; }
.sp-pm.m:active, .sp-adj:has(.d-out) .sp-pm.m { background: #fee2e2; color: #b91c1c; }
.sp-cell.d-in { border-color: #16a34a; background: #f0fdf4; }
.sp-cell.d-in .sp-cell-basis, .sp-cell.d-in .sp-cell-val { color: #15803d; }
.sp-cell.d-out { border-color: #dc2626; background: #fef2f2; }
.sp-cell.d-out .sp-cell-basis, .sp-cell.d-out .sp-cell-val { color: #b91c1c; }
.sp-cell-basis.d { font-weight: 900; }
.sp-cell.f-in { background: #dcfce7; transition: background .6s; }
.sp-cell.f-out { background: #fee2e2; transition: background .6s; }
.sp-ord { display: flex; align-items: center; gap: 8px; width: 100%; margin: 6px 0 2px; padding: 10px 12px; border: 1.5px dashed #86efac; border-radius: 12px; background: #f0fdf4; color: #166534; font: inherit; font-size: 13px; font-weight: 800; text-align: left; cursor: pointer; }
.sp-ord span { flex: 1; min-width: 0; }
.sp-ord b { flex: none; color: #15803d; }
.sp-ordon { margin: 6px 2px 0; font-size: 12px; font-weight: 700; color: #166534; }
.sp-bar { position: fixed; left: 0; right: auto; width: 100vw; max-width: 100vw; box-sizing: border-box; bottom: 0; z-index: 30; display: grid; gap: 6px; padding: 8px 12px calc(10px + env(safe-area-inset-bottom, 0px)); background: #fff; border-top: 1px solid #d6e6ea; box-shadow: 0 -6px 18px rgba(6,34,43,.08); }
.sp-bar { grid-template-columns: minmax(0, 1fr); }
.sp-bar-r { display: flex; gap: 6px; min-width: 0; }
.sp-bar-r > * { min-width: 0; }
.sp-bar-in { flex: 1; min-width: 0; min-height: 38px; border: 1.5px solid #d6e6ea; border-radius: 10px; padding: 0 10px; font: inherit; font-size: 14px; background: #f6fafb; color: #12303a; }
.sp-bar-in.date { flex: none; width: 132px; min-width: 0; padding: 0 6px; }
.sp-bar-x { flex: none; min-height: 44px; border: 1.5px solid #d6e6ea; border-radius: 11px; background: #fff; padding: 0 14px; font: inherit; font-weight: 800; color: #4c6a72; cursor: pointer; }
.sp-bar-go { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-height: 44px; border: none; border-radius: 11px; background: #0e7490; color: #fff; font: inherit; font-size: 15px; font-weight: 900; cursor: pointer; }
.sp-rec { position: fixed; left: 50%; bottom: calc(24px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%); z-index: 31; display: flex; align-items: center; gap: 12px; width: max-content; max-width: calc(100vw - 24px); padding: 10px 10px 10px 16px; border-radius: 14px; background: #12303a; color: #fff; font-size: 13.5px; font-weight: 700; box-shadow: 0 8px 24px rgba(0,0,0,.25); }
.sp-rec button { flex: none; border: none; border-radius: 9px; padding: 7px 12px; background: #fff; color: #0e7490; font: inherit; font-weight: 800; cursor: pointer; }
.sp-cell.exp-soon { border-color: #fcd34d; background: #fffbeb; }
.sp-cell.exp-soon .sp-cell-basis { color: #b45309; }
.sp-cell.exp-over { border-color: #fca5a5; background: #fef2f2; }
.sp-cell.exp-over .sp-cell-basis { color: #dc2626; }

.sp:not(.embedded) .app-fab { bottom: calc(20px + env(safe-area-inset-bottom)); }   /* 下のメニューの無い単独の画面 */

.sp-empty { text-align: center; padding: 64px 20px 0; }
.sp-empty-ico { font-size: 64px; }
.sp-empty-title { font-size: 19px; font-weight: 800; color: #12303a; margin-top: 8px; }
.sp-empty-sub { font-size: 13px; color: #4c6a72; margin: 4px 0 20px; }
.sp-btn { display: block; width: 100%; max-width: 360px; margin: 0 auto 10px; border-radius: 12px; padding: 14px; font-size: 15px; font-weight: 800; cursor: pointer; }
.sp-btn.pri { border: none; background: var(--btn-bg); color: var(--btn-fg); }
.sp-btn.sec { border: 1.5px solid #bfd6dc; background: #fff; color: #1f3d45; }
.sp-link { border: none; background: none; color: var(--primary, #0e7490); font-size: 13px; font-weight: 700; cursor: pointer; margin-top: 6px; }
.sp-merge-toast { display: flex; align-items: center; gap: 10px; pointer-events: auto; }   /* お知らせは普段押せない（style.css）。元に戻すだけ押せるように */
.sp-merge-toast span { flex: 1; }
.sp-merge-toast button { border: none; background: none; font: inherit; font-weight: 800; color: #a5f3fc; cursor: pointer; padding: 4px 2px; }
</style>
