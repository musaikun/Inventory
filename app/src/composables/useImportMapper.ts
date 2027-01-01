/**
 * 品目リストの列指定（`ImportMapper`）の中身。問いの順番・見出しの見当・列と項目の対応・
 * レシピの当て方・プレビューへ渡す品目・取込で渡す読み方を持つ。画面は見せ方だけを持つ。
 *
 * 問いは1つずつ・順番を固定して訊く（ファイルの形で問いの形を変えない）。
 */
import { ref, computed, reactive, watch } from 'vue'
import { tokenizeCSV, readNumericCell } from '../utils/csvParse.js'
import { headerMatches, isMetaName } from '../utils/importText.js'
import {
  fingerprintTable, matchRecipe, applyRecipeColumns,
  type ImportRecipe, type RecipeFingerprint,
} from './importRecipes.js'
import type { PreviewRow } from '../components/ImportBuildPreview.vue'

/** 列に当てる項目 */
export interface MapField {
  key: string
  label: string
  required?: boolean
  color: string
  weak: string
  hints: string[]
}

/** いま訊いている問い（null = 全部答えた） */
export type MapQuestion =
  | { kind: 'headerRow' }
  | { kind: 'firstItem' }
  | { kind: 'field', field: MapField }

/** 保存できる形の「読み方」。取込のあと、名前を付けてレシピにできる */
export type MapperRecipeShape = {
  kind: 'table'
  fp: Required<Omit<RecipeFingerprint, 'x'>>
  headerRow: number
  headerNamed: boolean
  columns: { field: string, col: number, head: string }[]
}

/** 取り込むときに渡すもの */
export type ImportMapperResult = {
  mapping: Record<string, number | null>
  csvText: string
  headerRow: number
  headerNamed: boolean
  recipeShape: MapperRecipeShape
  matchedRecipe: ImportRecipe | null
}

export interface ImportMapperProps {
  csvText: string
  axisNames?: readonly string[]
}

/** 状態と、使う他の composable */
function _importMapperSetupA(props: ImportMapperProps, emitImported: (r: ImportMapperResult) => void) {
  const { rows: records, error: parseError } = tokenizeCSV(props.csvText)

  const FIELDS = computed((): MapField[] => [
    { key: 'name',      label: '品目名',   required: true, color: '#0e7490', weak: '#ecfeff',
      hints: ['品目名', '商品名', '品名', '名称', 'name', 'item', 'product'] },
    { key: 'unit',      label: '単位',     color: '#7c3aed', weak: '#f5f3ff', hints: ['単位', 'unit'] },
    { key: 'price',     label: '単価',     color: '#059669', weak: '#ecfdf5',
      hints: ['単価', '価格', '金額', '原価', 'price', 'cost'] },
    { key: 'category',  label: '分類', color: '#d97706', weak: '#fffbeb',
      hints: ['カテゴリ', '分類', '種別', 'ジャンル', 'category'] },
    { key: 'code',      label: '商品コード', color: '#0891b2', weak: '#ecfeff',
      hints: ['商品コード', 'コード', 'jan', 'ean', '品番', 'code'] },
    { key: 'lotSize',   label: '入数',     color: '#4b5563', weak: '#f6fafb',
      hints: ['入数', '入り数', 'ロット', 'lot', 'pack'] },
    // 規格（「50入×10袋」など）。ケース入数と間の単位の候補を読み、確認画面で人が確かめる（D-050④）
    { key: 'spec',      label: '規格',     color: '#64748b', weak: '#f8fafc',
      hints: ['規格', '荷姿', '入数規格', '容量', 'spec'] },
    { key: 'prevMonth', label: '前月実績', color: '#9333ea', weak: '#faf5ff',
      hints: ['前月実績', '前月', '先月', 'prev'] },
    { key: 'axisA',     label: props.axisNames?.[0] || '並び替え①（場所など）', color: '#db2777', weak: '#fdf2f8',
      hints: [props.axisNames?.[0], '保管場所', '場所', 'ロケーション', '棚', 'location'].filter((h): h is string => !!h) },
    { key: 'axisB',     label: props.axisNames?.[1] || '並び替え②（仕入先など）', color: '#0d9488', weak: '#f0fdfa',
      hints: [props.axisNames?.[1], '仕入先', '業者', '取引先', 'supplier', 'vendor'].filter((h): h is string => !!h) },
  ])
  const fieldOf = (k: string): MapField | undefined => FIELDS.value.find(f => f.key === k)

  // ── 状態 ────────────────────────────────────────────────────
  // headerRow  … データが始まる直前の行（records の位置）。-1 = 1行目からデータ
  // headerNamed… その行を列名として使うか
  const headerRow   = ref<number | null>(null)      // null = まだ答えていない（推測で埋めない）
  const headerNamed = ref(false)
  const mapping     = reactive<Record<string, number | null>>({})
  const manual      = reactive<Record<string, boolean>>({})   // 手で置いた対応（見出しの解釈が変わっても残す）
  const pickCol     = ref<number | null>(null)      // いま項目を選ばせている列
  const replacing   = ref<string | null>(null)      // 「この項目に入れ直す」で待っている項目
  const recipe      = ref<ImportRecipe | null>(null)      // 当たった保存済みレシピ
  const previewOpen = ref(false)
  const previewMode = ref<'build' | 'stay'>('build')   // 'build' 組み上がり（自動で閉じる）/ 'stay' 居座る

  const colCount = computed(() => records.reduce((n, r) => Math.max(n, r.cols.length), 0))
  const headerCols = computed((): readonly string[] =>
    headerNamed.value && headerRow.value !== null && headerRow.value >= 0 ? (records[headerRow.value]?.cols ?? []) : [])
  const headerName = (i: number): string => (headerCols.value[i] ?? '').trim() || `列${i + 1}`
  const dataRows = computed(() => records.slice((headerRow.value ?? -1) + 1))
  const has = (k: string): boolean => mapping[k] !== null && mapping[k] !== undefined

  // ── レシピ（保存した読み方）─────────────────────────────────
  // 同じ帳票は毎月同じ形で来る。2回目以降に答えることは本来1つも無い。
  const fpNoHead = computed(() => fingerprintTable(records, -1))
  // 納品・過去の棚卸のために保存した読み方は、同じ形の表でも品目リストには当てない
  const itemsRecipe = (fp: RecipeFingerprint): ImportRecipe | null => {
    const hit = matchRecipe(fp)
    return hit && (hit.for ?? 'items') === 'items' ? hit : null
  }
  // ── 問いの機械 ──────────────────────────────────────────────
  // 順番は固定。ファイルの形で問いの形を変えない。
  const question = computed((): MapQuestion | null => {
    if (parseError) return null
    if (headerRow.value === null) return { kind: 'headerRow' }
    if (headerRow.value === -1 && !has('name')) return { kind: 'firstItem' }
    const miss = FIELDS.value.find(f => f.required && !has(f.key))
    return miss ? { kind: 'field', field: miss } : null
  })

  const SCAN_ROWS = 14
  return {
    props, emitImported, records, parseError, FIELDS, fieldOf, headerRow, headerNamed, mapping, manual, pickCol, replacing, recipe,
    previewOpen, previewMode, colCount, headerCols, headerName, dataRows, has, fpNoHead, itemsRecipe, question, SCAN_ROWS,
  }
}

function _importMapperSetupB(prev: ReturnType<typeof _importMapperSetupA>) {
  const { records, parseError, FIELDS, mapping, colCount, dataRows, has, question, SCAN_ROWS } = prev
  /** 見出しらしい行の見当。**印を付けるためだけに使い、選択値にはしない。** */
  const headerGuess = computed(() => {
    const WORDS = ['品目', '商品', '品名', '名称', '単位', '単価', '価格', '金額', '分類',
                   'カテゴリ', 'コード', '入数', '前月', 'name', 'item', 'unit', 'price', 'code']
    for (let i = 0; i < Math.min(SCAN_ROWS, records.length); i++) {
      const filled = (records[i]?.cols ?? []).map(c => String(c ?? '').trim()).filter(Boolean)
      if (filled.length < 2) continue
      if (filled.every(c => /^[-0-9.,¥￥]+$/.test(c))) continue
      if (filled.filter(c => headerMatches(c, WORDS)).length >= 2) return i
    }
    return -1
  })

  /**
   * 見出しの行の問いで、いま選んでいる行。
   *
   * 以前はタップした瞬間に決まって次へ進んでいた。速いが、**どこを選んだのかを見る間が
   * 無い**うえ、見当（「これ？」）が付いているのを選択済みと取り違える。枚数の問いと
   * 同じく「押す＝選ぶ、進む＝ボタン」に分ける。見当があれば選択済みで始める。
   */
  const headerPick = ref<number | null>(headerGuess.value >= 0 ? headerGuess.value : null)
  // ── マッピング面 ────────────────────────────────────────────
  const byCol = computed(() => {
    const m: Record<number, MapField | undefined> = {}
    for (const f of FIELDS.value) {
      const c = mapping[f.key]
      if (c !== null && c !== undefined) m[c] = f
    }
    return m
  })
  const openFields = computed(() => FIELDS.value.filter(f => !has(f.key)))
  const unusedCount = computed(() =>
    Array.from({ length: colCount.value }, (_, i) => i).filter(i => !byCol.value[i]).length)

  // ── 組み上がるプレビュー ────────────────────────────────────
  const filledKey = ref<string | null>(null)
  // ── 実行 ────────────────────────────────────────────────────
  const canImport = computed(() => !parseError && !question.value && has('name'))
  // 表示する行数。縦にもスクロールできるので、足りないより多めに出す
  const PEEK_N = 14
  const MAP_ROWS = 40
  const peekRows = computed(() => records.slice(0, PEEK_N))
  const mapRows  = computed(() => dataRows.value.slice(0, MAP_ROWS))
  const cellText = (cols: readonly unknown[] | undefined, i: number): string => String(cols?.[i] ?? '').trim()

  /**
   * プレビューに渡す品目。取込本体と同じ判断（品目に見えない行は外す・
   * 読めない数値はその欄だけ空にする）で作らないと、見せているものが嘘になる。
   */
  const PV_MAX = 60
  return {
    ...prev, headerGuess, headerPick, byCol, openFields, unusedCount, filledKey, canImport, PEEK_N, MAP_ROWS, peekRows, mapRows, cellText,
    PV_MAX,
  }
}

function _importMapperSetupC(prev: ReturnType<typeof _importMapperSetupB>) {
  const { FIELDS, mapping, dataRows, cellText, PV_MAX } = prev
  const previewRows = computed(() => {
    const list: PreviewRow[] = []
    let total = 0
    const nameCol = mapping.name
    if (nameCol === null || nameCol === undefined) return { list, total }
    for (const r of dataRows.value) {
      const name = cellText(r.cols, nameCol)
      if (!name || isMetaName(name)) continue
      total++
      if (list.length >= PV_MAX) continue
      const row: PreviewRow = { name }
      for (const f of FIELDS.value) {
        const col = mapping[f.key]
        if (f.key === 'name' || col === null || col === undefined) continue
        const v = cellText(r.cols, col)
        if (f.key === 'price') {
          const n = readNumericCell(v, {})
          row.price = 'value' in n ? `¥${n.value.toLocaleString()}` : ''
        } else row[f.key] = v
      }
      list.push(row)
    }
    return { list, total }
  })
  const rowGuess = computed(() => previewRows.value.total)
  return { ...prev, previewRows, rowGuess }
}
function _importMapperSetup(...args: Parameters<typeof _importMapperSetupA>) {
  return _importMapperSetupC(_importMapperSetupB(_importMapperSetupA(...args)))
}
type ImportMapperAx = ReturnType<typeof _importMapperSetup>

/** 見出しの名前から列を当てる。**見出しがあると分かっているときだけ**使う。 */
function autoDetect(ax: ImportMapperAx): void {
  for (const f of ax.FIELDS.value) {
    if (ax.manual[f.key]) continue          // 手で置いたものは上書きしない
    let hit: number | null = null
    ax.headerCols.value.forEach((h, i) => {
      if (hit === null && headerMatches(h, f.hints)) hit = i
    })
    ax.mapping[f.key] = hit
  }
}

function tryRecipe(ax: ImportMapperAx): void {
  if (ax.parseError || !ax.records.length) return
  // 見出しのある形／無い形の両方で照合する（どちらで保存したかは人が覚えていない）
  for (let r = 0; r < Math.min(ax.records.length, 12); r++) {
    const hit = ax.itemsRecipe(fingerprintTable(ax.records, r))
    if (hit) { applyRecipe(ax, hit, r); return }
  }
  const hit = ax.itemsRecipe(ax.fpNoHead.value)
  if (hit) applyRecipe(ax, hit, -1)
}

function applyRecipe(ax: ImportMapperAx, rec: ImportRecipe, row: number): void {
  ax.recipe.value       = rec
  ax.headerRow.value    = typeof rec.headerRow === 'number' ? rec.headerRow : row
  ax.headerNamed.value  = typeof rec.headerNamed === 'boolean' ? rec.headerNamed : (row >= 0)
  const cols = applyRecipeColumns(rec, ax.headerCols.value)
  for (const f of ax.FIELDS.value) { ax.mapping[f.key] = null; ax.manual[f.key] = false }
  for (const [k, i] of Object.entries(cols)) { ax.mapping[k] = i; ax.manual[k] = true }
  openBuild(ax)
}

/** 当たったレシピが違ったとき、その場で外していつもの問いに戻る */
function dropRecipe(ax: ImportMapperAx): void {
  ax.recipe.value = null
  ax.headerPick.value = ax.headerGuess.value >= 0 ? ax.headerGuess.value : null
  ax.headerRow.value = null
  ax.headerNamed.value = false
  for (const f of ax.FIELDS.value) { ax.mapping[f.key] = null; ax.manual[f.key] = false }
  ax.previewOpen.value = false
}

function tapHeaderRow(ax: ImportMapperAx, i: number): void { ax.headerPick.value = ax.headerPick.value === i ? null : i }

/** 選んでいなければ「見出しの行なし」として進む。何も選ばせないまま止めない */
function goHeaderRow(ax: ImportMapperAx): void {
  if (ax.headerPick.value === null) chooseNoHeader(ax)
  else chooseHeaderRow(ax, ax.headerPick.value)
}

function chooseHeaderRow(ax: ImportMapperAx, i: number): void {
  ax.headerRow.value = i
  ax.headerNamed.value = true
  autoDetect(ax)
  if (ax.has('name')) openBuild(ax)
}

function chooseNoHeader(ax: ImportMapperAx): void {
  ax.headerRow.value = -1
  ax.headerNamed.value = false
  for (const f of ax.FIELDS.value) if (!ax.manual[f.key]) ax.mapping[f.key] = null
}

/** 見出しの無いファイル。1つのセルで「品目名の列」と「データの開始行」が同時に決まる */
function chooseFirstItem(ax: ImportMapperAx, rowIdx: number, colIdx: number): void {
  ax.headerRow.value = rowIdx - 1
  ax.headerNamed.value = false
  ax.mapping.name = colIdx
  ax.manual.name = true
  openBuild(ax)
}

/**
 * 問いの面でセルを押したとき。
 * 「見出しの行」を訊いているあいだは**セルでは何もしない** ── 行そのものが答えなので、
 * ここで stopPropagation すると行のタップが届かなくなる（セルは行を覆っている）。
 */
function onPeekCell(ax: ImportMapperAx, ri: number, ci: number, ev: Event): void {
  const q = ax.question.value
  if (!q || q.kind === 'headerRow') return
  ev.stopPropagation()
  if (q.kind === 'firstItem') chooseFirstItem(ax, ri, ci)
  else assign(ax, q.field.key, ci)
}

function backToHeaderRow(ax: ImportMapperAx): void {
  // いま読んでいる行を選択済みにして戻る（戻った先で「どこだったか」を探させない）
  ax.headerPick.value = ax.headerRow.value !== null && ax.headerRow.value >= 0 ? ax.headerRow.value : null
  ax.headerRow.value = null
  ax.headerNamed.value = false
  for (const f of ax.FIELDS.value) { ax.mapping[f.key] = null; ax.manual[f.key] = false }
}

function tapColumn(ax: ImportMapperAx, i: number): void {
  // 「この項目に入れ直す」で待っているときは、押した列をそこへ入れる
  if (ax.replacing.value) {
    assign(ax, ax.replacing.value, i)
    ax.replacing.value = null
    return
  }
  ax.pickCol.value = ax.pickCol.value === i ? null : i
}

function assign(ax: ImportMapperAx, fieldKey: string, colIdx: number): void {
  // 同じ列を2つの項目へ同時に割り当てない（元の select と同じ制約）
  for (const f of ax.FIELDS.value) if (f.key !== fieldKey && ax.mapping[f.key] === colIdx) {
    ax.mapping[f.key] = null; ax.manual[f.key] = false
  }
  ax.mapping[fieldKey] = colIdx
  ax.manual[fieldKey] = true
  ax.pickCol.value = null
  openBuild(ax, fieldKey)
}

function unassign(ax: ImportMapperAx, fieldKey: string): void {
  ax.mapping[fieldKey] = null
  ax.manual[fieldKey] = false
  ax.pickCol.value = null
}

function pickForField(ax: ImportMapperAx, key: string): void {
  ax.replacing.value = ax.replacing.value === key ? null : key
  ax.pickCol.value = null
}

function openBuild(ax: ImportMapperAx, key: string | null = null): void {
  ax.filledKey.value = key
  ax.previewMode.value = 'build'
  ax.previewOpen.value = true
}

function openStay(ax: ImportMapperAx): void {
  ax.filledKey.value = null
  ax.previewMode.value = 'stay'
  ax.previewOpen.value = true
}

function onImport(ax: ImportMapperAx): void {
  const row = ax.headerRow.value
  if (!ax.canImport.value || row === null) return
  ax.emitImported({
    mapping: { ...ax.mapping },
    csvText: ax.props.csvText,
    headerRow: row,
    headerNamed: ax.headerNamed.value,
    // 保存できる形の「読み方」。取込のあと、名前を付けてレシピにできる
    recipeShape: {
      kind: 'table',
      fp: fingerprintTable(ax.records, ax.headerNamed.value ? row : -1),
      headerRow: row,
      headerNamed: ax.headerNamed.value,
      columns: ax.FIELDS.value.flatMap(f => {
        const col = ax.mapping[f.key]
        if (col === null || col === undefined) return []
        return [{ field: f.key, col, head: ax.headerNamed.value ? (ax.headerCols.value[col] ?? '') : '' }]
      }),
    },
    matchedRecipe: ax.recipe.value,
  })
}

export function useImportMapper(...args: Parameters<typeof _importMapperSetup>) {
  const ax = _importMapperSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: ImportMapperAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  watch(ax.headerRow, () => { if (ax.headerNamed.value) autoDetect(ax) })
  // 照合は宣言が全部そろってから（組み上がりプレビューまで開くので）
  tryRecipe(ax)
  return {
    records: ax.records, parseError: ax.parseError, FIELDS: ax.FIELDS, fieldOf: ax.fieldOf, headerRow: ax.headerRow,
    headerNamed: ax.headerNamed, pickCol: ax.pickCol, replacing: ax.replacing, recipe: ax.recipe, previewOpen: ax.previewOpen,
    previewMode: ax.previewMode, filledKey: ax.filledKey, colCount: ax.colCount, headerName: ax.headerName, question: ax.question,
    headerGuess: ax.headerGuess, headerPick: ax.headerPick, byCol: ax.byCol, openFields: ax.openFields, unusedCount: ax.unusedCount,
    canImport: ax.canImport, peekRows: ax.peekRows, mapRows: ax.mapRows, cellText: ax.cellText, previewRows: ax.previewRows,
    rowGuess: ax.rowGuess, dropRecipe: bind(dropRecipe), tapHeaderRow: bind(tapHeaderRow), goHeaderRow: bind(goHeaderRow),
    onPeekCell: bind(onPeekCell), backToHeaderRow: bind(backToHeaderRow), tapColumn: bind(tapColumn), assign: bind(assign),
    unassign: bind(unassign), pickForField: bind(pickForField), openStay: bind(openStay), onImport: bind(onImport),
  }
}
