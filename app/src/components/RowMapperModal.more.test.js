// 列指定画面（過去データ用）の細部。型を付ける前に、出す文字・閉じ方・返す読み方を留める。
import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { STOCKTAKE_FIELDS } from '../utils/rowMapping.js'
import { fingerprintTable } from '../composables/importRecipes.js'
import { tokenizeCSV } from '../utils/csvParse.js'
import { seen } from '../test-stubs/seen.js'

let app = null
let host = null
let closed = 0

async function mount(csvText, props = {}) {
  const { default: Modal } = await import('./RowMapperModal.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  const applied = []
  closed = 0
  app = createApp({
    render: () => h(Modal, {
      csvText,
      filename: 'shiire.csv',
      message: '自動では読めませんでした',
      fields: STOCKTAKE_FIELDS,
      onApply: (p) => applied.push(p),
      onClose: () => { closed++ },
      ...props,
    }),
  })
  app.mount(host)
  await nextTick()
  return applied
}

const text = (sel) => seen(host.querySelector(sel))
const all = (sel) => [...host.querySelectorAll(sel)]
const button = (label) => all('button').find(b => b.textContent.includes(label))
async function pick(labelText) {
  const input = all('label').find(l => l.textContent.includes(labelText)).querySelector('input')
  input.checked = true
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await nextTick()
}
const row = (label) => all('.mapping-row').find(r => r.querySelector('.mapping-field-name')?.textContent.trim() === label)
async function mapField(label, col) {
  const select = row(label).querySelector('select')
  select.value = String(col)
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await nextTick()
}
async function setDate(v) {
  const input = host.querySelector('#rm-date')
  input.value = v
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}

afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null
})

// 見出しに空白と空の欄がある。データは6行
const HEADED = ' 伝票日付 ,商品名称,在庫数,\n2026/6/1, トマト ,3,\n2026/6/1,レタス,,\n2026/6/2,a,1,\n2026/6/2,b,1,\n2026/6/2,c,1,\n2026/6/3,d,1,'

describe('出す文字', () => {
  it('理由・ファイル名・行数・必須の印を出す', async () => {
    await mount(HEADED)
    expect(text('.rm-why')).toBe('自動では読めませんでした')
    expect(text('.rm-hint')).toContain('shiire.csv')
    expect(text('.rm-hint')).toContain('（データ7行）')
    expect(all('.rm-required')).toHaveLength(3)
    expect(row('日付').querySelector('select').classList.contains('error')).toBe(true)
    expect(row('単位').querySelector('select').classList.contains('error')).toBe(false)
  })

  it('ファイル名が無ければ出さない', async () => {
    await mount(HEADED, { filename: '' })
    expect(host.querySelector('.rm-file')).toBeNull()
  })

  it('見出しを選ぶと列名を整えて出し、空の欄は「列N」。データは先頭5行だけ見せる', async () => {
    await mount(HEADED)
    expect(text('.rm-preview-wrap .rm-label')).toBe('プレビュー（ファイルの先頭5行）')
    expect(all('.rm-head').map(e => e.textContent)).toEqual(['列1', '列2', '列3', '列4'])
    await pick('1行目は見出し')
    expect(all('.rm-head').map(e => e.textContent)).toEqual(['伝票日付', '商品名称', '在庫数', '列4'])
    expect(text('.rm-preview-wrap .rm-label')).toBe('プレビュー（データの先頭5行）')
    expect(text('.rm-hint')).toContain('（データ6行）')
    expect(all('.rm-table tbody tr')).toHaveLength(5)
    expect(all('.rm-table tbody tr')[0].querySelectorAll('.rm-cell')[1].textContent).toBe('トマト')
    expect(row('日付').querySelectorAll('option')[1].textContent).toBe('1列: 伝票日付')
  })

  it('対応した列の値を整えて並べ、空の欄は「…」', async () => {
    await mount(HEADED)
    await pick('1行目は見出し')
    const chip = row('品目名').querySelectorAll('.rm-chip')[0]
    expect(chip.textContent).toBe('トマト')                // 値の前後の空白は落として見せる
    expect([...row('数量').querySelectorAll('.rm-chip')].map(c => c.textContent.trim())).toEqual(['3', '…', '1', '1', '1'])
  })

  it('足りない項目は、1行目を選んでから名前で出す', async () => {
    await mount('a,b,c\n1,2,3')
    expect(text('.rm-map ~ .rm-blocked')).toBeUndefined()
    expect(text('.rm-header-block .rm-blocked')).toBe('どちらかを選ぶまで取り込めません。')
    await pick('1行目からデータ')
    expect(host.querySelector('.rm-header-block .rm-blocked')).toBeNull()
    expect(all('.rm-blocked').at(-1).textContent).toContain('日付・品目名・数量 の列を指定してください。')
  })

  it('日付の列を選ぶと、手で入れる欄を引っ込める', async () => {
    await mount(HEADED)
    await pick('1行目からデータ')
    expect(host.querySelector('#rm-date')).not.toBeNull()
    await mapField('日付', 0)
    expect(host.querySelector('#rm-date')).toBeNull()
  })

  it('壊れた CSV は理由を出して進ませない', async () => {
    const applied = await mount('a,"b\n1,2')
    expect(text('.rm-error')).toMatch(/^\[alert\] /)
    await pick('1行目からデータ')
    await mapField('日付', 0); await mapField('品目名', 1); await mapField('数量', 1)
    expect(button('この指定で取り込む').disabled).toBe(true)
    button('この指定で取り込む').click()
    expect(applied).toEqual([])
  })

  it('見出しだけでデータの無いファイルは取り込めない', async () => {
    await mount('日付,品目名,数量')
    await pick('1行目は見出し')
    expect(button('この指定で取り込む').disabled).toBe(true)
  })
})

describe('閉じる', () => {
  it('Escape・外側・キャンセルで閉じる。中を押しても閉じない', async () => {
    await mount(HEADED)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    host.querySelector('.modal-overlay').click()
    host.querySelector('.rm-sheet').click()
    button('キャンセル').click()
    expect(closed).toBe(3)
  })
})

describe('返す読み方', () => {
  it('見出しありは列の名前と見出しの指紋で覚える。使わない列は入れない', async () => {
    const applied = await mount(HEADED)
    await pick('1行目は見出し')
    button('この指定で取り込む').click()
    expect(applied[0].filename).toBe('shiire.csv')
    expect(applied[0].recipeShape).toEqual({
      kind: 'table',
      fp: fingerprintTable(tokenizeCSV(HEADED).rows, 0),
      headerRow: 0,
      headerNamed: true,
      columns: [
        { field: 'date', col: 0, head: '伝票日付' },
        { field: 'name', col: 1, head: '商品名称' },
        { field: 'qty', col: 2, head: '在庫数' },
      ],
      askDate: false,
    })
  })

  it('見出しなしは列の形の指紋で、名前は空で覚える', async () => {
    const csv = '2026/6/1,トマト,3\n2026/6/1,レタス,2'
    const applied = await mount(csv)
    await pick('1行目からデータ')
    await mapField('日付', 0); await mapField('品目名', 1); await mapField('数量', 2)
    button('この指定で取り込む').click()
    expect(applied[0].recipeShape).toMatchObject({
      fp: fingerprintTable(tokenizeCSV(csv).rows, -1), headerRow: -1, headerNamed: false,
      columns: [{ field: 'date', col: 0, head: '' }, { field: 'name', col: 1, head: '' }, { field: 'qty', col: 2, head: '' }],
    })
  })

  it('日付を入れたあとで日付の列を選んだら「手で入れた」とは覚えない', async () => {
    const applied = await mount('2026/6/1,トマト,3')
    await pick('1行目からデータ')
    await setDate('2026-06-05')
    await mapField('品目名', 1); await mapField('数量', 2)
    await mapField('日付', 0)
    button('この指定で取り込む').click()
    expect(applied[0].recipeShape.askDate).toBe(false)
  })

  it('見出し↔データを切り替えると、名前で当てた対応を外す', async () => {
    await mount(HEADED)
    await pick('1行目は見出し')
    expect(row('日付').querySelector('select').value).toBe('0')
    await pick('1行目からデータ')
    expect(row('日付').querySelector('select').classList.contains('error')).toBe(true)
  })
})
