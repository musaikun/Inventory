/**
 * 納品取込モーダルの細部。型を付ける前に、出す文字・既定の対応づけ・重複の扱い・
 * 確定で渡すもの（入出庫・別名・新しい品目）を留める。
 */
import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'

let app = null
let host = null

async function mount(props) {
  const { default: Modal } = await import('./DeliveryImportModal.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  const events = { imported: [], close: 0, mapColumns: 0 }
  app = createApp({
    render: () => h(Modal, {
      filename: '納品.csv',
      ctx: { order: ['玉ねぎ', 'にんじん'], dictionary: { たまねぎ: '玉ねぎ' }, masterDict: {}, categories: {} },
      existingMovements: [],
      ...props,
      onImported: (p) => events.imported.push(p),
      onClose: () => { events.close++ },
      onMapColumns: () => { events.mapColumns++ },
    }),
  })
  app.mount(host)
  await nextTick()
  return events
}

afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null
})

const all = (sel) => [...host.querySelectorAll(sel)]
const text = (sel) => host.querySelector(sel)?.textContent.replace(/\s+/g, ' ').trim()
const button = (label) => all('button').find(b => b.textContent.includes(label))
const rowsEl = () => all('.import-table tbody tr')
const cell = (tr, cls) => tr.querySelector(cls)?.textContent.replace(/\s+/g, ' ').trim()
async function choose(i, value) {
  const sel = rowsEl()[i].querySelector('select')
  sel.value = value
  sel.dispatchEvent(new Event('change', { bubbles: true }))
  await nextTick()
}
async function toggle(i) {
  const box = rowsEl()[i].querySelector('input[type=checkbox]')
  box.checked = !box.checked
  box.dispatchEvent(new Event('change', { bubbles: true }))
  await nextTick()
}

const HEAD = '日付,品目名,数量,単位,単価,仕入先,カテゴリ'

describe('読めないファイル', () => {
  it('理由を出し、列指定へ移れる。表は出さない', async () => {
    const ev = await mount({ csvText: 'a,b\n1,2' })
    expect(text('.import-error')).toBe('納品取込CSVの形式ではありません（「日付」「品目名」「数量」列が必要です）')
    expect(host.querySelector('.import-table')).toBeNull()
    button('列を指定して取り込む').click()
    expect(ev.mapColumns).toBe(1)
  })
})

describe('出す文字', () => {
  it('ファイル名・件数・空で飛ばした行を出す。出庫が無ければ種別の列は出さない', async () => {
    await mount({ csvText: `${HEAD}\n2026-06-01,玉ねぎ,20,kg,190,八百屋,野菜\n2026-06-01,,3,kg,1,,` })
    expect(text('.import-filename')).toBe('納品.csv')
    expect(text('.import-hint')).toContain('1件を確認して取り込みます。')
    expect(text('.import-skip')).toBe('（1件は日付・品目名・数量が空のためスキップ）')
    expect(host.querySelector('.import-outnote')).toBeNull()
    expect(all('.import-table th').map(t => t.textContent)).not.toContain('種別')
    expect(cell(rowsEl()[0], '.c-sup')).toBe('八百屋')
    expect(cell(rowsEl()[0], '.c-qty')).toBe('20kg')
  })

  it('出庫があれば種別の列と注記を出し、行ごとに入庫・出庫を書く', async () => {
    await mount({ csvText: '日付,種別,品目名,数量\n2026-06-01,出庫,玉ねぎ,1\n2026-06-01,入庫,にんじん,2' })
    expect(text('.import-outnote')).toBe('種別が出庫の行は出庫として記録します。')
    expect(all('.import-table th').map(t => t.textContent)).toContain('種別')
    expect(rowsEl().map(tr => tr.querySelector('.type-chip').textContent)).toEqual(['出庫', '入庫'])
    expect(rowsEl().map(tr => tr.querySelector('.type-chip').className)).toEqual(['type-chip t-out', 'type-chip t-in'])
  })

  it('ファイル名が無ければ出さない・仕入先が空なら「—」', async () => {
    await mount({ csvText: `${HEAD}\n2026-06-01,玉ねぎ,20,kg,190,,`, filename: '' })
    expect(host.querySelector('.import-filename')).toBeNull()
    expect(host.querySelector('.import-skip')).toBeNull()
    expect(cell(rowsEl()[0], '.c-sup')).toBe('—')
  })

  it('読めない行は20行まで出し、残りは数だけ。品目名があれば添える', async () => {
    const bad = Array.from({ length: 22 }, (_, i) => `2026-06-01,品${i},x,kg,1,,`).join('\n')
    await mount({ csvText: `${HEAD}\n2026-06-01,玉ねぎ,1,kg,1,,\n${bad}` })
    expect(text('.err-head')).toBe('取り込めない値が22行あります')
    expect(all('.err-row')).toHaveLength(20)
    expect(text('.err-more')).toBe('ほか2行')
    expect(text('.err-row .err-col')).toBe('数量（品0）')
    expect(text('.err-ack')).toBe('この22行を取り込まずに進む')
  })
})

describe('既定の対応づけと状態', () => {
  it('名前が合えばマッチ、辞書で引ければマッチ、無ければ新規として足す', async () => {
    await mount({ csvText: `${HEAD}\n2026-06-01,玉ねぎ,1,kg,1,,\n2026-06-01,たまねぎ,2,kg,1,,\n2026-06-01,ごぼう,3,本,80,,根菜` })
    const trs = rowsEl()
    expect(trs.map(tr => cell(tr, '.c-st'))).toEqual(['マッチ', 'マッチ', '新規'])
    expect(trs.map(tr => tr.querySelector('.st-chip').className)).toEqual(['st-chip st-ok', 'st-chip st-ok', 'st-chip st-new'])
    expect(trs.map(tr => tr.querySelector('select').value)).toEqual(['玉ねぎ', '玉ねぎ', '__new__'])
    expect(all('.sum-chip').map(c => c.textContent)).toEqual(['マッチ 2', '要確認 0', '未マッチ 1', '重複 0'])
    expect(text('.foot-count')).toBe('取込 3 件 （うち新規品目 1）')
    expect(button('件を取り込む').textContent.trim()).toBe('3件を取り込む')
  })

  it('新規を既存の品目へ付け替えると、状態は元の判定（未マッチ）に戻る', async () => {
    await mount({ csvText: `${HEAD}\n2026-06-01,ごぼう,3,本,80,,` })
    await choose(0, 'にんじん')
    expect(cell(rowsEl()[0], '.c-st')).toBe('未マッチ')
    expect(rowsEl()[0].querySelector('.st-chip').className).toBe('st-chip st-no')
    expect(host.querySelector('.foot-count span')).toBeNull()
  })

  it('もう入っている入出庫と、同じファイルの2回目は重複として外しておく', async () => {
    const existingMovements = [{ date: '2026-06-01', type: 'in', lines: [{ item: '玉ねぎ', qty: 1 }] }]
    await mount({
      existingMovements,
      csvText: `${HEAD}\n2026-06-01,玉ねぎ,1,kg,1,,\n2026-06-02,にんじん,2,本,1,,\n2026-06-02,にんじん,2,本,1,,`,
    })
    const trs = rowsEl()
    expect(trs.map(tr => cell(tr, '.c-st'))).toEqual(['重複', 'マッチ', '重複'])
    expect(trs.map(tr => tr.classList.contains('row-off'))).toEqual([true, false, true])
    expect(trs[0].querySelector('.st-chip').className).toBe('st-chip st-dup')
    expect(text('.summary-row')).toContain('重複 2')
    expect(text('.foot-count')).toBe('取込 1 件')
  })

  it('外した行は数えず、全部外すと取り込めない', async () => {
    await mount({ csvText: `${HEAD}\n2026-06-01,玉ねぎ,1,kg,1,,` })
    await toggle(0)
    expect(rowsEl()[0].classList.contains('row-off')).toBe(true)
    expect(button('件を取り込む').disabled).toBe(true)
    await toggle(0)
    expect(button('件を取り込む').disabled).toBe(false)
  })
})

describe('確定で渡すもの', () => {
  it('付け替えた名前は別名として覚え、新しい品目は1つにまとめて単位・分類・単価を付ける', async () => {
    const ev = await mount({
      csvText: `${HEAD}\n2026-06-01,ごぼう,3,本,80,,根菜\n2026-06-02,ごぼう,1,本,85,,根菜\n2026-06-02,人参,2,本,60,,\n2026-06-03,玉ねぎ,1,kg,1,,`,
    })
    await choose(2, 'にんじん')
    button('件を取り込む').click()
    const p = ev.imported[0]
    expect(p.batchId).toMatch(/^imp_/)
    expect(p.aliasPairs).toEqual([{ term: '人参', canonical: 'にんじん' }])
    expect(p.newItems).toEqual([{ name: 'ごぼう', unit: '本', category: '根菜', price: 80 }])
    expect(p.movements.every(m => m.importBatchId === p.batchId)).toBe(true)
    expect(p.movements.flatMap(m => m.lines.map(l => l.item)).sort()).toEqual(['ごぼう', 'ごぼう', 'にんじん', '玉ねぎ'].sort())
  })

  it('外した行は渡さない', async () => {
    const ev = await mount({ csvText: `${HEAD}\n2026-06-01,玉ねぎ,1,kg,1,,\n2026-06-02,にんじん,2,本,1,,` })
    await toggle(0)
    button('件を取り込む').click()
    expect(ev.imported[0].movements.flatMap(m => m.lines.map(l => l.item))).toEqual(['にんじん'])
  })
})

describe('閉じる', () => {
  it('Escape・外側・キャンセルで閉じる。中を押しても閉じない', async () => {
    const ev = await mount({ csvText: `${HEAD}\n2026-06-01,玉ねぎ,1,kg,1,,` })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    host.querySelector('.modal-overlay').click()
    host.querySelector('.import-sheet').click()
    button('キャンセル').click()
    expect(ev.close).toBe(3)
  })
})
