// 品目リスト全体の操作: CSV に書き出す・今の姿を取って戻す（練習モード）・空にする・サンプルを入れる・初期に掃除する。
// 状態は useConfig の品目リスト（config）。設定の読み書きと端末への保存は useConfig から受け取る（REF-001 で useConfig から移した）。
import {
  DICTIONARY as DEFAULT_DICT,
  INVENTORY_ORDER as DEFAULT_ORDER,
  ITEM_UNITS as DEFAULT_UNITS,
  SAMPLE_DICTIONARY,
  SAMPLE_ORDER,
  SAMPLE_UNITS,
} from '../config.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { toCSVRow } from '../utils/csvParse.js'
import type { ItemConfig } from './configTypes.js'

const CONFIG_KEY = STORAGE_KEYS.config

/** snapshotConfig で退避した品目リスト（保存した形と、手で足した品目・セットアップ済みか） */
export interface ConfigSnapshot {
  manualItems?: string[]
  isCustom?: boolean
}

export interface ListDeps {
  config: ItemConfig
  /** 保存・同期する品目リストの項目 */
  serialize: () => object
  /** 保存した形の品目リストを読み込む */
  assign: (src: unknown) => void
  /** 端末にだけ保存する（同期しない） */
  saveLocalOnly: () => void
}

/**
 * 棚卸品目 CSV エクスポート。
 *
 * セルの書き出しは utils/csvParse.js の toCSVRow に一本化する（フォーミュラ対策も込み）。
 * 以前は値を `"..."` で囲むだけだったので、`5" 皿` のように引用符を含む品目名・単位・
 * エイリアスを出力すると、読み戻したときにセルが割れて列がずれていた。
 */
function exportConfigCSV(ax: ListDeps): string {
  const a0 = ax.config.axisNames?.[0] || '軸1'
  const a1 = ax.config.axisNames?.[1] || '軸2'
  const rows = [toCSVRow(
    ['品目名', '単位', '単価', 'カテゴリ', 'エイリアス', '商品コード', '分類コード', '前月実績', '入数', a0, a1, '発注点'],
  )]
  ax.config.order.forEach(item => {
    const aliases = Object.entries(ax.config.dictionary)
      .filter(([, v]) => v === item)
      .map(([k]) => k)
    rows.push(toCSVRow([
      item,
      ax.config.units[item]      ?? '',
      ax.config.prices[item]     ?? '',
      ax.config.categories[item] ?? '',
      aliases.join(','),
      ax.config.codes[item]      ?? '',
      ax.config.categoryCodes[String(ax.config.categories[item])] ?? '',
      ax.config.prevMonths[item] ?? '',
      ax.config.lotSizes[item]   ?? '',
      (ax.config.tagsA[item] ?? []).join('|'),
      (ax.config.tagsB[item] ?? []).join('|'),
      ax.config.reorderPoints?.[item] ?? '',
    ], { formulaGuard: true }))
  })
  return rows.join('\r\n')
}

/** 現在の品目リストをディープコピーで退避する（練習モードの一時切替用） */
function snapshotConfig(ax: ListDeps): ConfigSnapshot {
  return JSON.parse(JSON.stringify({
    ...ax.serialize(),
    isCustom:    ax.config.isCustom,
    manualItems: ax.config.manualItems,
  }))
}

/** snapshotConfig で退避した品目リストを復元する */
function restoreConfigSnapshot(ax: ListDeps, snap: ConfigSnapshot | null | undefined): void {
  if (!snap) return
  ax.assign(snap)
  ax.config.manualItems   = snap.manualItems   ?? []
  ax.config.isCustom      = !!snap.isCustom
  if (snap.isCustom) ax.saveLocalOnly()
  else localStorage.removeItem(CONFIG_KEY)
}

/**
 * 空の品目リストで開始（棚卸しながら品目を追加／一括削除して再取込する用）。
 * 既定では振り分けのアーカイブを残し、同名品目を再登録すれば割り当てが復活する。
 * opts.resetAssignments=true で振り分けの記憶も消す。
 */
function setEmptyList(ax: ListDeps, opts: { resetAssignments?: boolean } = {}): void {
  ax.config.order         = []
  ax.config.units         = {}
  ax.config.prices        = {}
  ax.config.categories    = {}
  ax.config.codes         = {}
  ax.config.categoryCodes = {}
  ax.config.prevMonths    = {}
  ax.config.lotSizes      = {}
  ax.config.packs         = {}
  ax.config.reorderPoints = {}
  ax.config.replenishTargets = {}
  ax.config.images        = {}
  ax.config.dictionary    = {}
  ax.config.manualItems   = []
  ax.config.itemAdded     = {}
  // 軸（軸名・グループ定義）は店舗の永続設定。品目を空にしても消さない。
  ax.config.tagsA         = {}
  ax.config.tagsB         = {}
  ax.config.tagsR         = {}
  ax.config.routeMore     = []
  if (opts.resetAssignments === true) { ax.config.tagsArchiveA = {}; ax.config.tagsArchiveB = {}; ax.config.tagsArchiveR = {} }
  ax.config.hiddenItems   = []
  ax.config.hiddenAuto    = []
  ax.config.hiddenAt      = {}
  ax.config.hideCandidates = {}
  ax.config.importExcluded = null
  ax.config.isCustom      = true   // 意図的な空リスト（セットアップ完了扱い）
  ax.config.savedAt       = null
  localStorage.removeItem(CONFIG_KEY)
}

/** サンプルデータを読み込む（動作確認用） */
function loadSampleData(ax: ListDeps): void {
  ax.config.order         = [...SAMPLE_ORDER]
  ax.config.units         = { ...SAMPLE_UNITS }
  ax.config.prices        = {}
  ax.config.categories    = {}
  ax.config.codes         = {}
  ax.config.categoryCodes = {}
  ax.config.prevMonths    = {}
  ax.config.lotSizes      = {}
  ax.config.packs         = {}
  ax.config.reorderPoints = {}
  ax.config.replenishTargets = {}
  ax.config.images        = {}
  ax.config.dictionary    = { ...SAMPLE_DICTIONARY }
  // 軸（軸名・グループ定義）は店舗の永続設定。練習でも消さない（終了時に復元もされる）。
  ax.config.tagsA         = {}
  ax.config.tagsB         = {}
  ax.config.tagsR         = {}
  ax.config.routeMore     = []
  ax.config.hiddenItems   = []
  ax.config.hiddenAuto    = []
  ax.config.hiddenAt      = {}
  ax.config.hideCandidates = {}
  ax.config.isCustom      = false
  ax.config.savedAt       = null
  localStorage.removeItem(CONFIG_KEY)
}

/**
 * ローカルの品目リストを空（初期状態）に掃除する
 * ゲストのルーム参加/退出時専用 — ホストが正のため、退出端末にデータを残さない（流出対策）
 * ※「デフォルトに戻す」UIではない。ホストの正データを消す用途には絶対に使わないこと
 */
function clearConfig(ax: ListDeps): void {
  ax.assign({ order: [...DEFAULT_ORDER], units: { ...DEFAULT_UNITS }, dictionary: { ...DEFAULT_DICT }, itemAdded: {} })
  ax.config.manualItems = []
  ax.config.isCustom    = false
  ax.config.savedAt     = null
  localStorage.removeItem(CONFIG_KEY)
}

export function createListOps(deps: ListDeps) {
  const bind = <A extends unknown[], R>(f: (ax: ListDeps, ...a: A) => R) => (...a: A): R => f(deps, ...a)
  return {
    exportConfigCSV: bind(exportConfigCSV), snapshotConfig: bind(snapshotConfig), restoreConfigSnapshot: bind(restoreConfigSnapshot),
    setEmptyList: bind(setEmptyList), loadSampleData: bind(loadSampleData), clearConfig: bind(clearConfig),
  }
}
