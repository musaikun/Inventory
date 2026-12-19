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

export function createListOps({ config, serialize: _serializeConfigData, assign: _assignConfigData, saveLocalOnly: _saveLocalOnly }: ListDeps) {
  /**
   * 棚卸品目 CSV エクスポート。
   *
   * セルの書き出しは utils/csvParse.js の toCSVRow に一本化する（フォーミュラ対策も込み）。
   * 以前は値を `"..."` で囲むだけだったので、`5" 皿` のように引用符を含む品目名・単位・
   * エイリアスを出力すると、読み戻したときにセルが割れて列がずれていた。
   */
  function exportConfigCSV(): string {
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
        config.categoryCodes[String(config.categories[item])] ?? '',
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
  function snapshotConfig(): ConfigSnapshot {
    return JSON.parse(JSON.stringify({
      ..._serializeConfigData(),
      isCustom:    config.isCustom,
      manualItems: config.manualItems,
    }))
  }

  /** snapshotConfig で退避した品目リストを復元する */
  function restoreConfigSnapshot(snap: ConfigSnapshot | null | undefined): void {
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
  function setEmptyList(opts: { resetAssignments?: boolean } = {}): void {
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
  function loadSampleData(): void {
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
  function clearConfig(): void {
    _assignConfigData({ order: [...DEFAULT_ORDER], units: { ...DEFAULT_UNITS }, dictionary: { ...DEFAULT_DICT }, itemAdded: {} })
    config.manualItems = []
    config.isCustom    = false
    config.savedAt     = null
    localStorage.removeItem(CONFIG_KEY)
  }

  return { exportConfigCSV, snapshotConfig, restoreConfigSnapshot, setEmptyList, loadSampleData, clearConfig }
}
