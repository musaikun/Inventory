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
import { isPro, FREE_ITEM_LIMIT, itemLimit, canAddItem } from '../utils/planLimits.js'
import { toCSVRow } from '../utils/csvParse.js'
import { CONFIG_WARN_RATIO, configUsage, configBlobByteLength, configRatio } from '../utils/configSize.js'
import { normalizeSchedules } from '../services/orderScheduleUtil.js'
import { normalizeAssumptions } from '../services/assumedOrderBase.js'
import { ensureItemIds, renameItemId, itemIdFor } from '../services/itemId.js'
import { expandConfigItems } from '../services/configItems.js'
import { setItemKeyResolver, bumpItemKeys } from '../utils/lineIndex.js'
import {
  parseItemCSV,
  parseMappedCSV,
  buildImportPlan,
  importExcludedRecord,
  parseCSVLine,
  IMPORT_MODE_MERGE,
  IMPORT_MODE_REPLACE,
  ALIAS_KEEP_EXISTING,
  ALIAS_TAKEOVER,
} from '../utils/itemImport.js'

export { IMPORT_MODE_MERGE, IMPORT_MODE_REPLACE, ALIAS_KEEP_EXISTING, ALIAS_TAKEOVER }

// 削除した品目名を覚える上限（古い方から忘れる）
const DELETED_CAP = 500
const CONFIG_KEY  = STORAGE_KEYS.config
const ALIASES_KEY = STORAGE_KEYS.aliases

export const AXIS_NAME_MAX = 10   // 分類名の文字数上限
export const ROUTE = 2             // 棚卸の導線の axisIndex（並び替えの 0・1 とは別の枠）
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

// 自動学習エイリアス（別ストレージ）
const learnedAliases = reactive({})

// マスター辞書: { keyword: canonical[] }（1対多・永続）
const masterDict = reactive({})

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
export function itemIdOf(name) { return config.itemIds?.[name] ?? itemIdFor(_shop(), name) }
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
  _dropImportBackup()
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

// ── 自動学習エイリアス ────────────────────────────────────────────────────────
function _loadAliases() {
  try {
    const raw = localStorage.getItem(ALIASES_KEY)
    if (!raw) return
    const saved = JSON.parse(raw)
    if (saved && typeof saved === 'object') Object.assign(learnedAliases, saved)
  } catch (_) {}
}

function _saveAliases() {
  try {
    localStorage.setItem(ALIASES_KEY, JSON.stringify({ ...learnedAliases }))
  } catch (_) {}
}

function _validateLearnedAliases(newOrder) {
  const orderSet = new Set(newOrder)
  for (const alias of Object.keys(learnedAliases)) {
    if (!orderSet.has(learnedAliases[alias])) delete learnedAliases[alias]
  }
  _saveAliases()
}

// ── マスター辞書 ロード / セーブ ─────────────────────────────────────────────
function _loadMaster() {
  try {
    const raw = localStorage.getItem(MASTER_KEY)
    if (!raw) return
    const saved = JSON.parse(raw)
    if (saved && typeof saved === 'object') Object.assign(masterDict, saved)
  } catch (_) {}
}

function _saveMaster() {
  try {
    localStorage.setItem(MASTER_KEY, JSON.stringify({ ...masterDict }))
  } catch (_) {}
}

_load()
_loadAliases()
_loadMaster()

// アカウント切替時のローカル全消去（品目マスタ・辞書・学習エイリアス）。
// メモリと localStorage の両方を初期状態へ戻す（前アカウントのデータ残存＝漏洩を防ぐ）。
export function resetLocalData() {
  // 取込の退避は前アカウントの品目マスタそのもの。境界では必ず捨てる（漏洩防止）
  _dropImportBackup()
  _assignConfigData({ order: [...DEFAULT_ORDER], units: { ...DEFAULT_UNITS }, dictionary: { ...DEFAULT_DICT }, itemAdded: {} })
  config.manualItems = []
  config.isCustom    = false
  config.savedAt     = null
  for (const k of Object.keys(learnedAliases)) delete learnedAliases[k]
  for (const k of Object.keys(masterDict))     delete masterDict[k]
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
  _dropImportBackup()
  _validateLearnedAliases(cfg.order)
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

// 取込計画の共通オプション（Free は品目上限つき、Pro は無制限）
function _planOptions(mode, aliasPolicy = ALIAS_KEEP_EXISTING, restoreDeleted = false) {
  return {
    mode,
    aliasPolicy,
    restoreDeleted,
    itemLimit:   itemLimit(),
    axisNameMax: AXIS_NAME_MAX,
  }
}

// 直前の取込を1回だけ元に戻すための退避。メモリのみで、再読込・アカウント切替では消える。
// 「取り込んだ直後に間違いに気づく」ケースを救うためのもので、履歴ではない。
// 品目マスタが他の理由で1回でも変わったら（_save 経由）失効する。
let _importBackup = null
export const importUndoAvailable = ref(false)

function _snapshotForUndo() {
  try {
    return JSON.parse(JSON.stringify({
      ..._serializeConfigData(),
      manualItems: config.manualItems,
    }))
  } catch (_) {
    return null
  }
}

function _dropImportBackup() {
  _importBackup = null
  importUndoAvailable.value = false
}

// 取込計画を config へ適用する。ここだけが状態を書き換える。
function _applyImportPlan(plan) {
  // 取り込んだ後の設定が保存できる量を超えるなら、書き換える前に止める（CAP-001 段1）
  const { summary: _s, hide: _h, unhide: _u, restoredTags: _r, packHints: _p, hasReorderColumn: _c, aliasPolicy: _a, mode: _m, ...planData } = plan
  const after = configUsage({ ..._serializeConfigData(), ...planData }, { split: _configSplit })
  if (after.over) {
    const e = new Error(`品目の情報が多すぎて取り込めません（保存できる量の${Math.round(after.ratio * 100)}%）。品目を分けるか、列を減らして取り込んでください`)
    e.code = 'config_too_large'
    throw e
  }
  const backup = _snapshotForUndo()   // 取込前の品目マスタ
  _validateLearnedAliases(plan.order)

  config.order         = plan.order
  config.units         = plan.units
  config.prices        = plan.prices
  config.categories    = plan.categories
  config.codes         = plan.codes
  config.categoryCodes = plan.categoryCodes
  config.prevMonths    = plan.prevMonths
  config.lotSizes      = plan.lotSizes
  config.reorderPoints = plan.reorderPoints
  config.dictionary    = plan.dictionary
  config.tagsA         = plan.tagsA
  config.tagsB         = plan.tagsB
  config.axisNames     = [plan.axisNames[0] ?? '', plan.axisNames[1] ?? '']
  config.manualItems   = plan.manualItems
  config.importExcluded = importExcludedRecord(plan.summary)
  // このアプリの品目リスト（非表示の列あり）を取り込んだときだけ、非表示を置き直す（2026-10-17）
  if (plan.hide?.length || plan.unhide?.length) {
    const now = serverIso()
    const drop = new Set(plan.unhide ?? [])
    config.hiddenItems = (config.hiddenItems ?? []).filter(n => !drop.has(n))
    config.hiddenAuto = (config.hiddenAuto ?? []).filter(n => !drop.has(n))
    for (const n of drop) delete config.hiddenAt[n]
    for (const n of plan.hide ?? []) { if (!config.hiddenItems.includes(n)) config.hiddenItems.push(n); config.hiddenAt[n] = now }
  }
  // 取り込んで戻した品目は「削除した」から外す
  const inPlan = new Set(plan.order)
  config.deletedItems = (config.deletedItems ?? []).filter(n => !inPlan.has(n))

  // 復元した割り当てを再びアーカイブへ記憶（取込をまたいで復元できるように）
  for (const nm of plan.order) {
    if (plan.tagsA[nm]?.length) config.tagsArchiveA[nm] = [...plan.tagsA[nm]]
    if (plan.tagsB[nm]?.length) config.tagsArchiveB[nm] = [...plan.tagsB[nm]]
  }
  // 導線は取込では変えない。リストから消えた品目は外し、戻ってきた品目は記憶から戻す
  for (const nm of Object.keys(config.tagsR)) if (!inPlan.has(nm)) delete config.tagsR[nm]
  for (const nm of plan.order) if (config.tagsR[nm] === undefined && Array.isArray(config.tagsArchiveR[nm])) config.tagsR[nm] = [...config.tagsArchiveR[nm]]
  config.routeMore = (config.routeMore ?? []).filter(n => inPlan.has(n))
  _pruneArchive()
  _save()   // ここで前回の退避が失効する

  // 退避は保存のあとに立てる。以降、取込以外の変更が入るまで取り消せる。
  _importBackup = backup
  importUndoAvailable.value = !!backup

  return _importResult(plan)
}

// 取込結果のサマリー（count / truncated / merged は従来の呼び出し元との互換のため維持）
function _importResult(plan) {
  const s = plan.summary
  return {
    mode:         plan.mode,
    count:        plan.order.length,    // 取込後の総品目数
    added:        s.added.length,
    updated:      s.updated.length,
    unchanged:    s.unchanged.length,
    removed:      s.removed.length,     // 全入れ替えで消えた品目数
    skipped:      s.skipped.length,     // 取り込めなかった行数
    truncated:    s.truncated.length,   // Free上限で入らなかった品目数
    merged:       s.duplicates,         // ファイル内の同名重複行
    unreadable:   (s.unreadable ?? []).length,      // 読めなくて、その欄だけ変えなかった数
    metaRows:     (s.metaRows ?? []).length,        // 品目に見えないので外した行（小計・区分見出し）
    codeCollisions: (s.codeCollisions ?? []).length, // 同名・別コードで入らなかった行

    restoredTags: plan.restoredTags,
  }
}

// ── Public API ────────────────────────────────────────────────────────────────
export function useConfig() {

  /** 品目選択時にサイレント自動登録（learnedAliases + masterDict の両方に書く）*/
  function registerAlias(searchTerm, canonical) {
    if (!searchTerm || !canonical) return
    const term = searchTerm.trim()
    if (!term || term === canonical) return

    // learnedAliases: 1対1・CSV差替で無効分削除
    if (learnedAliases[term] !== canonical) {
      learnedAliases[term] = canonical
      _saveAliases()
    }

    // masterDict: 1対多・永続
    if (!masterDict[term]) masterDict[term] = []
    if (!masterDict[term].includes(canonical)) {
      masterDict[term].push(canonical)
      _saveMaster()
    }
  }

  /**
   * 棚卸品目 CSV 読み込み（品目名,単位,単価,カテゴリ,エイリアス,…）
   * 旧フォーマット（2/3/4列）も互換。
   *
   * 既定は「追加・更新」（IMPORT_MODE_MERGE）。ファイルに無い既存品目は消さず、
   * 同名品目はファイルにある列だけを上書きする。全入れ替えは呼び出し側が
   * { mode: IMPORT_MODE_REPLACE } を明示したときだけ行う（S5 / 2026-08-08）。
   */
  function loadFromCSV(csvText, { mode = IMPORT_MODE_MERGE, aliasPolicy } = {}) {
    return applyImportPlan(planCSVImport(csvText, { mode, aliasPolicy }))
  }

  /**
   * 取込計画を組み立てる（config は変更しない）。
   * 画面はこの計画をプレビューへ出し、**同じ計画オブジェクト**を applyImportPlan へ渡す。
   * プレビューと取込で解析・計画を2回作らないので、両者がずれる余地が無い。
   */
  function planCSVImport(csvText, { mode = IMPORT_MODE_MERGE, aliasPolicy, keepMeta = false, splitByCode = false, restoreDeleted = false } = {}) {
    return buildImportPlan(parseItemCSV(csvText, { keepMeta, splitByCode }), config, _planOptions(mode, aliasPolicy, restoreDeleted))
  }

  /** loadFromCSV の取込前プレビュー（件数と差分だけ必要な呼び出し元向け） */
  function previewCSVImport(csvText, opts = {}) {
    return planCSVImport(csvText, opts).summary
  }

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

  // ── マスター辞書 API ──────────────────────────────────────────────────────────

  /**
   * マスター辞書 CSV 読み込み（キーワード,品目名）
   * 1つのキーワードが複数品目を指せる（1対多）
   */
  function loadMasterFromCSV(csvText) {
    const text  = csvText.replace(/^\uFEFF/, '').trim()
    const lines = text.split(/\r?\n/).filter(l => l.trim())

    if (lines.length < 2) throw new Error('データ行がありません')

    // 全削除して再構築
    Object.keys(masterDict).forEach(k => delete masterDict[k])

    for (let i = 1; i < lines.length; i++) {
      const cols    = parseCSVLine(lines[i])
      const keyword = cols[0]?.trim()
      const item    = cols[1]?.trim()
      if (!keyword || !item) continue
      if (!masterDict[keyword]) masterDict[keyword] = []
      if (!masterDict[keyword].includes(item)) masterDict[keyword].push(item)
    }

    _saveMaster()
    return { keywordCount: Object.keys(masterDict).length }
  }

  /** マスター辞書 CSV エクスポート */
  function exportMasterCSV() {
    const rows = ['キーワード,品目名']
    for (const [keyword, items] of Object.entries(masterDict)) {
      for (const item of items) {
        rows.push(`"${keyword}","${item}"`)
      }
    }
    return rows.join('\r\n')
  }

  /** マスター辞書をすべて削除 */
  function resetMaster() {
    Object.keys(masterDict).forEach(k => delete masterDict[k])
    localStorage.removeItem(MASTER_KEY)
  }

  /** キーワード→品目の1ペアを追加 */
  function addMasterEntry(keyword, item) {
    const k = keyword.trim()
    const i = item.trim()
    if (!k || !i) return
    if (!masterDict[k]) masterDict[k] = []
    if (!masterDict[k].includes(i)) {
      masterDict[k].push(i)
      _saveMaster()
    }
  }

  /** キーワード→品目の1ペアを削除（そのキーワードの最後の品目なら行ごと削除）*/
  function deleteMasterEntry(keyword, item) {
    if (!masterDict[keyword]) return
    const idx = masterDict[keyword].indexOf(item)
    if (idx < 0) return
    masterDict[keyword].splice(idx, 1)
    if (masterDict[keyword].length === 0) delete masterDict[keyword]
    _saveMaster()
  }

  /**
   * 1品目を品目リストの決まった位置へ置き直す（手で追加・編集したとき。User指示 2026-10-02）。
   * - 同じジャンルの中で、商品コードがあればコード順の位置（コードの無い品目より前）
   * - コードが無ければ、そのジャンルの末尾
   * - ジャンルが無い（またはまだそのジャンルの品目が無い）ときは一番下
   * ファイル取込はこれを使わない（ファイルの並びをそのまま再現する）。
   */
  function _placeItem(n) {
    const i = config.order.indexOf(n)
    if (i < 0) return
    config.order.splice(i, 1)
    const cat = config.categories[n]
    const code = config.codes[n]
    const same = cat ? config.order.filter(x => config.categories[x] === cat) : []
    if (!same.length) { config.order.push(n); return }
    let before = null
    if (code != null && code !== '') {
      before = same.find(x => {
        const c = config.codes[x]
        if (c == null || c === '') return true          // コード無しより前
        return String(c).localeCompare(String(code), 'ja', { numeric: true }) > 0
      }) ?? null
    }
    if (before) config.order.splice(config.order.indexOf(before), 0, n)
    else config.order.splice(config.order.indexOf(same[same.length - 1]) + 1, 0, n)
  }

  function addItem(name, price, category, unit, code) {
    const n = name.trim()
    if (!n || config.order.includes(n)) return false
    if (!canAddItem(config.order.length)) return false
    config.order.push(n)
    config.deletedItems = (config.deletedItems ?? []).filter(x => x !== n)   // 手で入れ直したら「削除した」から外す
    if (price != null && !isNaN(price) && price > 0) config.prices[n] = price
    if (category?.trim()) config.categories[n] = category.trim()
    if (unit?.trim())     config.units[n]       = unit.trim()
    if (code?.trim())     config.codes[n]        = code.trim()
    if (!config.manualItems.includes(n)) config.manualItems.push(n)
    config.itemAdded[n] = { at: serverIso(), ...(_addingSession ? { session: _addingSession } : {}) }
    _placeItem(n)
    // 同名品目が過去に振り分けられていれば復元（削除→再追加・個人利用の積み上げに対応）
    if (config.tagsA[n] === undefined && Array.isArray(config.tagsArchiveA[n])) config.tagsA[n] = [...config.tagsArchiveA[n]]
    if (config.tagsB[n] === undefined && Array.isArray(config.tagsArchiveB[n])) config.tagsB[n] = [...config.tagsArchiveB[n]]
    if (config.tagsR[n] === undefined && Array.isArray(config.tagsArchiveR[n])) config.tagsR[n] = [...config.tagsArchiveR[n]]
    _save()
    return true
  }

  // unit を渡すと単位も更新する（undefined のときは触らない＝後方互換）
  // ── 品目の統合（ITEM-001 I-5・User 決定 2026-11-28・モック https://claude.ai/artifact/TARkmMdMB8v7Ucxut732oq）──
  // drop を keep にまとめる。記録の行は書き換えない: drop の ID → keep の ID の付け替え（itemAliases）を足すだけ。
  // keep に無い値（単価・写真・発注点など）は drop から引き継ぐ。drop は品目の一覧から外れる（消した品目の扱いにはしない）。
  // 音声の辞書は drop の名前でも keep が出るようにする。単位が違えば止める。
  // 戻り値: { ok: true, undo } ／ { ok: false, reason: 'missing' | 'same' | 'unit' | 'name' }
  const MERGE_FILL = ['units', 'prices', 'categories', 'codes', 'lotSizes', 'packs', 'images', 'prevMonths', 'reorderPoints', 'replenishTargets', 'tagsA', 'tagsB', 'tagsR']
  const MERGE_DROP_ARRAYS = ['manualItems', 'hiddenItems', 'hiddenAuto', 'axisItemOrderA', 'axisItemOrderB', 'axisItemOrderR', 'routeMore']
  function mergeItems({ keep, drop, name = null }) {
    if (!config.order.includes(keep) || !config.order.includes(drop)) return { ok: false, reason: 'missing' }
    if (keep === drop) return { ok: false, reason: 'same' }
    const uK = (config.units[keep] ?? '').trim(), uD = (config.units[drop] ?? '').trim()
    if (uK && uD && uK !== uD) return { ok: false, reason: 'unit' }
    const newName = (name ?? keep).trim()
    if (!newName) return { ok: false, reason: 'name' }
    if (newName !== keep && newName !== drop && config.order.includes(newName)) return { ok: false, reason: 'name' }
    const before = JSON.parse(JSON.stringify({ ..._serializeConfigData(), manualItems: config.manualItems }))
    const keepId = itemIdOf(keep), dropId = itemIdOf(drop)
    for (const k of MERGE_FILL) {
      const m = config[k]
      if (!m) continue
      const empty = v => v == null || v === '' || (Array.isArray(v) && !v.length)
      if (empty(m[keep]) && !empty(m[drop])) m[keep] = m[drop]
      delete m[drop]
    }
    for (const k of MERGE_DROP_ARRAYS) if (Array.isArray(config[k])) config[k] = config[k].filter(n => n !== drop)
    delete config.hiddenAt[drop]
    delete config.hideCandidates[drop]
    delete config.itemAdded[drop]
    for (const [alias, target] of Object.entries(config.dictionary)) if (target === drop) config.dictionary[alias] = keep
    if (!config.dictionary[drop]) config.dictionary[drop] = keep
    // 付け替え: drop の ID と、drop へ付け替えていた ID を keep へ
    const aliases = { ...(config.itemAliases ?? {}) }
    for (const [from, to] of Object.entries(aliases)) if (to === dropId) aliases[from] = keepId
    if (dropId !== keepId) aliases[dropId] = keepId
    config.itemAliases = aliases
    config.order = config.order.filter(n => n !== drop)
    if (newName !== keep) updateConfigItem(keep, newName === drop ? drop : newName, config.prices[keep] ?? null, config.categories[keep] ?? '', undefined)
    _save()
    return { ok: true, keep: newName, undo: before }
  }
  /** 統合を元に戻す（mergeItems の undo をそのまま渡す）。記録は書き換えていないので、付け替えを外せば元の2つに分かれる */
  function undoMerge(before) {
    if (!before || typeof before !== 'object') return false
    _assignConfigData(before)
    if (Array.isArray(before.manualItems)) config.manualItems = before.manualItems
    _save()
    return true
  }
  /** 重複の候補で「別の品目」と答えた組を覚える（次から出さない） */
  function markNotDuplicate(a, b) {
    const key = [itemIdOf(a), itemIdOf(b)].sort().join('|')
    if (!(config.notDuplicates ?? []).includes(key)) config.notDuplicates = [...(config.notDuplicates ?? []), key]
    _save()
  }

  function updateConfigItem(oldName, newName, price, category, unit) {
    const idx = config.order.indexOf(oldName)
    if (idx < 0) return false
    const n = newName.trim()
    if (!n) return false
    if (n !== oldName && config.order.includes(n)) return false
    if (n !== oldName) {
      config.order[idx] = n
      for (const obj of [config.units, config.prices, config.categories, config.codes, config.prevMonths, config.lotSizes, config.packs, config.reorderPoints, config.replenishTargets, config.images, config.tagsA, config.tagsB, config.tagsR, config.hideCandidates]) {
        if (obj[oldName] !== undefined) { obj[n] = obj[oldName]; delete obj[oldName] }
      }
      for (const k of ['axisItemOrderA', 'axisItemOrderB', 'axisItemOrderR', 'routeMore']) {
        const i = (config[k] ?? []).indexOf(oldName)
        if (i >= 0) config[k][i] = n
      }
      for (const [alias, target] of Object.entries(config.dictionary)) {
        if (target === oldName) config.dictionary[alias] = n
      }
      const mi = config.manualItems.indexOf(oldName)
      if (mi >= 0) config.manualItems[mi] = n
      if (config.itemAdded[oldName]) { config.itemAdded[n] = config.itemAdded[oldName]; delete config.itemAdded[oldName] }
      config.itemIds = renameItemId(config.itemIds, oldName, n)   // 名前を変えても ID は変えない（ITEM-001）
    }
    if (price != null && !isNaN(price) && price > 0) config.prices[n] = price
    else delete config.prices[n]
    const prevCat = config.categories[n]
    if (category?.trim()) config.categories[n] = category.trim()
    else delete config.categories[n]
    if (config.categories[n] !== prevCat) _placeItem(n)   // ジャンルが変わったら移った先の位置へ
    if (unit !== undefined) {
      const u = (unit ?? '').trim()
      if (u) config.units[n] = u
      else   delete config.units[n]
    }
    _save()
    return n
  }

  /**
   * 品目の画像を付け替える（ref = '<店舗コード>/<id>'、null で外す）。
   * 前の参照を返す（呼び出し側が R2 から消す）。
   */
  function setItemImage(name, ref) {
    if (!config.order.includes(name)) return undefined
    const prev = config.images[name] ?? null
    if (ref) config.images[name] = ref
    else delete config.images[name]
    _save()
    return prev
  }

  // 発注点（この理論在庫以下で「要補充」）を設定。空/不正なら解除。
  function setReorderPoint(name, value) {
    if (!config.order.includes(name)) return false
    const v = Number(value)
    if (value !== '' && value != null && Number.isFinite(v) && v >= 0) config.reorderPoints[name] = v
    else delete config.reorderPoints[name]
    _save()
    return true
  }

  // 補充目標（発注してここまで戻す水準）を設定。空/不正なら解除＝自動算出へ戻す。
  // 発注点とは別概念。発注点へ戻すと補充直後にまた発注点を割るため、目標は別に持つ。
  function setReplenishTarget(name, value) {
    if (!config.order.includes(name)) return false
    const v = Number(value)
    if (value !== '' && value != null && Number.isFinite(v) && v >= 0) config.replenishTargets[name] = v
    else delete config.replenishTargets[name]
    _save()
    return true
  }

  // 包装（D-050）: ケース入数と、間の単位・ケースの名前・＋−の増え方。渡した欄だけ変える
  // lotSize: ケース入数（在庫の単位で）／inner: { name, size } か null（外す）／caseName／step: 'case'|'inner'|'unit'|null
  function setItemPack(name, { lotSize, inner, caseName, step } = {}) {
    if (!config.order.includes(name)) return false
    if (lotSize !== undefined) {
      const l = Number(lotSize)
      if (Number.isFinite(l) && l > 0) config.lotSizes[name] = String(l); else delete config.lotSizes[name]
    }
    const cur = { ...(config.packs?.[name] ?? {}) }
    if (inner !== undefined) {
      const sz = Number(inner?.size)
      if (inner && Number.isFinite(sz) && sz > 0) cur.inner = { name: String(inner.name || '袋').trim().slice(0, 8) || '袋', size: sz }
      else delete cur.inner
    }
    if (caseName !== undefined) { const c = String(caseName ?? '').trim().slice(0, 8); if (c && c !== 'ケース') cur.caseName = c; else delete cur.caseName }
    if (step !== undefined) { if (['case', 'inner', 'unit'].includes(step)) cur.step = step; else delete cur.step }
    if (!config.packs) config.packs = {}
    if (Object.keys(cur).length) config.packs[name] = cur; else delete config.packs[name]
    _save()
    return true
  }

  // 品目の点検から、空欄だけを埋める。渡した欄だけ変える（undefined は触らない）。
  function patchItem(name, { unit, price, category, lotSize, code } = {}) {
    if (!config.order.includes(name)) return false
    const put = (obj, v) => { const t = String(v ?? '').trim(); if (t) obj[name] = t; else delete obj[name] }
    if (unit !== undefined)     put(config.units, unit)
    if (category !== undefined) {
      const prevCat = config.categories[name]
      put(config.categories, category)
      if (config.categories[name] !== prevCat) _placeItem(name)
    }
    if (lotSize !== undefined)  put(config.lotSizes, lotSize)
    if (code !== undefined)     put(config.codes, code)
    if (price !== undefined) {
      const v = Number(price)
      if (price !== '' && price != null && Number.isFinite(v) && v > 0) config.prices[name] = v
      else delete config.prices[name]
    }
    _save()
    return true
  }

  // 取込で除外した行を1つ記録から外す（品目にした・もう要らない）
  function dropImportExcluded(index) {
    const rec = config.importExcluded
    if (!rec || !rec.rows?.[index]) return false
    const rows = rec.rows.filter((_, i) => i !== index)
    config.importExcluded = { ...rec, rows, total: Math.max(0, (rec.total ?? rows.length + 1) - 1) }
    _save()
    return true
  }

  // 復元時などに入数・前月実績をまとめて設定する
  function setItemExtras(name, { lotSize, prevMonth } = {}) {
    if (!config.order.includes(name)) return false
    if (lotSize !== undefined) {
      const l = (lotSize ?? '').trim()
      if (l) config.lotSizes[name] = l; else delete config.lotSizes[name]
    }
    if (prevMonth !== undefined) {
      const p = (prevMonth ?? '').trim()
      if (p) config.prevMonths[name] = p; else delete config.prevMonths[name]
    }
    _save()
    return true
  }

  // 汎用軸の名前を設定する（index: 0=軸A, 1=軸B）。空文字で未使用に戻す
  // もう一方の軸と同じ名前は受け付けない（false を返す）。分類は名前でしか
  // 見分けられず、同名だと並べ替えタブも振り分けページもどちらか分からなくなる
  function setAxisName(index, name) {
    if (index !== 0 && index !== 1) return false
    const arr = Array.isArray(config.axisNames) ? [...config.axisNames] : ['', '']
    const n = (name ?? '').trim().slice(0, AXIS_NAME_MAX)
    const other = (arr[index === 0 ? 1 : 0] ?? '').trim()
    if (n && n === other) return false
    arr[index] = n
    config.axisNames = [arr[0] ?? '', arr[1] ?? '']
    _save()
    return true
  }

  // 品目に軸の値を設定する（axisIndex: 0=軸A, 1=軸B）。空で削除
  function setItemTag(name, axisIndex, value) {
    if (!config.order.includes(name)) return false
    const map = axisIndex === 0 ? config.tagsA : axisIndex === 1 ? config.tagsB : null
    if (!map) return false
    const v = (value ?? '').trim()
    if (v) map[name] = [v]   // 編集モーダルは主グループを1つ設定（配列化）
    else   delete map[name]
    _syncArchive(axisIndex, name)
    _save()
    return true
  }

  // 並び替え（軸）を丸ごと削除: 名前・グループ・割り当てをすべて消す
  function clearAxis(axisIndex) {
    if (axisIndex === ROUTE) {
      config.tagsR = {}; config.axisGroupsR = []; config.tagsArchiveR = {}; config.axisItemOrderR = []; config.routeMore = []
      _save()
      return true
    }
    if (axisIndex !== 0 && axisIndex !== 1) return false
    const names = Array.isArray(config.axisNames) ? [...config.axisNames] : ['', '']
    names[axisIndex] = ''
    config.axisNames = [names[0] ?? '', names[1] ?? '']
    if (axisIndex === 0) { config.tagsA = {}; config.axisGroupsA = []; config.tagsArchiveA = {}; config.axisItemOrderA = [] }
    else                 { config.tagsB = {}; config.axisGroupsB = []; config.tagsArchiveB = {}; config.axisItemOrderB = [] }
    _save()
    return true
  }

  // ── 汎用軸のグループ（場所・仕入先など）管理 ────────────────────────────────
  function _axisList(axisIndex) {
    return axisIndex === 0 ? config.axisGroupsA : axisIndex === 1 ? config.axisGroupsB : axisIndex === ROUTE ? config.axisGroupsR : null
  }
  function _axisMap(axisIndex) {
    return axisIndex === 0 ? config.tagsA : axisIndex === 1 ? config.tagsB : axisIndex === ROUTE ? config.tagsR : null
  }
  function _archiveMap(axisIndex) {
    return axisIndex === 0 ? config.tagsArchiveA : axisIndex === 1 ? config.tagsArchiveB : axisIndex === ROUTE ? config.tagsArchiveR : null
  }

  // 割り当ての変更をアーカイブへ反映（品目名キーで永続記憶）
  function _syncArchive(axisIndex, item) {
    const map = _axisMap(axisIndex), arch = _archiveMap(axisIndex)
    if (!map || !arch) return
    if (Array.isArray(map[item]) && map[item].length) arch[item] = [...map[item]]
    else delete arch[item]
    _pruneArchive()
  }

  // グループを追加（重複は無視）
  function addAxisGroup(axisIndex, name) {
    const n = (name ?? '').trim()
    const list = _axisList(axisIndex)
    if (!n || !list) return false
    if (!list.includes(n)) { list.push(n); _save() }
    return true
  }

  // グループをリネーム（所属品目の配列も追従）
  function renameAxisGroup(axisIndex, oldName, newName) {
    const nn = (newName ?? '').trim()
    const list = _axisList(axisIndex), map = _axisMap(axisIndex)
    if (!nn || !list || !map) return false
    const idx = list.indexOf(oldName)
    if (idx < 0) return false
    if (nn !== oldName && list.includes(nn)) return false
    list[idx] = nn
    for (const item of Object.keys(map)) {
      if (Array.isArray(map[item]) && map[item].includes(oldName)) {
        map[item] = [...new Set(map[item].map(x => (x === oldName ? nn : x)))]
      }
    }
    _save()
    return true
  }

  // グループを削除（所属品目からそのグループを外す。空になれば「その他」）
  function removeAxisGroup(axisIndex, name) {
    const list = _axisList(axisIndex), map = _axisMap(axisIndex)
    if (!list || !map) return false
    const idx = list.indexOf(name)
    if (idx >= 0) list.splice(idx, 1)
    for (const item of Object.keys(map)) {
      if (!Array.isArray(map[item])) continue
      const arr = map[item].filter(x => x !== name)
      if (arr.length) map[item] = arr
      else            delete map[item]
    }
    _save()
    return true
  }

  // 削除したグループを元に戻す（Undo）。
  // 名前・一覧での位置・所属していた品目の割り当てを、削除直前の状態へまとめて戻す。
  // 追加的に動く: 同名グループが既にあれば作り直さず、割り当てだけを戻す。
  // （消したあとに同じ名前を作り直した端末でも、Undo が二重のカードを生まないため）
  function restoreAxisGroup(axisIndex, name, index = -1, items = []) {
    const n = (name ?? '').trim()
    const list = _axisList(axisIndex), map = _axisMap(axisIndex)
    if (!n || !list || !map) return false
    if (!list.includes(n)) {
      const i = Number.isInteger(index) && index >= 0 ? Math.min(index, list.length) : list.length
      list.splice(i, 0, n)
    }
    for (const item of Array.isArray(items) ? items : []) {
      if (!config.order.includes(item)) continue      // 削除後に消えた品目は戻さない
      const arr = Array.isArray(map[item]) ? [...map[item]] : []
      if (!arr.includes(n)) arr.push(n)
      map[item] = arr
      _syncArchive(axisIndex, item)
    }
    _save()
    return true
  }

  // グループの並び順を上下に移動（dir: -1=上, +1=下）
  function moveAxisGroup(axisIndex, name, dir) {
    const list = _axisList(axisIndex)
    if (!list) return false
    const i = list.indexOf(name)
    if (i < 0) return false
    const j = i + dir
    if (j < 0 || j >= list.length) return false
    list.splice(i, 1)
    list.splice(j, 0, name)
    _save()
    return true
  }

  // 1ジャンルをこの軸へコピー（同名グループを作り、そのジャンルの品目を割り当て）
  // 追加的・冪等。戻り値=割り当てた品目数
  function copyCategoryToAxis(axisIndex, category) {
    const list = _axisList(axisIndex), map = _axisMap(axisIndex)
    const c = (category ?? '').trim()
    if (!list || !map || !c) return 0
    if (!list.includes(c)) list.push(c)
    let n = 0
    for (const item of config.order) {
      if ((config.categories?.[item] ?? '') !== c) continue
      const arr = Array.isArray(map[item]) ? [...map[item]] : []
      if (!arr.includes(c)) { arr.push(c); map[item] = arr }
      n++
    }
    _save()
    return n
  }

  // 現在のジャンル構成をこの軸へコピー（ジャンルと同名グループを作り、品目を割り当て）
  // 追加的（既存の割り当ては消さない）・冪等
  function copyCategoriesToAxis(axisIndex) {
    const list = _axisList(axisIndex), map = _axisMap(axisIndex)
    if (!list || !map) return false
    const cats = [...new Set(config.order.map(i => config.categories?.[i]).filter(Boolean))]
    cats.sort((a, b) => {
      const ca = config.categoryCodes?.[a], cb = config.categoryCodes?.[b]
      if (ca != null && cb != null) return ca - cb
      if (ca != null) return -1
      if (cb != null) return  1
      return a.localeCompare(b, 'ja')
    })
    for (const c of cats) if (!list.includes(c)) list.push(c)
    for (const item of config.order) {
      const c = config.categories?.[item]
      if (!c) continue
      const arr = Array.isArray(map[item]) ? [...map[item]] : []
      if (!arr.includes(c)) { arr.push(c); map[item] = arr }
    }
    _save()
    return cats.length
  }

  // 定義済みグループの並び順を指定配列で置き換える（ドラッグ確定用）
  // names は displayGroups（定義済み＋孤立値）を許容し、定義済みの並び替えのみ反映。
  // 定義済みを過不足なく含まない場合は拒否。
  /**
   * 並び替え（軸）の品目の並び。軸の並び → 残りは order の順。今ある品目だけ
   */
  function axisItemSequence(axisIndex) {
    const own = (axisIndex === 0 ? config.axisItemOrderA : axisIndex === 1 ? config.axisItemOrderB : axisIndex === ROUTE ? config.axisItemOrderR : null) ?? []
    const known = new Set(config.order)
    const seq = [...new Set(own.filter(n => known.has(n)))]
    const inSeq = new Set(seq)
    for (const n of config.order) if (!inSeq.has(n)) seq.push(n)
    return seq
  }
  function _setAxisItemOrder(axisIndex, seq) {
    if (axisIndex === 0) config.axisItemOrderA = seq
    else if (axisIndex === 1) config.axisItemOrderB = seq
    else if (axisIndex === ROUTE) config.axisItemOrderR = seq
  }

  /**
   * 分類先の中の並びを変える。渡した品目が軸の並びで今いる位置の集合へ、新しい順で置き直す
   * （他の分類先の並びは動かない）。品目全体の並び（order・ジャンル順の元）は触らない。
   *
   * @param {string[]} names 並べ替えたい品目を、新しい順で
   */
  function reorderAxisItems(axisIndex, names) {
    if (axisIndex !== 0 && axisIndex !== 1 && axisIndex !== ROUTE) return false
    if (!Array.isArray(names) || names.length < 2) return false
    const seq = axisItemSequence(axisIndex)
    const known = new Set(seq)
    const next = names.filter(n => known.has(n))
    if (next.length !== names.length || new Set(next).size !== next.length) return false
    const want = new Set(next)
    const slots = []
    for (let i = 0; i < seq.length; i++) if (want.has(seq[i])) slots.push(i)
    for (let i = 0; i < slots.length; i++) seq[slots[i]] = next[i]
    _setAxisItemOrder(axisIndex, seq)
    _save()
    return true
  }

  /** 並び替え（軸）の品目の並びを置き換える（今ある品目だけ。足りない品目は order の順で後ろ） */
  function setAxisItemOrder(axisIndex, names) {
    if (axisIndex !== 0 && axisIndex !== 1 && axisIndex !== ROUTE) return false
    if (!Array.isArray(names)) return false
    const known = new Set(config.order)
    const seq = [...new Set(names.filter(n => known.has(n)))]
    const inSeq = new Set(seq)
    for (const n of config.order) if (!inSeq.has(n)) seq.push(n)
    _setAxisItemOrder(axisIndex, seq)
    _save()
    return true
  }

  /** 並び替え1つ分の今の状態（元に戻す用） */
  function axisLayoutSnapshot(axisIndex) {
    const list = _axisList(axisIndex), map = _axisMap(axisIndex)
    if (!list || !map) return null
    return {
      axisIndex,
      itemOrder: axisItemSequence(axisIndex),
      groups: [...list],
      tags: Object.fromEntries(Object.entries(map).map(([k, v]) => [k, [...v]])),
    }
  }
  function restoreAxisLayout(snap) {
    const list = _axisList(snap?.axisIndex), map = _axisMap(snap?.axisIndex)
    if (!list || !map) return false
    const cur = new Set(config.order)
    _setAxisItemOrder(snap.axisIndex, [...snap.itemOrder])
    list.splice(0, list.length, ...snap.groups)
    for (const k of Object.keys(map)) delete map[k]
    for (const [k, v] of Object.entries(snap.tags)) if (cur.has(k)) map[k] = [...v]
    for (const n of config.order) _syncArchive(snap.axisIndex, n)
    _save()
    return true
  }

  /**
   * 数えた順で作った場所を、並び替え1つへまとめて入れる。
   * places = [{ name, items }]（上から歩く順）。同じ品目が複数の場所にあれば両方に入れる。
   * 場所の順は places の順、既にあった分類先はその後ろに残す。
   */
  function applyCountPlaces(axisIndex, places) {
    const list = _axisList(axisIndex), map = _axisMap(axisIndex)
    if (!list || !map || !Array.isArray(places)) return false
    const cur = new Set(config.order)
    const names = [...new Set(places.map(p => (p.name ?? '').trim()).filter(Boolean))]
    list.splice(0, list.length, ...names, ...list.filter(g => !names.includes(g)))
    const next = {}
    for (const p of places) {
      const g = (p.name ?? '').trim()
      if (!g) continue
      for (const it of p.items) {
        if (!cur.has(it)) continue
        next[it] = next[it] ?? []
        if (!next[it].includes(g)) next[it].push(g)
      }
    }
    for (const [it, gs] of Object.entries(next)) { map[it] = gs; _syncArchive(axisIndex, it) }
    _save()
    return true
  }

  function setAxisGroupOrder(axisIndex, names) {
    const list = _axisList(axisIndex)
    if (!list || !Array.isArray(names)) return false
    const cur  = new Set(list)
    const next = names.filter(n => cur.has(n))
    if (next.length !== list.length || new Set(next).size !== list.length) return false
    list.splice(0, list.length, ...next)
    _save()
    return true
  }

  // グループを先頭へ移動
  function moveAxisGroupToTop(axisIndex, name) {
    const list = _axisList(axisIndex)
    if (!list) return false
    const i = list.indexOf(name)
    if (i <= 0) return false
    list.splice(i, 1)
    list.unshift(name)
    _save()
    return true
  }

  // 1品目を1グループへ追加（多ロケーション・重複は無視）
  function addItemToGroup(axisIndex, item, group) {
    const map = _axisMap(axisIndex)
    const g = (group ?? '').trim()
    if (!map || !g || !config.order.includes(item)) return false
    const arr = Array.isArray(map[item]) ? [...map[item]] : []
    if (!arr.includes(g)) { arr.push(g); map[item] = arr; _syncArchive(axisIndex, item); _save() }
    return true
  }

  // 何品目もまとめて1グループへ入れる（保存は1回。1件ずつだと600品目で数秒固まる・User報告 2026-10-10）
  function addItemsToGroup(axisIndex, items, group) {
    const map = _axisMap(axisIndex), arch = _archiveMap(axisIndex)
    const g = (group ?? '').trim()
    if (!map || !arch || !g || !Array.isArray(items)) return 0
    const known = new Set(config.order)
    let n = 0
    for (const item of items) {
      if (!known.has(item)) continue
      const arr = Array.isArray(map[item]) ? [...map[item]] : []
      if (arr.includes(g)) continue
      arr.push(g); map[item] = arr; arch[item] = [...arr]; n++
    }
    if (n) { _pruneArchive(); _save() }
    return n
  }

  // 1品目を1グループから外す（空になれば「その他」）
  function removeItemFromGroup(axisIndex, item, group) {
    const map = _axisMap(axisIndex)
    if (!map || !Array.isArray(map[item])) return false
    const g = (group ?? '').trim()
    const arr = map[item].filter(x => x !== g)
    if (arr.length) map[item] = arr
    else            delete map[item]
    _syncArchive(axisIndex, item)
    // 導線: どの場所にも無くなったら「まだ他にある」も外す（未振り分けに戻るので印は要らない）
    if (axisIndex === ROUTE && !arr.length) config.routeMore = (config.routeMore ?? []).filter(n => n !== item)
    _save()
    return true
  }

  // ── 導線の「まだ他の場所にもある」（User決定 2026-10-30）────────────────
  // 1か所目に入れたら済み。2か所以上にある品目だけ「まだ」にすると、場所があっても未振り分けに残る
  function setRouteMore(item, more) {
    if (!config.order.includes(item)) return false
    const cur = config.routeMore ?? []
    const has = cur.includes(item)
    if (more && !has) config.routeMore = [...cur, item]
    else if (!more && has) config.routeMore = cur.filter(n => n !== item)
    else return true
    _save()
    return true
  }

  /**
   * 並び替え（0・1）を導線へ移す（「保管場所」などを作っていた店・1回だけ訊く）。
   * 場所・割り当て・並び・記憶をそのまま導線へ写し、並び替えからは消す。導線が既にあれば何もしない
   */
  function moveAxisToRoute(axisIndex) {
    if (axisIndex !== 0 && axisIndex !== 1) return false
    if ((config.axisGroupsR ?? []).length) return false
    const A = axisIndex === 0
    const tags = A ? config.tagsA : config.tagsB
    const list = [...(A ? config.axisGroupsA : config.axisGroupsB)]
    for (const gs of Object.values(tags)) for (const g of gs ?? []) if (!list.includes(g)) list.push(g)   // 一覧に無い割り当ても場所にする
    config.axisGroupsR    = list
    config.tagsR          = Object.fromEntries(Object.entries(tags).map(([k, v]) => [k, [...v]]))
    config.axisItemOrderR = [...(A ? config.axisItemOrderA : config.axisItemOrderB)]
    config.tagsArchiveR   = Object.fromEntries(Object.entries(A ? config.tagsArchiveA : config.tagsArchiveB).map(([k, v]) => [k, [...v]]))
    config.routeMore      = []
    return clearAxis(axisIndex)
  }

  // 複数品目をグループへ一括追加（group が空なら各品目の割り当てを全解除＝その他）
  function assignItemsToGroup(axisIndex, items, group) {
    const map = _axisMap(axisIndex)
    if (!map || !Array.isArray(items)) return false
    const g = (group ?? '').trim()
    for (const item of items) {
      if (!config.order.includes(item)) continue
      if (!g) { delete map[item]; _syncArchive(axisIndex, item); continue }
      const arr = Array.isArray(map[item]) ? [...map[item]] : []
      if (!arr.includes(g)) arr.push(g)
      map[item] = arr
      _syncArchive(axisIndex, item)
    }
    _save()
    return true
  }

  // 数量入力モーダルからジャンルだけを設定する（単価・並びは変えない）
  function setItemCategory(name, category) {
    if (!config.order.includes(name)) return false
    const c = (category ?? '').trim()
    if (c) config.categories[name] = c
    else   delete config.categories[name]
    _save()
    return true
  }

  function removeConfigItem(name) {
    const idx = config.order.indexOf(name)
    if (idx < 0) return false
    config.order.splice(idx, 1)
    for (const obj of [config.units, config.prices, config.categories, config.codes, config.prevMonths, config.lotSizes, config.packs, config.reorderPoints, config.replenishTargets, config.images, config.tagsA, config.tagsB, config.tagsR, config.hiddenAt, config.hideCandidates]) {
      delete obj[name]
    }
    { const i = (config.routeMore ?? []).indexOf(name); if (i >= 0) config.routeMore.splice(i, 1) }
    const mi = config.manualItems.indexOf(name)
    if (mi >= 0) config.manualItems.splice(mi, 1)
    delete config.itemAdded[name]
    for (const k of ['hiddenItems', 'hiddenAuto']) {
      const i = (config[k] ?? []).indexOf(name)
      if (i >= 0) config[k].splice(i, 1)
    }
    // 別名（辞書）でこの品目を指していたものも外す
    for (const [alias, target] of Object.entries(config.dictionary ?? {})) if (target === name) delete config.dictionary[alias]
    config.deletedItems = [name, ...(config.deletedItems ?? []).filter(n => n !== name)].slice(0, DELETED_CAP)
    _save()
    return true
  }
  /**
   * そのセッションの最中に手で足した品目を外す（セッションを破棄したとき・User決定 2026-10-27）。
   * 破棄は24時間なら元に戻せるので、戻すための中身を返す。「削除した品目」には入れない（次の取込で訊かない）。
   */
  function removeItemsAddedIn(sessionId) {
    if (!sessionId) return []
    const names = Object.entries(config.itemAdded ?? {}).filter(([n, v]) => v?.session === sessionId && config.order.includes(n)).map(([n]) => n)
    const out = names.map(n => ({
      name: n, added: config.itemAdded[n], unit: config.units[n] ?? null, price: config.prices[n] ?? null,
      category: config.categories[n] ?? null, code: config.codes[n] ?? null, lot: config.lotSizes[n] ?? null,
      image: config.images[n] ?? null, tagsA: config.tagsA[n] ?? null, tagsB: config.tagsB[n] ?? null, tagsR: config.tagsR[n] ?? null,
    }))
    for (const n of names) {
      removeConfigItem(n)
      config.deletedItems = config.deletedItems.filter(x => x !== n)
    }
    if (names.length) _save()
    return out
  }
  /** removeItemsAddedIn で外した品目を戻す（破棄を元に戻したとき） */
  function restoreAddedItems(list) {
    let n = 0
    for (const r of list ?? []) {
      if (!r?.name || config.order.includes(r.name)) continue
      if (!addItem(r.name, r.price, r.category, r.unit, r.code)) continue
      if (r.lot != null) config.lotSizes[r.name] = r.lot
      if (r.image) config.images[r.name] = r.image
      if (r.tagsA) config.tagsA[r.name] = r.tagsA
      if (r.tagsB) config.tagsB[r.name] = r.tagsB
      if (r.tagsR) config.tagsR[r.name] = r.tagsR
      if (r.added) config.itemAdded[r.name] = r.added
      n++
    }
    if (n) _save()
    return n
  }


  /**
   * 任意CSVをフィールドマッピング指定でインポート
   * mapping = { name, unit, price, category, code, lotSize, prevMonth, axisA, axisB }
   *   — 各フィールドの列インデックス（null=使用しない）
   * loadFromCSV と同じく既定は「追加・更新」。
   */
  function loadFromCSVMapped(csvText, mapping, opts = {}) {
    return applyImportPlan(planMappedImport(csvText, mapping, opts))
  }

  /** loadFromCSVMapped の取込計画（config は変更しない） */
  function planMappedImport(csvText, mapping, opts = {}) {
    const { mode = IMPORT_MODE_MERGE, aliasPolicy, hasHeader, headerRow, headerNamed,
            keepMeta = false, splitByCode = false, restoreDeleted = false } = opts
    const parsed = parseMappedCSV(csvText, mapping, {
      keepMeta, splitByCode,
      ...(hasHeader   !== undefined ? { hasHeader }   : {}),
      ...(headerRow   !== undefined ? { headerRow }   : {}),
      ...(headerNamed !== undefined ? { headerNamed } : {}),
    })
    return buildImportPlan(parsed, config, _planOptions(mode, aliasPolicy, restoreDeleted))
  }

  /** loadFromCSVMapped の取込前プレビュー（件数と差分だけ必要な呼び出し元向け） */
  function previewMappedImport(csvText, mapping, opts = {}) {
    return planMappedImport(csvText, mapping, opts).summary
  }

  /** プレビューで見せた計画をそのまま適用する（唯一の書き換え地点） */
  function applyImportPlan(plan) {
    return _applyImportPlan(plan)
  }

  /**
   * 直前の取込を取り消して、取込前の品目マスタへ戻す。1回だけ・メモリ上のみ。
   * 取り消せる状態かは importUndoAvailable で判定する。
   */
  function undoLastImport() {
    if (!_importBackup) return false
    const snap = _importBackup
    _assignConfigData(snap)
    config.manualItems = snap.manualItems ?? []
    _validateLearnedAliases(config.order)
    _save()   // 退避はここで失効する（取り消しは1回だけ）
    return true
  }

  const itemCount         = computed(() => config.order.length)
  // 品目の設定が保存できる量のどれだけか（CAP-001 段1）。7割を超えたら画面で知らせる
  const configSize        = computed(() => {
    const ratio = configRatio(_configBlobBytes.value, _configBytes.value)
    return { bytes: _configBytes.value, percent: Math.round(ratio * 100), warn: ratio >= CONFIG_WARN_RATIO }
  })
  const learnedAliasCount = computed(() => Object.keys(learnedAliases).length)

  // ── 手動非表示 ────────────────────────────────────────────────────────────────
  const hiddenSet = computed(() => new Set(config.hiddenItems))
  // 非表示を除いた実効品目数（ホーム進捗の分母用）
  const activeItemCount = computed(() => config.order.reduce((n, i) => n + (hiddenSet.value.has(i) ? 0 : 1), 0))

  function hideItem(name, auto = false) {
    if (!name) return
    if (!config.hiddenItems.includes(name)) config.hiddenItems.push(name)
    if (auto) { if (!config.hiddenAuto.includes(name)) config.hiddenAuto.push(name) }
    else      { const j = config.hiddenAuto.indexOf(name); if (j >= 0) config.hiddenAuto.splice(j, 1) }
    // いつ隠したか。非表示は引き切った左スワイプで確認なしに決まるので、誤操作に
    // 気づいた人が一覧で「直前に隠したもの」から辿れるように時刻を残す。
    // 隠し直したときは新しい時刻で上書きする（一覧の先頭へ来る）。
    config.hiddenAt[name] = serverIso()
    delete config.hideCandidates[name]
    _save()
  }
  // まとめて隠す・戻す（保存は1回）
  function hideItems(names) {
    const now = serverIso()
    const hidden = new Set(config.hiddenItems)
    let n = 0
    for (const name of names ?? []) {
      if (!name) continue
      if (!hidden.has(name)) { config.hiddenItems.push(name); hidden.add(name) }
      const j = config.hiddenAuto.indexOf(name); if (j >= 0) config.hiddenAuto.splice(j, 1)
      config.hiddenAt[name] = now; delete config.hideCandidates[name]; n++
    }
    if (n) _save()
    return n
  }
  function unhideItems(names) {
    const drop = new Set(names ?? [])
    if (!drop.size) return 0
    const before = config.hiddenItems.length + config.hiddenAuto.length
    config.hiddenItems = config.hiddenItems.filter(n => !drop.has(n))
    config.hiddenAuto = config.hiddenAuto.filter(n => !drop.has(n))
    for (const n of drop) delete config.hiddenAt[n]
    const changed = before - config.hiddenItems.length - config.hiddenAuto.length
    if (changed) _save()
    return changed
  }
  // 変更の記録から前の値へ戻す（「この変更を戻す」・services/changeUndo.js の計画）。保存は1回
  // fields: { units|prices|categories|codes|lotSizes|reorderPoints|replenishTargets: 前の値（null は外す） }
  function revertItemFields(name, fields = {}, hidden) {
    if (!config.order.includes(name)) return false
    const NUM = ['prices', 'reorderPoints', 'replenishTargets']
    for (const [k, v] of Object.entries(fields)) {
      if (!['units', 'categories', 'codes', 'lotSizes', ...NUM].includes(k)) continue
      if (!config[k] || typeof config[k] !== 'object') config[k] = {}
      const n = Number(v)
      if (v === null || v === undefined || v === '') delete config[k][name]
      else if (NUM.includes(k)) { if (Number.isFinite(n)) config[k][name] = n; else continue }
      else config[k][name] = k === 'lotSizes' ? String(v) : v
      if (k === 'categories') _placeItem(name)
    }
    if (hidden === true && !config.hiddenItems.includes(name)) { config.hiddenItems.push(name); config.hiddenAt[name] = serverIso() }
    if (hidden === false) {
      config.hiddenItems = config.hiddenItems.filter(n => n !== name)
      config.hiddenAuto = config.hiddenAuto.filter(n => n !== name)
      delete config.hiddenAt[name]
    }
    _save()
    return true
  }
  // ── 非表示の候補（D-067）──
  const hideCandidateCount = computed(() => config.order.reduce((n, i) => n + (config.hideCandidates[i] && !hiddenSet.value.has(i) ? 1 : 0), 0))
  function markHideCandidate(name, by = '') {
    if (!config.order.includes(name) || config.hideCandidates[name]) return false
    config.hideCandidates[name] = { by, at: serverIso() }
    _save()
    return true
  }
  function unmarkHideCandidates(names) {
    let n = 0
    for (const name of names ?? []) if (config.hideCandidates[name]) { delete config.hideCandidates[name]; n++ }
    if (n) _save()
    return n
  }
  function unhideItem(name) {
    const i = config.hiddenItems.indexOf(name)
    const j = config.hiddenAuto.indexOf(name)
    if (i < 0 && j < 0) return
    if (i >= 0) config.hiddenItems.splice(i, 1)
    if (j >= 0) config.hiddenAuto.splice(j, 1)
    delete config.hiddenAt[name]
    _save()
  }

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
