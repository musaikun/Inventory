// 列指定画面（過去データ用）で、保存した読み方が当たったとき。
// 当たると画面が出なかった（recipe を宣言する前に当てていた）。手で日付を入れた読み方は
// 日付の列を持たないので、翌月の取込は必ずこの画面へ来て、当たって、白い画面になっていた。
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { STOCKTAKE_FIELDS } from '../utils/rowMapping.js'
import { saveRecipe, fingerprintTable } from '../composables/importRecipes.js'
import { tokenizeCSV } from '../utils/csvParse.js'

let app = null
let host = null
let errors = []

async function mount(csvText, kind = 'stocktake') {
  const { default: Modal } = await import('./RowMapperModal.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  const applied = []
  errors = []
  app = createApp({
    render: () => h(Modal, {
      csvText, kind, filename: 'shiire.csv', message: '自動では読めませんでした', fields: STOCKTAKE_FIELDS,
      onApply: (p) => applied.push(p), onClose: () => {},
    }),
  })
  app.config.errorHandler = (e) => { errors.push(e) }
  app.mount(host)
  await nextTick()
  return applied
}

const all = (sel) => [...host.querySelectorAll(sel)]
const button = (label) => all('button').find(b => b.textContent.includes(label))
const radio = (label) => all('label').find(l => l.textContent.includes(label)).querySelector('input')
const select = (label) => all('.mapping-row').find(r => r.querySelector('.mapping-field-name')?.textContent.trim() === label).querySelector('select')
async function pick(label) {
  const input = radio(label)
  input.checked = true
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await nextTick()
}

const HEADED = '伝票日付,商品名称,在庫数\n2026/6/1,トマト,3'
const BARE = '2026/6/1,トマト,3\n2026/6/1,レタス,2'
const rows = (csv) => tokenizeCSV(csv).rows

beforeEach(() => localStorage.clear())
afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null
})

describe('保存した読み方が当たったとき', () => {
  it('画面を出し、当てたことを書いて、問いを埋めておく', async () => {
    saveRecipe({ name: '仕入先A', for: 'stocktake', kind: 'table', fp: fingerprintTable(rows(HEADED), 0),
      columns: [{ field: 'date', col: 0, head: '伝票日付' }, { field: 'name', col: 1, head: '商品名称' }, { field: 'qty', col: 2, head: '在庫数' }] })
    const applied = await mount(HEADED)
    expect(errors).toEqual([])
    expect(host.querySelector('.rm-recipe-t')?.textContent).toBe('読み方「仕入先A」で当てました')
    expect(host.querySelector('.rm-why')).toBeNull()
    expect(radio('1行目は見出し').checked).toBe(true)
    expect([select('日付').value, select('品目名').value, select('数量').value]).toEqual(['0', '1', '2'])
    button('この指定で取り込む').click()
    expect(applied[0].csvText.split(/\r?\n/)[0]).toBe('日付,品目名,数量')
  })

  it('日付を手で入れた読み方（日付の列なし）でも画面を出す', async () => {
    saveRecipe({ name: '紙', for: 'stocktake', kind: 'table', fp: fingerprintTable(rows(BARE), -1), askDate: true,
      columns: [{ field: 'name', col: 1 }, { field: 'qty', col: 2 }] })
    await mount(BARE)
    expect(errors).toEqual([])
    expect(radio('1行目からデータ').checked).toBe(true)
    expect(select('日付').selectedIndex).toBe(0)
    expect(host.querySelector('#rm-date')).not.toBeNull()
  })

  it('別の取込の読み方は当てない', async () => {
    saveRecipe({ name: '納品', for: 'delivery', kind: 'table', fp: fingerprintTable(rows(HEADED), 0),
      columns: [{ field: 'date', col: 0, head: '伝票日付' }] })
    await mount(HEADED)
    expect(host.querySelector('.rm-recipe')).toBeNull()
    expect(radio('1行目は見出し').checked).toBe(false)
  })

  it('「使わない」でいつもの問いに戻る。当てている間は見出しを切り替えても対応を作り直さない', async () => {
    saveRecipe({ name: '仕入先A', for: 'stocktake', kind: 'table', fp: fingerprintTable(rows(HEADED), 0),
      columns: [{ field: 'qty', col: 0, head: '' }] })
    await mount(HEADED)
    await pick('1行目からデータ')
    await pick('1行目は見出し')
    expect(select('日付').selectedIndex).toBe(0)            // 名前で当て直していない
    expect(select('数量').value).toBe('0')

    button('使わない').click()
    await nextTick()
    expect(host.querySelector('.rm-recipe')).toBeNull()
    expect(host.querySelector('.rm-why')?.textContent).toBe('自動では読めませんでした')
    expect([radio('1行目は見出し').checked, radio('1行目からデータ').checked]).toEqual([false, false])
    expect(select('数量').selectedIndex).toBe(0)
  })
})
