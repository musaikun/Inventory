/**
 * 取込レシピ。同じ帳票は毎月同じ形で来るので、2回目以降に人が答えることは
 * 本来1つも無い。ここが崩れると、毎回ゼロから問いに答え直すことになる。
 */
import { describe, it, expect, beforeEach } from 'vitest'
import {
  listRecipes, saveRecipe, deleteRecipe, matchRecipe,
  fingerprintTable, fingerprintPdf, applyRecipeColumns, suggestRecipeName,
} from './importRecipes.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

const rows = (arr) => arr.map((cols, i) => ({ line: i + 1, cols }))
const HEAD = ['商品ｺｰﾄﾞ', '商品名', '分類', '単位', '仕入単価']
const FILE = rows([HEAD, ['12687', 'サラダ用カップ', '資材', '個', '20']])

beforeEach(() => localStorage.clear())

describe('表の指紋', () => {
  it('見出しの名前の集合で当てる（字形の違いは吸収する）', () => {
    const fp = fingerprintTable(FILE, 0)
    saveRecipe({ name: '仕入先マスタ', kind: 'table', fp, columns: [] })
    // 来月の同じ帳票（中身は違う・見出しは同じ）
    const next = rows([['商品コード', '商品名', '分類', '単位', '仕入単価'],
                       ['99', 'コーヒー豆', '飲料', 'kg', '1800']])
    expect(matchRecipe(fingerprintTable(next, 0))?.name).toBe('仕入先マスタ')
  })

  it('列数が違うファイルには当たらない', () => {
    saveRecipe({ name: 'A', kind: 'table', fp: fingerprintTable(FILE, 0), columns: [] })
    const other = rows([['日付', '品名', '数量'], ['2026-08-01', 'トマト', '3']])
    expect(matchRecipe(fingerprintTable(other, 0))).toBeNull()
  })

  it('見出しの無いファイルは列の形（文字/数字/空）で当てる', () => {
    const noHead = rows([['豚バラ', 'kg', '1200'], ['鶏もも', 'kg', '980']])
    saveRecipe({ name: '発注書', kind: 'table', fp: fingerprintTable(noHead, -1), columns: [] })
    const next = rows([['キャベツ', '個', '280']])
    expect(matchRecipe(fingerprintTable(next, -1))?.name).toBe('発注書')
    // 形が違えば当たらない
    const shaped = rows([['1', '2', '3']])
    expect(matchRecipe(fingerprintTable(shaped, -1))).toBeNull()
  })
})

describe('列の当てはめ', () => {
  it('列が動いていても見出しの名前で追える', () => {
    // 保存時は 商品名=1 だったが、来月のファイルでは 商品名=2 に動いている
    const recipe = {
      name: 'x', kind: 'table', fp: fingerprintTable(FILE, 0),
      columns: [{ field: 'name', col: 1, head: '商品名' }, { field: 'price', col: 4, head: '仕入単価' }],
    }
    const moved = ['メモ', '商品ｺｰﾄﾞ', '商品名', '分類', '単位', '仕入単価']
    expect(applyRecipeColumns(recipe, moved)).toEqual({ name: 2, price: 5 })
  })

  it('見出しが無いファイルは列番号で当てる', () => {
    const recipe = { name: 'x', kind: 'table', columns: [{ field: 'name', col: 0, head: '' }] }
    expect(applyRecipeColumns(recipe, [])).toEqual({ name: 0 })
  })

  it('いまのファイルに無い列は落とす（存在しない列を指さない）', () => {
    const recipe = { name: 'x', kind: 'table', columns: [{ field: 'price', col: 9, head: '単価' }] }
    expect(applyRecipeColumns(recipe, ['品名', '単位'])).toEqual({})
  })
})

describe('保存・削除・名前', () => {
  it('同じ紙のレシピは置き換える（2枚あるとどちらが当たったか分からない）', () => {
    const fp = fingerprintTable(FILE, 0)
    saveRecipe({ name: '古い名前', kind: 'table', fp, columns: [] })
    saveRecipe({ name: '新しい名前', kind: 'table', fp, columns: [] })
    expect(listRecipes()).toHaveLength(1)
    expect(listRecipes()[0].name).toBe('新しい名前')
  })

  it('別の紙は増える。削除ができる', () => {
    const a = saveRecipe({ name: 'A', kind: 'table', fp: fingerprintTable(FILE, 0), columns: [] })
    const other = rows([['日付', '品名', '数量'], ['2026-08-01', 'トマト', '3']])
    saveRecipe({ name: 'B', kind: 'table', fp: fingerprintTable(other, 0), columns: [] })
    expect(listRecipes()).toHaveLength(2)
    deleteRecipe(a.id)
    expect(listRecipes().map(r => r.name)).toEqual(['B'])
  })

  it('ファイル名から名前の見当を作る（年月を落とす）', () => {
    expect(suggestRecipeName('仕入先マスタ_2026.csv')).toBe('仕入先マスタ')
    expect(suggestRecipeName('202708_棚卸記入表.pdf')).toBe('棚卸記入表')
    expect(suggestRecipeName('東西酒販.csv')).toBe('東西酒販')
  })
})

describe('PDFレシピ', () => {
  it('トークンのx座標で当てる（従来と同じ）', () => {
    const items = [{ text: '品名', x: 30, y: 750 }, { text: '単価', x: 155, y: 750 }]
    saveRecipe({ name: 'PDF', kind: 'pdf', fp: fingerprintPdf(items), columns: [], fromY: 750 })
    expect(matchRecipe(fingerprintPdf(items))?.name).toBe('PDF')
    expect(matchRecipe(fingerprintTable(FILE, 0))).toBeNull()   // 経路が違えば当たらない
  })

  it('旧 pdfProfiles に保存済みのレシピを引き継ぐ', () => {
    localStorage.setItem(STORAGE_KEYS.pdfProfiles, JSON.stringify([{
      id: 'pf_1', name: '東西酒販', createdAt: '2026-08-01T00:00:00.000Z',
      fingerprint: [32, 156],   // x=30,155 を4px粒度で丸めた値
      columns: [{ field: 'name', x: 30, extra: 1 }, { field: 'price', x: 155 }], fromY: 750,
    }]))
    const got = listRecipes()
    expect(got.map(r => r.name)).toEqual(['東西酒販'])
    expect(got[0].fp).toEqual({ kind: 'pdf', x: [32, 156] })
    // 列は field と x だけを引き継ぐ。読み始めの高さも
    expect(got[0].columns).toEqual([{ field: 'name', x: 30 }, { field: 'price', x: 155 }])
    expect(got[0].fromY).toBe(750)
    // 引き継いだレシピが、これまでどおり当たる
    const items = [{ text: '品名', x: 30, y: 750 }, { text: '単価', x: 155, y: 750 }]
    expect(matchRecipe(fingerprintPdf(items))?.name).toBe('東西酒販')
  })
})

describe('保存先が壊れているとき', () => {
  it('配列でなければ、レシピは無いものとして扱う', () => {
    localStorage.setItem(STORAGE_KEYS.importRecipes, '{"a":1}')
    expect(listRecipes()).toEqual([])
  })

  it('旧 pdfProfiles が配列でなければ、引き継がない', () => {
    localStorage.setItem(STORAGE_KEYS.pdfProfiles, '{"a":1}')
    expect(listRecipes()).toEqual([])
  })
})

describe('指紋の作り方', () => {
  it('PDF は上から60個のトークンの x を、4px に丸めて小さい順に並べる', () => {
    const items = [{ x: 200, y: 900 }, { x: 31, y: 800 }, { x: 33, y: 800 }]
    for (let i = 0; i < 60; i++) items.push({ x: 999, y: 100 - i })   // 下のほうのトークン
    // 上の60個に入るのは 200・31・33 と 999 が57個。下の3個は落ちる
    expect(fingerprintPdf(items).x).toEqual([32, 200, 1000])
    expect(fingerprintPdf([{ x: 500, y: 1 }, { x: 9, y: 2 }]).x).toEqual([8, 500])
    // 61個目より下は見ない
    const many = Array.from({ length: 60 }, (_, i) => ({ x: 999, y: 1000 - i }))
    expect(fingerprintPdf([{ x: 31, y: 0 }, ...many]).x).toEqual([1000])
  })

  it('表の見出しは字形をそろえ、空の見出しは数えない', () => {
    const fp = fingerprintTable(rows([['商品ｺｰﾄﾞ', '', '単位']]), 0)
    expect(fp.head).toHaveLength(2)
    expect(fp.head).not.toContain('')
    expect(fp.cols).toBe(3)
  })

  it('見出しが同じでも列の数が違えば別の帳票', () => {
    saveRecipe({ name: 'A', kind: 'table', fp: fingerprintTable(rows([['品名', '単位']]), 0), columns: [] })
    expect(matchRecipe(fingerprintTable(rows([['品名', '単位', '']]), 0))).toBeNull()
  })

  it('見出しの無い表は、列の形が5つに3つ合うだけでは当てない（見出しより弱い根拠なので割り引く）', () => {
    saveRecipe({ name: 'A', kind: 'table', fp: fingerprintTable(rows([['豚', '1', '玉', '2', 'x']]), -1), columns: [] })
    expect(matchRecipe(fingerprintTable(rows([['豚', '1', '玉', '', '']]), -1))).toBeNull()
  })
})

describe('当て方の細部', () => {
  const items = [{ text: '品名', x: 30, y: 750 }, { text: '単価', x: 155, y: 750 }]

  it('同じだけ似ているレシピが2つあれば、先に保存した方を使う', () => {
    const list = [
      { id: 'a', name: '先', kind: 'pdf', fp: fingerprintPdf(items), columns: [] },
      { id: 'b', name: '後', kind: 'pdf', fp: fingerprintPdf(items), columns: [] },
    ]
    localStorage.setItem(STORAGE_KEYS.importRecipes, JSON.stringify(list))
    expect(matchRecipe(fingerprintPdf(items))?.name).toBe('先')
  })

  it('表の作り方を探すのは、作り方を持つレシピだけ・似ている度合いが足りなければ無し', async () => {
    const { matchPdfGridRecipe } = await import('./importRecipes.js')
    const fp = fingerprintPdf(items)
    localStorage.setItem(STORAGE_KEYS.importRecipes, JSON.stringify([{ id: 'a', name: '作り方なし', pdfFp: fp }]))
    expect(matchPdfGridRecipe(fp)).toBeNull()
    localStorage.setItem(STORAGE_KEYS.importRecipes, JSON.stringify([{ id: 'b', name: '別の紙', pdfFp: { kind: 'pdf', x: [32, 500, 600] }, grid: {} }]))
    expect(matchPdfGridRecipe(fp)).toBeNull()
    localStorage.setItem(STORAGE_KEYS.importRecipes, JSON.stringify([{ id: 'c', name: '同じ紙', pdfFp: fp, grid: { edges: [] } }]))
    expect(matchPdfGridRecipe(fp)?.name).toBe('同じ紙')
  })

  it('保存するとき、渡した id はそのまま使う', () => {
    expect(saveRecipe({ id: 'rc_keep', name: 'A', kind: 'pdf', fp: fingerprintPdf(items), columns: [] }).id).toBe('rc_keep')
  })

  it('ファイル名が年月だけなら、その名前のまま使う', () => {
    expect(suggestRecipeName('2026-04.csv')).toBe('2026-04')
    expect(suggestRecipeName('')).toBe('無題のレシピ')
  })
})

describe('保存して読み戻す', () => {
  it('列の対応（番号・見出しの名前）は保存先を通っても使える', () => {
    const fp = fingerprintTable(FILE, 0)
    saveRecipe({ name: 'A', kind: 'table', fp, columns: [{ field: 'name', col: 1, head: '商品名' }, { field: 'unit', col: 3 }] })
    const rec = matchRecipe(fp)
    // 列が1本ずれた来月のファイルでも、見出しの名前で追える。名前の無い列は番号で
    expect(applyRecipeColumns(rec, ['追加', '商品ｺｰﾄﾞ', '商品名', '分類', '単位', '仕入単価'])).toEqual({ name: 2, unit: 3 })
  })
})
