import { serverIso } from '../utils/clock.js'
import { reactive, computed, ref, watch } from 'vue'
import {
  DICTIONARY as DEFAULT_DICT,
  INVENTORY_ORDER as DEFAULT_ORDER,
  ITEM_UNITS as DEFAULT_UNITS,
  SAMPLE_DICTIONARY,
  SAMPLE_ORDER,
  SAMPLE_UNITS,
} from '../config.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { isPro, FREE_ITEM_LIMIT, itemLimit } from '../utils/planLimits.js'
import { toCSVRow } from '../utils/csvParse.js'
import { CONFIG_WARN_RATIO, configUsage, configBlobByteLength, configRatio } from '../utils/configSize.js'
import { normalizeSchedules } from '../services/orderScheduleUtil.js'
import { normalizeAssumptions } from '../services/assumedOrderBase.js'
import { ensureItemIds, itemIdFor } from '../services/itemId.js'
import { expandConfigItems } from '../services/configItems.js'
import { setItemKeyResolver, bumpItemKeys } from '../utils/lineIndex.js'
import { createAxisOps, AXIS_NAME_MAX, ROUTE } from './configAxis.js'
import { createItemEditOps, DELETED_CAP } from './configItemEdit.js'
import { createHiddenOps } from './configHidden.js'
import { createImportOps, dropImportBackup, importUndoAvailable } from './configImport.js'
import {
  learnedAliases, masterDict, loadAliases, loadMaster, validateLearnedAliases, clearDictionaries,
  registerAlias,
} from './configDictionary.js'
import {
  parseItemCSV,
  parseMappedCSV,
  buildImportPlan,
  importExcludedRecord,
  IMPORT_MODE_MERGE,
  IMPORT_MODE_REPLACE,
  ALIAS_KEEP_EXISTING,
  ALIAS_TAKEOVER,
} from '../utils/itemImport.js'

export { IMPORT_MODE_MERGE, IMPORT_MODE_REPLACE, ALIAS_KEEP_EXISTING, ALIAS_TAKEOVER }

const CONFIG_KEY  = STORAGE_KEYS.config
const ALIASES_KEY = STORAGE_KEYS.aliases

export { AXIS_NAME_MAX, ROUTE }   // 分類名の文字数上限・棚卸の導線の axisIndex（composables/configAxis.ts）
const MASTER_KEY  = STORAGE_KEYS.master

let _onConfigChanged = null
export function setConfigChangedCallback(fn) { _onConfigChanged = fn }

// ── モジュールスコープ シングルトン ────────────────────────────────────────────
const config = reactive({
  order:          [...DEFAULT_ORDER],
  units:          { ...DEFAULT_UNITS },
  prices:         {},
  categories:     {},
  codes:          {},
  categoryCodes:  {},
  prevMonths:     {},
  lotSizes:       {},   // ケース入数（在庫の単位でいくつ入っているか）
  // 包装（D-050・2026-12-03）: { [品目]: { inner?: { name: '袋', size: 50 }, caseName?: 'ケース', step?: 'case'|'inner'|'unit' } }
  //   inner = ケースと1個の間の単位（任意）。step = ＋−の増え方（無ければ ＋はケース・−は1個）
  packs:          {},
  reorderPoints:  {},        // 品目 → 発注点（この理論在庫以下で「要補充」）。手動設定
  replenishTargets: {},      // 品目 → 補充目標（発注してここまで戻す）。未設定は自動算出
  images:         {},        // 品目 → 画像の参照 '<店舗コード>/<id>'（R2。services/itemImages.js）
  dictionary:     { ...DEFAULT_DICT },
  isCustom:       false,
  savedAt:        null,
  manualItems:    [],  // フォームから手動追加した品目名（CSV品目と区別）
  itemAliases:    {},  // 統合で消した品目の ID → 残した品目の ID（ITEM-001 I-5。記録の行は書き換えず、読むときに付け替える）
  notDuplicates:  [],  // 「別の品目」と答えた組（'idA|idB'・小さい方が先）。重複の候補に出さない
  itemIds:        {},  // 品目名 → 変わらない ID（ITEM-001。消した品目の ID も残す・services/itemId.js）
  itemAdded:      {},  // 手で足した品目 → { at, session? }。棚卸・発注の最中に足したらそのセッションID（破棄で一緒に消す・User決定 2026-10-27）
  axisNames:      ['', ''],  // 汎用2軸の名前（例: '場所', '仕入先'）。空=未使用
  tagsA:          {},        // 品目 → 軸1のグループ名（フラットマップ）
  tagsB:          {},        // 品目 → 軸2のグループ名
  axisGroupsA:    [],        // 軸1の定義済みグループ名一覧（空グループも保持）
  axisGroupsB:    [],        // 軸2の定義済みグループ名一覧
  // 並び替え（軸）ごとの品目の並び。分類先の中はこの順で出す（無い品目は order の順で後ろ）。
  // order（取込ファイルの並び・手で足した品目はコード順の位置）は並び替えの操作で書き換えない
  axisItemOrderA: [],
  axisItemOrderB: [],
  // 棚卸の導線（User決定 2026-10-30）。並び替え（2つ）とは別の3つ目の枠・店に1つ。中身は並び替えと同じ形
  // （場所＝グループ・品目 → 場所・品目の並び・割り当ての記憶）。axisIndex は ROUTE（2）
  tagsR:          {},        // 品目 → 場所（複数の場所にある品目は複数）
  axisGroupsR:    [],        // 場所の一覧（歩く順）
  axisItemOrderR: [],        // 品目の並び（場所の中の順）
  tagsArchiveR:   {},        // 割り当ての記憶（取込・削除をまたいで戻す）
  routeMore:      [],        // 「まだ他の場所にもある」品目。場所があっても未振り分けに残す
  // 削除した品目名（新しい順・上限あり）。次の取込で黙って復活させないために覚える（User決定 2026-10-07）
  deletedItems:   [],
  hiddenItems:    [],        // 非表示にした品目名（マスタは不変・進捗の分母から除外）
  hiddenAuto:     [],        // hiddenItems のうち「前回まで未入力」で自動非表示にしたもの（由来マーカー）
  hiddenAt:       {},        // 品目 → 非表示にした時刻(ISO)。一覧を「最後に隠した順」で出すために持つ
  // 非表示の候補（D-067・User 2026-12-05）。品目 → { by: 名前, at: ISO }。数えている人が「要らないかも」と残し、
  // 品目整理の「非表示」で管理者がまとめて隠す。だれでも挙げられる（隠す・戻すは item.edit）
  hideCandidates: {},
  tagsArchiveA:   {},        // 軸1の割り当てを品目名で永続記憶（取込/一括削除をまたいで復元用）
  tagsArchiveB:   {},        // 軸2の割り当てアーカイブ
  // 発注スケジュール（仕入先ごとに曜日・締切が違うので配列）。
  // [{ id, name, days:0=日..6=土, deadline:'HH:MM' }]。最大 MAX_ORDER_SCHEDULES 件。
  orderSchedules: [],
  // 仮の発注基準の仮定（届くまで・余裕・何日分）。null = 未設定＝仮の基準を使わない。
  orderAssumptions: null,
  // 直近の取込で品目にならなかった行 { at, total, rows:[{ name, reason }] }。null = 記録なし
  importExcluded: null,
})

// マージ済み辞書: CSV定義 + 自動学習エイリアス
const dictionary = computed(() => ({
  ...config.dictionary,
  ...learnedAliases,
}))

// CSV パーサーは utils/itemImport.js と共用（取込プレビューと同じ解析を使う）

// 軸の割り当ては「品目 → グループ名の配列」（多ロケーション対応）。
// 旧データ（文字列）や不正値を配列へ正規化する。
function _normTags(m) {
  const out = {}
  if (m && typeof m === 'object') {
    for (const k of Object.keys(m)) {
      const v = m[k]
      const arr = (Array.isArray(v) ? v : (v ? [v] : []))
        .map(x => String(x).trim()).filter(Boolean)
      if (arr.length) out[k] = [...new Set(arr)]
    }
  }
  return out
}

// ── 品目リストのデータフィールドを一箇所で扱う（同期・永続の食い違いを防ぐ）──────
// ここに追加すれば save / load / snapshot / restore / getter / payload すべてに反映される。
// manualItems / isCustom / savedAt は文脈ごとに扱いが違うため各関数で個別に付与する。
function _serializeConfigData() {
  return {
    order:         config.order,
    units:         config.units,
    prices:        config.prices,
    categories:    config.categories,
    codes:         config.codes,
    categoryCodes: config.categoryCodes,
    prevMonths:    config.prevMonths,
    lotSizes:      config.lotSizes,
    packs:         config.packs,
    reorderPoints: config.reorderPoints,
    replenishTargets: config.replenishTargets,
    images:        config.images,
    dictionary:    config.dictionary,
    axisNames:     config.axisNames,
    tagsA:         config.tagsA,
    tagsB:         config.tagsB,
    axisGroupsA:   config.axisGroupsA,
    axisGroupsB:   config.axisGroupsB,
    axisItemOrderA: config.axisItemOrderA,
    axisItemOrderB: config.axisItemOrderB,
    tagsR:         config.tagsR,
    axisGroupsR:   config.axisGroupsR,
    axisItemOrderR: config.axisItemOrderR,
    tagsArchiveR:  config.tagsArchiveR,
    routeMore:     config.routeMore,
    deletedItems:  config.deletedItems,
    hiddenItems:   config.hiddenItems,
    hiddenAuto:    config.hiddenAuto,
    hiddenAt:      config.hiddenAt,
    hideCandidates: config.hideCandidates,
    tagsArchiveA:  config.tagsArchiveA,
    tagsArchiveB:  config.tagsArchiveB,
    orderSchedules: config.orderSchedules,
    orderAssumptions: config.orderAssumptions,
    importExcluded: config.importExcluded,
    itemAdded:     config.itemAdded,
    itemIds:       config.itemIds,
    itemAliases:   config.itemAliases,
    notDuplicates: config.notDuplicates,
    // 品目ごとのまとまり（items・ITEM-001 I-4b）は保存・同期の中身に入れない（2026-11-28 修正）。
    // 単価を含むので、金額を見られない人から落とす処理（Worker の moneyGuard）を知らない本番の Worker へ送ると
    // スタッフに単価が届く。items は表から作れるので、要るときに toConfigItems で作る（読み込みは items だけの設定も受ける）
  }
}
function _assignConfigData(src) {
  // 表が無く品目ごとのまとまりだけがある設定（将来の配布物・I-6 以降）は、まとまりから表を組み立てる（ITEM-001 I-4b）
  src = expandConfigItems(src) ?? {}
  config.order         = Array.isArray(src.order) ? src.order : []
  config.units         = src.units         ?? {}
  config.prices        = src.prices        ?? {}
  config.categories    = src.categories    ?? {}
  config.codes         = src.codes         ?? {}
  config.categoryCodes = src.categoryCodes ?? {}
  config.prevMonths    = src.prevMonths    ?? {}
  config.lotSizes      = src.lotSizes      ?? {}
  config.packs         = src.packs && typeof src.packs === 'object' && !Array.isArray(src.packs) ? src.packs : {}
  config.reorderPoints = src.reorderPoints ?? {}
  config.replenishTargets = src.replenishTargets ?? {}
  config.images        = src.images && typeof src.images === 'object' && !Array.isArray(src.images) ? src.images : {}
  config.dictionary    = src.dictionary    ?? {}
  config.axisNames     = Array.isArray(src.axisNames) ? src.axisNames : ['', '']
  config.tagsA         = _normTags(src.tagsA)
  config.tagsB         = _normTags(src.tagsB)
  config.axisGroupsA   = Array.isArray(src.axisGroupsA) ? src.axisGroupsA : []
  config.axisGroupsB   = Array.isArray(src.axisGroupsB) ? src.axisGroupsB : []
  // 以前は並び替えの操作で order そのものを書き換えていた。持っていない設定では、
  // 振り分け済みの軸に限り今の order を軸の並びとして引き継ぐ（見えている並びを変えない）
  const _seedAxisOrder = (v, tags) => Array.isArray(v) ? v.filter(n => typeof n === 'string')
    : (Object.values(tags).some(x => x?.length) ? [...config.order] : [])
  config.axisItemOrderA = _seedAxisOrder(src.axisItemOrderA, config.tagsA)
  config.axisItemOrderB = _seedAxisOrder(src.axisItemOrderB, config.tagsB)
  config.tagsR          = _normTags(src.tagsR)
  config.axisGroupsR    = Array.isArray(src.axisGroupsR) ? src.axisGroupsR.filter(n => typeof n === 'string') : []
  config.axisItemOrderR = Array.isArray(src.axisItemOrderR) ? src.axisItemOrderR.filter(n => typeof n === 'string') : []
  config.tagsArchiveR   = _normTags(src.tagsArchiveR)
  config.routeMore      = Array.isArray(src.routeMore) ? src.routeMore.filter(n => typeof n === 'string') : []
  config.deletedItems   = Array.isArray(src.deletedItems) ? src.deletedItems.filter(n => typeof n === 'string').slice(0, DELETED_CAP) : []
  config.hiddenItems   = Array.isArray(src.hiddenItems) ? src.hiddenItems : []
  config.hiddenAuto    = Array.isArray(src.hiddenAuto) ? src.hiddenAuto : []
  config.hiddenAt      = src.hiddenAt      ?? {}
  config.hideCandidates = src.hideCandidates && typeof src.hideCandidates === 'object' && !Array.isArray(src.hideCandidates) ? src.hideCandidates : {}
  config.tagsArchiveA  = _normTags(src.tagsArchiveA)
  config.tagsArchiveB  = _normTags(src.tagsArchiveB)
  // src.orderSchedule = 旧・単一形式。orderSchedules が無いときだけ1件へ移行する。
  config.orderSchedules = normalizeSchedules(src.orderSchedules, src.orderSchedule)
  config.orderAssumptions = normalizeAssumptions(src.orderAssumptions)
  config.importExcluded = src.importExcluded && Array.isArray(src.importExcluded.rows) ? src.importExcluded : null
  // 古い端末・取込計画など itemAdded を持たない元からは、今の記録を品目が残る分だけ引き継ぐ
  const added = src.itemAdded && typeof src.itemAdded === 'object' && !Array.isArray(src.itemAdded) ? src.itemAdded : (config.itemAdded ?? {})
  const inOrder = new Set(config.order)
  config.itemAdded = Object.fromEntries(Object.entries(added).filter(([n, v]) => inOrder.has(n) && v && typeof v === 'object'))
  // 品目の ID。持たない元（古い端末・取込計画）からは今の対応を引き継ぎ、無い品目に足す（ITEM-001）
  const ids = src.itemIds && typeof src.itemIds === 'object' && !Array.isArray(src.itemIds) ? { ...(config.itemIds ?? {}), ...src.itemIds } : (config.itemIds ?? {})
  config.itemIds = ids
  // 統合の付け替え・「別の品目」の組。持たない元（古い端末）からは手元を残す（ITEM-001 I-5）
  config.itemAliases = src.itemAliases && typeof src.itemAliases === 'object' && !Array.isArray(src.itemAliases) ? src.itemAliases : (config.itemAliases ?? {})
  config.notDuplicates = Array.isArray(src.notDuplicates) ? src.notDuplicates.filter(x => typeof x === 'string') : (config.notDuplicates ?? [])
  _fillItemIds()
}

// ── 品目の ID（ITEM-001 段 I-1）─────────────────────────────
// 店舗コード＋最初の名前から決まるので端末で付けてよい。品目が増えたら（取込・手で追加）すぐ付ける
function _shop() { try { return localStorage.getItem(STORAGE_KEYS.shopCode) || '' } catch (_) { return '' } }
function _fillItemIds() {
  const { map, added } = ensureItemIds(config.itemIds, config.order, _shop())
  if (added || map !== config.itemIds) config.itemIds = map
}
watch(() => config.order.join('\u0001'), _fillItemIds, { flush: 'sync' })
/** 品目の ID。まだ表に無い名前でも、今の店舗コードから決まる値を返す */
export function itemIdOf(name) { return (config.itemIds && Object.hasOwn(config.itemIds, name) ? config.itemIds[name] : null) ?? itemIdFor(_shop(), name) }   // 自分の項目だけ（BUG-003）
// 記録の行を品目の ID で結ぶ（ITEM-001 I-4a・utils/lineIndex.js）。対応が変われば索引を作り直す
/** 統合の付け替えを済ませた ID（消した品目の ID → 残した品目の ID。付け替えが続いていればたどる） */
export function canonItemId(id) {
  let cur = id
  for (let i = 0; i < 10; i++) { const next = config.itemAliases?.[cur]; if (!next || next === cur) break; cur = next }
  return cur
}
setItemKeyResolver(name => canonItemId(itemIdOf(name)), canonItemId)
watch(() => [config.itemIds, config.itemAliases], bumpItemKeys, { flush: 'sync' })

// 今いる棚卸・発注のセッション（App が画面に合わせて入れる）。この間に足した品目に印を付ける
let _addingSession = null
export function setItemAddSession(id) { _addingSession = id || null }

// ── 品目リスト ロード / セーブ ───────────────────────────────────────────────
function _load() {
  try {
    const raw = localStorage.getItem(CONFIG_KEY)
    if (!raw) return
    _noteConfigBytes(raw)
    const saved = JSON.parse(raw)
    // CONFIG_KEY はカスタム設定でのみ保存される（空リスト開始も含む）。
    // 空の品目リストでも軸名・グループ等を復元できるよう order 空も許容する。
    if (Array.isArray(saved.order)) {
      _assignConfigData(saved)
      config.manualItems   = saved.manualItems   ?? []
      config.isCustom      = true
      config.savedAt       = saved.savedAt       ?? null
    }
  } catch (_) {}
}

// 品目の設定の大きさ（CAP-001 段1）。端末に保存するときの文字列から測る（重ねて JSON にしない）
const _configBytes = ref(0)
const _configBlobBytes = ref(0)
// サーバーが品目ごとの表を行へ分けた店か（GET の _split・CAP-001 段2）。分けた店では塊に残る分だけが 1.5MB の対象
let _configSplit = false
export function noteConfigSplit(v) { _configSplit = v === true; _measureBlob() }
const _utf8 = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null
function _measureBlob() {
  if (!_configSplit) { _configBlobBytes.value = _configBytes.value; return }
  try { _configBlobBytes.value = configBlobByteLength(_serializeConfigData()) } catch (_) { _configBlobBytes.value = _configBytes.value }
}
function _noteConfigBytes(json) {
  _configBytes.value = _utf8 ? _utf8.encode(json).length : json.length * 3
  _measureBlob()
}

function _saveLocalOnly() {
  try {
    config.savedAt = serverIso()
    const json = JSON.stringify({
      ..._serializeConfigData(),
      manualItems: config.manualItems,
      savedAt:     config.savedAt,
    })
    _noteConfigBytes(json)
    localStorage.setItem(CONFIG_KEY, json)
    config.isCustom = true
  } catch (_) {}
}

function _save() {
  // 取込の取り消しは「取り込んだ直後」だけ有効。品目マスタが他の理由で変わった時点で失効させる。
  dropImportBackup()
  _saveLocalOnly()
  _onConfigChanged?.()
}

// 発注スケジュール一覧（仕入先ごとの発注曜日・締切）を設定して保存（localStorage + D1）。
// 曜日が空の行は normalizeSchedules が捨て、上限を超えた分は切り捨てる。
function setOrderSchedules(list) {
  config.orderSchedules = normalizeSchedules(list)
  config.isCustom = true
  _save()
}

// 仮の発注基準の仮定を保存。null で解除（従来どおり手動の発注点だけに戻る）。
function setOrderAssumptions(src) {
  config.orderAssumptions = normalizeAssumptions(src)
  config.isCustom = true
  _save()
}

_load()
loadAliases()
loadMaster()

// アカウント切替時のローカル全消去（品目マスタ・辞書・学習エイリアス）。
// メモリと localStorage の両方を初期状態へ戻す（前アカウントのデータ残存＝漏洩を防ぐ）。
export function resetLocalData() {
  // 取込の退避は前アカウントの品目マスタそのもの。境界では必ず捨てる（漏洩防止）
  dropImportBackup()
  _assignConfigData({ order: [...DEFAULT_ORDER], units: { ...DEFAULT_UNITS }, dictionary: { ...DEFAULT_DICT }, itemAdded: {} })
  config.manualItems = []
  config.isCustom    = false
  config.savedAt     = null
  clearDictionaries()
  try {
    localStorage.removeItem(CONFIG_KEY)
    localStorage.removeItem(ALIASES_KEY)
    localStorage.removeItem(MASTER_KEY)
  } catch (_) {}
}

// ── リモート設定の適用（同期ゲスト参加時にホストの品目リストを受け取る） ───────
export function applyRemoteConfig(cfg) {
  cfg = expandConfigItems(cfg)   // まとまりだけの設定（ITEM-001 I-4b）は表に組み立ててから
  if (!cfg || !Array.isArray(cfg.order) || cfg.order.length === 0) return
  // ホストのリストで上書きされたあとに「取込を取り消す」とホスト側と食い違うため退避を捨てる
  dropImportBackup()
  validateLearnedAliases(cfg.order)
  // 写真（images）を知らない古い端末から届いた config では、手元の写真の割り当てを消さない
  // （新しい端末は0枚でも images: {} を送る。キーが無いのは古い端末だけ）
  const keepImages = cfg.images === undefined ? config.images : null
  // 単価が届かない（ルームが金額を見られない人の分だけでなく、ゲスト宛てには常に落とす）ときは
  // 手元の単価を残す。空で上書きすると、オーナーの2台目がゲストで入った後の保存で店の単価が消える。
  // 「単価なし」を伝えるときはサーバーが prices: {} を明示する（GET /config）。
  const keepPrices = cfg.prices === undefined ? config.prices : null
  // 導線を知らない古い端末から届いた config では、手元の導線を消さない（キーが無いのは古い端末だけ）
  const keepRoute = cfg.axisGroupsR === undefined ? _routeData() : null
  _assignConfigData(cfg)
  if (keepRoute) Object.assign(config, keepRoute)
  if (keepImages && Object.keys(keepImages).length) config.images = keepImages
  if (keepPrices) config.prices = keepPrices
  _saveLocalOnly()
}

const ROUTE_KEYS = ['tagsR', 'axisGroupsR', 'axisItemOrderR', 'tagsArchiveR', 'routeMore']
function _routeData() { return Object.fromEntries(ROUTE_KEYS.map(k => [k, config[k]])) }

// 振り分けアーカイブの上限（古いキーから捨てる）
const ARCHIVE_CAP = 2000
function _pruneArchive() {
  for (const arch of [config.tagsArchiveA, config.tagsArchiveB, config.tagsArchiveR]) {
    const keys = Object.keys(arch)
    if (keys.length > ARCHIVE_CAP) for (const k of keys.slice(0, keys.length - ARCHIVE_CAP)) delete arch[k]
  }
}

// 並び替え（軸）と導線の操作（composables/configAxis.ts）
const _axis = createAxisOps({ config, save: _save, pruneArchive: _pruneArchive })
// 取込（composables/configImport.ts）
export { importUndoAvailable }
const _import = createImportOps({
  config, save: _save, serialize: _serializeConfigData, assign: _assignConfigData, pruneArchive: _pruneArchive, configSplit: () => _configSplit,
})
// 品目の編集（composables/configItemEdit.ts）
const _items = createItemEditOps({
  config, save: _save, serialize: _serializeConfigData, assign: _assignConfigData, itemIdOf, addingSession: () => _addingSession,
})

// ── Public API ────────────────────────────────────────────────────────────────
export function useConfig() {
  const {
    setAxisName, setItemTag, clearAxis,
    addAxisGroup, renameAxisGroup, removeAxisGroup, restoreAxisGroup, moveAxisGroup, moveAxisGroupToTop, setAxisGroupOrder,
    copyCategoryToAxis, copyCategoriesToAxis,
    axisItemSequence, reorderAxisItems, setAxisItemOrder, axisLayoutSnapshot, restoreAxisLayout, applyCountPlaces,
    addItemToGroup, addItemsToGroup, removeItemFromGroup, assignItemsToGroup,
    setRouteMore, moveAxisToRoute,
  } = _axis
  const {
    addItem, mergeItems, undoMerge, markNotDuplicate, updateConfigItem,
    setItemImage, setReorderPoint, setReplenishTarget, setItemPack, patchItem, dropImportExcluded, setItemExtras, setItemCategory,
    removeConfigItem, removeItemsAddedIn, restoreAddedItems, revertItemFields,
  } = _items
  // 隠す・戻す・非表示の候補（composables/configHidden.ts。数は呼ぶたびに作る）
  const {
    hiddenSet, activeItemCount, hideCandidateCount,
    hideItem, hideItems, unhideItems, unhideItem, markHideCandidate, unmarkHideCandidates,
  } = createHiddenOps({ config, save: _save })
  const {
    loadFromCSV, planCSVImport, previewCSVImport, loadFromCSVMapped, planMappedImport, previewMappedImport,
    applyImportPlan, undoLastImport,
  } = _import

  /**
   * 棚卸品目 CSV エクスポート。
   *
   * セルの書き出しは utils/csvParse.js の toCSVRow に一本化する（フォーミュラ対策も込み）。
   * 以前は値を `"..."` で囲むだけだったので、`5" 皿` のように引用符を含む品目名・単位・
   * エイリアスを出力すると、読み戻したときにセルが割れて列がずれていた。
   */
  function exportConfigCSV() {
    const a0 = config.axisNames?.[0] || '軸1'
    const a1 = config.axisNames?.[1] || '軸2'
    const rows = [toCSVRow(
      ['品目名', '単位', '単価', 'カテゴリ', 'エイリアス', '商品コード', '分類コード', '前月実績', '入数', a0, a1, '発注点'],
    )]
    config.order.forEach(item => {
      const aliases = Object.entries(config.dictionary)
        .filter(([, v]) => v === item)
        .map(([k]) => k)
      rows.push(toCSVRow([
        item,
        config.units[item]      ?? '',
        config.prices[item]     ?? '',
        config.categories[item] ?? '',
        aliases.join(','),
        config.codes[item]      ?? '',
        config.categoryCodes[config.categories[item]] ?? '',
        config.prevMonths[item] ?? '',
        config.lotSizes[item]   ?? '',
        (config.tagsA[item] ?? []).join('|'),
        (config.tagsB[item] ?? []).join('|'),
        config.reorderPoints?.[item] ?? '',
      ], { formulaGuard: true }))
    })
    return rows.join('\r\n')
  }

  /** 現在の品目リストをディープコピーで退避する（練習モードの一時切替用） */
  function snapshotConfig() {
    return JSON.parse(JSON.stringify({
      ..._serializeConfigData(),
      isCustom:    config.isCustom,
      manualItems: config.manualItems,
    }))
  }

  /** snapshotConfig で退避した品目リストを復元する */
  function restoreConfigSnapshot(snap) {
    if (!snap) return
    _assignConfigData(snap)
    config.manualItems   = snap.manualItems   ?? []
    config.isCustom      = !!snap.isCustom
    if (snap.isCustom) _saveLocalOnly()
    else localStorage.removeItem(CONFIG_KEY)
  }

  /**
   * 空の品目リストで開始（棚卸しながら品目を追加／一括削除して再取込する用）。
   * 既定では振り分けのアーカイブを残し、同名品目を再登録すれば割り当てが復活する。
   * opts.resetAssignments=true で振り分けの記憶も消す。
   */
  function setEmptyList(opts = {}) {
    config.order         = []
    config.units         = {}
    config.prices        = {}
    config.categories    = {}
    config.codes         = {}
    config.categoryCodes = {}
    config.prevMonths    = {}
    config.lotSizes      = {}
    config.packs         = {}
    config.reorderPoints = {}
    config.replenishTargets = {}
    config.images        = {}
    config.dictionary    = {}
    config.manualItems   = []
    config.itemAdded     = {}
    // 軸（軸名・グループ定義）は店舗の永続設定。品目を空にしても消さない。
    config.tagsA         = {}
    config.tagsB         = {}
    config.tagsR         = {}
    config.routeMore     = []
    if (opts.resetAssignments === true) { config.tagsArchiveA = {}; config.tagsArchiveB = {}; config.tagsArchiveR = {} }
    config.hiddenItems   = []
    config.hiddenAuto    = []
    config.hiddenAt      = {}
    config.hideCandidates = {}
    config.importExcluded = null
    config.isCustom      = true   // 意図的な空リスト（セットアップ完了扱い）
    config.savedAt       = null
    localStorage.removeItem(CONFIG_KEY)
  }

  /** サンプルデータを読み込む（動作確認用） */
  function loadSampleData() {
    config.order         = [...SAMPLE_ORDER]
    config.units         = { ...SAMPLE_UNITS }
    config.prices        = {}
    config.categories    = {}
    config.codes         = {}
    config.categoryCodes = {}
    config.prevMonths    = {}
    config.lotSizes      = {}
    config.packs         = {}
    config.reorderPoints = {}
    config.replenishTargets = {}
    config.images        = {}
    config.dictionary    = { ...SAMPLE_DICTIONARY }
    // 軸（軸名・グループ定義）は店舗の永続設定。練習でも消さない（終了時に復元もされる）。
    config.tagsA         = {}
    config.tagsB         = {}
    config.tagsR         = {}
    config.routeMore     = []
    config.hiddenItems   = []
    config.hiddenAuto    = []
    config.hiddenAt      = {}
    config.hideCandidates = {}
    config.isCustom      = false
    config.savedAt       = null
    localStorage.removeItem(CONFIG_KEY)
  }

  /**
   * ローカルの品目リストを空（初期状態）に掃除する
   * ゲストのルーム参加/退出時専用 — ホストが正のため、退出端末にデータを残さない（流出対策）
   * ※「デフォルトに戻す」UIではない。ホストの正データを消す用途には絶対に使わないこと
   */
  function clearConfig() {
    _assignConfigData({ order: [...DEFAULT_ORDER], units: { ...DEFAULT_UNITS }, dictionary: { ...DEFAULT_DICT }, itemAdded: {} })
    config.manualItems = []
    config.isCustom    = false
    config.savedAt     = null
    localStorage.removeItem(CONFIG_KEY)
  }

  const itemCount         = computed(() => config.order.length)
  // 品目の設定が保存できる量のどれだけか（CAP-001 段1）。7割を超えたら画面で知らせる
  const configSize        = computed(() => {
    const ratio = configRatio(_configBlobBytes.value, _configBytes.value)
    return { bytes: _configBytes.value, percent: Math.round(ratio * 100), warn: ratio >= CONFIG_WARN_RATIO }
  })
  const learnedAliasCount = computed(() => Object.keys(learnedAliases).length)

  return {
    config,
    mergeItems, undoMerge, markNotDuplicate,
    dictionary,
    masterDict,
    itemCount,
    configSize,
    activeItemCount,
    hideItem,
    hideCandidateCount, markHideCandidate, unmarkHideCandidates,
    removeItemsAddedIn, restoreAddedItems,
    setRouteMore, moveAxisToRoute,
    unhideItem,
    hideItems,
    unhideItems,
    serializeConfigData: _serializeConfigData,
    setItemImage,
    learnedAliasCount,
    loadFromCSV,
    loadFromCSVMapped,
    planCSVImport,
    planMappedImport,
    applyImportPlan,
    previewCSVImport,
    previewMappedImport,
    undoLastImport,
    importUndoAvailable,
    exportConfigCSV,
    clearConfig,
    setEmptyList,
    snapshotConfig,
    restoreConfigSnapshot,
    loadSampleData,
    registerAlias,
    addItem,
    updateConfigItem,
    removeConfigItem,
    setItemCategory,
    setItemExtras,
    setReorderPoint,
    revertItemFields,
    setReplenishTarget,
    setAxisName,
    clearAxis,
    setItemTag,
    addAxisGroup,
    renameAxisGroup,
    removeAxisGroup,
    restoreAxisGroup,
    assignItemsToGroup,
    addItemToGroup,
    addItemsToGroup,
    removeItemFromGroup,
    moveAxisGroup,
    moveAxisGroupToTop,
    setAxisGroupOrder,
    axisItemSequence,
    reorderAxisItems,
    setAxisItemOrder,
    axisLayoutSnapshot,
    restoreAxisLayout,
    applyCountPlaces,
    copyCategoriesToAxis,
    copyCategoryToAxis,
    setOrderSchedules,
    setOrderAssumptions,
    patchItem,
    setItemPack,
    dropImportExcluded,
  }
}
