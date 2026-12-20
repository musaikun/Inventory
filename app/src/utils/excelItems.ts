// Excel から品目を読む（自分で作ったテンプレートと、業者の帳票）。usePdfImporter から分けた（REF-001）
// シートは Web Worker が行×セルの配列にして返す（parseSpreadsheetInWorker）。セルの中身は何でもありうるので unknown で受ける
import { parseSpreadsheetInWorker } from './spreadsheetWorkerClient.js'
import { isCjk } from './pdfRotatedSheet.js'

type Row = readonly unknown[]
type Sheet = readonly Row[]

/** 業者の帳票から読んだ1品目 */
export interface VendorItem {
  name: string
  unit: string
  category: string
  code: string
  packQty: string
  prevMonth: string
}

/** テンプレート（品目名,単位,単価,カテゴリ,エイリアス,商品コード,カテゴリコード,前月実績,入数）から読んだ1品目 */
export interface TemplateItem extends VendorItem {
  price: string
  aliases: string[]
  categoryCode: string
}

const cell = (row: Row, i: number): string => String(row[i] ?? '')
const trimmed = (row: Row, i: number): string => cell(row, i).trim()

// worker の返す値は配列の配列のはず。違う形は空として扱う（前は例外）
const asArray = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : [])
const asSheet = (v: unknown): Sheet => asArray(v).map(asArray)

// ── カテゴリ検出（「分類」を含むトークンの右側にある日本語テキスト）────────
function findCategory(tokens: readonly string[]): string {
  for (let i = 0; i < tokens.length; i++) {
    if (String(tokens[i]).includes('分類')) {
      for (let j = i + 1; j <= Math.min(i + 6, tokens.length - 1); j++) {
        const v = String(tokens[j]).trim()
        if (v && isCjk(v) && !/^\d+$/.test(v)) return v
      }
    }
  }
  return ''
}

interface ExtraCols {
  codeL: number | null; packL: number | null; prevL: number | null
  codeR: number | null; packR: number | null; prevR: number | null
}

// ── Excelヘッダー行から追加列のインデックスを検出（商品名列は固定） ─────────
// nameL=3, unitL=5, nameR=11, unitR=15 は既知固定値として維持し、
// 商品コード・入数・前月実績のみ動的に検出する
function detectExtraExcelCols(rows: Sheet): ExtraCols {
  const NAME_L = 3
  const NAME_R = 11
  for (const row of rows) {
    const strs = row.map((c) => String(c ?? '').trim())
    if (strs[NAME_L] !== '商品名') continue

    const findIn = (arr: readonly string[], baseOffset: number, names: readonly string[]): number | null => {
      const i = arr.findIndex((s) => names.includes(s))
      return i >= 0 ? baseOffset + i : null
    }

    const leftStrs  = strs.slice(0, NAME_R)
    const rightStrs = strs.slice(NAME_R)

    return {
      codeL: findIn(leftStrs,  0,      ['商品コード', '商品ｺｰﾄﾞ']),
      packL: findIn(leftStrs,  0,      ['入数']),
      prevL: findIn(leftStrs,  0,      ['前月実績']),
      codeR: findIn(rightStrs, NAME_R, ['商品コード', '商品ｺｰﾄﾞ']),
      packR: findIn(rightStrs, NAME_R, ['入数']),
      prevR: findIn(rightStrs, NAME_R, ['前月実績']),
    }
  }
  // ヘッダー行が見つからない場合は全て null（追加フィールドは空）
  return { codeL: null, packL: null, prevL: null, codeR: null, packR: null, prevR: null }
}

// ── 業者の帳票の1シート ──────────────────────────────────────────────────────
function parseExcelSheet(rows: Sheet): VendorItem[] {
  let category = ''
  const items: VendorItem[] = []
  const extra  = detectExtraExcelCols(rows)
  const xcol   = (row: Row, idx: number | null): string => idx != null ? trimmed(row, idx) : ''

  for (const row of rows) {
    if (!category) {
      const cat = findCategory(row.map((c) => String(c ?? '')))
      if (cat) category = cat
    }

    const rowNum = parseInt(trimmed(row, 0), 10)
    if (isNaN(rowNum) || rowNum < 1 || rowNum > 60) continue

    const nameL = trimmed(row, 3)
    const unitL = trimmed(row, 5)
    if (nameL) items.push({
      name: nameL, unit: unitL, category,
      code:      xcol(row, extra.codeL),
      packQty:   xcol(row, extra.packL),
      prevMonth: xcol(row, extra.prevL),
    })

    const nameR = trimmed(row, 11)
    const unitR = trimmed(row, 15)
    if (nameR) items.push({
      name: nameR, unit: unitR, category,
      code:      xcol(row, extra.codeR),
      packQty:   xcol(row, extra.packR),
      prevMonth: xcol(row, extra.prevR),
    })
  }

  return items
}

// ユーザー作成テンプレート（9列・1行目が「品目名」ヘッダー）かを判定
function isTemplateRows(rows: Sheet): boolean {
  const first = rows.find((r) => r.some((c) => String(c ?? '').trim() !== ''))
  return !!first && trimmed(first, 0) === '品目名'
}

// テンプレート行をそのまま品目に変換（列順は exportConfigCSV / itemsToConfigCSV と一致）
function parseTemplateRows(rows: Sheet): TemplateItem[] {
  const items: TemplateItem[] = []
  for (const row of rows) {
    const name = trimmed(row, 0)
    if (!name || name === '品目名') continue
    const aliasStr = trimmed(row, 4)
    items.push({
      name,
      unit:         trimmed(row, 1),
      price:        trimmed(row, 2),
      category:     trimmed(row, 3),
      aliases:      aliasStr ? aliasStr.split(/[,、，]/).map((s) => s.trim()).filter(Boolean) : [],
      code:         trimmed(row, 5),
      categoryCode: trimmed(row, 6),
      prevMonth:    trimmed(row, 7),
      packQty:      trimmed(row, 8),
    })
  }
  return items
}

/** Excel（先頭シート）を CSV テキストに変換する。列指定インポート・棚卸結果復元で流用 */
export async function excelToCsv(arrayBuffer: ArrayBuffer): Promise<string> {
  const csv: unknown = await parseSpreadsheetInWorker(arrayBuffer, 'csv')
  return String(csv ?? '')
}

/** Excel から品目を読む。1枚目の最初の行が「品目名」ならテンプレート、そうでなければ業者の帳票 */
export async function parseExcelFile(arrayBuffer: ArrayBuffer): Promise<Array<VendorItem | TemplateItem>> {
  const items: Array<VendorItem | TemplateItem> = []
  const raw: unknown = await parseSpreadsheetInWorker(arrayBuffer, 'rows')
  const allRows = asArray(raw).map(asSheet)
  const firstSheet = allRows[0]

  // ユーザー作成テンプレート（品目名ヘッダー）なら全シートを直接解析
  if (firstSheet && isTemplateRows(firstSheet)) {
    for (const rows of allRows) items.push(...parseTemplateRows(rows))
    return items
  }

  // 従来の業者フォーマット
  if (allRows.length > 1) {
    for (const rows of allRows) items.push(...parseExcelSheet(rows))
  } else {
    let block: Row[] = []
    for (const row of firstSheet ?? []) {
      if (trimmed(row, 0) === '業態名' && block.length > 0) {
        items.push(...parseExcelSheet(block))
        block = []
      }
      block.push(row)
    }
    if (block.length > 0) items.push(...parseExcelSheet(block))
  }

  return items
}
