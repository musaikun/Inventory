/**
 * IMPORT-001 — 取込確認モーダルのコンポーネントテスト。
 *
 * 純関数側（itemImport.js）が正しく計画を組めても、画面がそれを出さなければ
 * 「黙って取り込んだ」ことに変わりない。ここでは画面に何が出るか、
 * どの条件で取り込めないか、閉じる操作が config を変えないかを見る。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

let app = null
let host = null

async function mount(props) {
  const { default: Modal } = await import('./ItemImportPreviewModal.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  const events = { imported: [], close: [], mapColumns: [] }
  app = createApp({
    render: () => h(Modal, {
      ...props,
      onImported:   (r) => events.imported.push(r),
      onClose:      ()  => events.close.push(true),
      onMapColumns: (p) => events.mapColumns.push(p),
    }),
  })
  app.mount(host)
  await nextTick()
  return { events, text: () => host.textContent }
}

function click(selector) {
  const el = [...host.querySelectorAll('button')].find(b => b.textContent.includes(selector))
  if (!el) throw new Error(`button not found: ${selector} / had: ${[...host.querySelectorAll('button')].map(b => b.textContent.trim())}`)
  el.click()
  return nextTick()
}

async function pickRadio(labelText) {
  const label = [...host.querySelectorAll('label')].find(l => l.textContent.includes(labelText))
  if (!label) throw new Error(`label not found: ${labelText}`)
  const input = label.querySelector('input')
  input.checked = true
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await nextTick()
}

const HEAD = '品目名,単位,単価,カテゴリ,エイリアス'

let cfg
beforeEach(async () => {
  localStorage.clear()
  vi.resetModules()
  const { useConfig } = await import('../composables/useConfig.js')
  cfg = useConfig()
})
afterEach(() => {
  app?.unmount()
  host?.remove()
  app = null; host = null
})

describe('件数と明細の表示', () => {
  it('追加・更新・変更なし・除外・エラーの件数を出す', async () => {
    const { text } = await mount({ csvText: `${HEAD}\nトマト,箱,120,野菜,\nレタス,玉,あ,野菜,\n,個,,,` })
    expect(text()).toContain('追加')
    expect(text()).toContain('更新')
    expect(text()).toContain('変更なし')
    expect(text()).toContain('除外')
    expect(text()).toContain('エラー')
  })

  it('取り込めない行を行番号・列・理由つきで出す', async () => {
    const { text } = await mount({ csvText: `${HEAD}\nトマト,箱,120,野菜,\nレタス,玉,あ,野菜,` })
    expect(text()).toContain('3行目')
    expect(text()).toContain('単価')
    expect(text()).toContain('数値として読めません')
  })

  it('1行も取り込めないファイルでも、行番号つきの理由を出す', async () => {
    const { text } = await mount({ csvText: `${HEAD}\n,箱,120,野菜,` })
    expect(text()).toContain('有効な品目が見つかりませんでした')
    expect(text()).toContain('2行目')
  })

  it('同名・別コードは「重複」に混ぜず、コードで分けて登録できる', async () => {
    const head = '品目名,単位,単価,カテゴリ,エイリアス,商品コード,分類コード,前月実績,入数'
    const csv = `${head}\nサラダ用カップ,個,20,資材,,12687,,,\nサラダ用カップ,個,22,資材,,12688,,,`
    const { text } = await mount({ csvText: csv })
    expect(text()).toContain('1行が同じ名前・違う商品コードでした')
    expect(text()).toContain('12688')

    const box = [...host.querySelectorAll('label')]
      .find(l => l.textContent.includes('コードを名前に付けて'))?.querySelector('input')
    expect(box, 'コードで分ける選択').toBeTruthy()
    expect(host.querySelector('.count-cell.add .count-num').textContent).toBe('1')

    box.checked = true
    box.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    expect(text()).toContain('コードを付けて別々に登録します')
    expect(host.querySelector('.count-cell.add .count-num').textContent).toBe('2')
  })

  it('読めなかった欄は、行を捨てずに件数と理由で知らせる', async () => {
    // 2026-09-02 の判断で「読めない＝行ごと除外」をやめた。捨てない代わりに、
    // 何をどう扱ったかを必ず画面に出す（黙って残すと、直したはずの値が
    // 変わっていない理由が分からなくなる）。
    const { text } = await mount({ csvText: `${HEAD}\nトマト,箱,あ,野菜,` })
    expect(text()).toContain('1件の値が読めませんでした')
    expect(text()).toContain('2行目')
    expect(text()).toContain('数値として読めません')
    expect(text()).toContain('読めなかった欄だけ')
    expect(text()).toContain('トマト')      // 行そのものは取り込まれる
  })

  it('ヘッダ無しファイルでは、この画面から列指定へ渡せる', async () => {
    const csvText = 'トマト,箱\nレタス,玉'
    const { text, events } = await mount({ csvText, filename: 'shiire.csv' })
    expect(text()).toContain('列を指定して取り込んでください')

    // 別画面のボタンを自力で探させない。ここから同じ内容のまま列指定へ移る
    await click('列を指定して取り込む')
    expect(events.mapColumns).toEqual([{ csvText, filename: 'shiire.csv' }])
    expect(cfg.config.order).toEqual([])
  })

  it('分類コード・軸名・名称切り詰めをプレビューへ出す', async () => {
    const csv = '品目名,単位,単価,カテゴリ,エイリアス,商品コード,分類コード,前月実績,入数,保管場所,仕入先\n'
      + `${'あ'.repeat(210)},箱,120,野菜,,,7,,,冷蔵,青果A`
    const { text } = await mount({ csvText: csv })
    expect(text()).toContain('分類コードの変更')
    expect(text()).toContain('並び替え軸の名前をファイルから設定します')
    expect(text()).toContain('保管場所')
    expect(text()).toContain('切り詰めます')
  })

  it('発注点列の有無で、保持・解除の説明を実装と一致させる', async () => {
    const noCol = await mount({ csvText: `${HEAD}\nトマト,箱,120,野菜,` })
    expect(noCol.text()).toContain('今の発注点はそのまま残ります')
    app.unmount(); host.remove()

    const head = '品目名,単位,単価,カテゴリ,エイリアス,商品コード,分類コード,前月実績,入数,場所,仕入先,発注点'
    const withCol = await mount({ csvText: `${head}\nトマト,箱,120,野菜,,,,,,,,` })
    expect(withCol.text()).toContain('空欄の行は発注点を解除します')
  })
})

// 別名の取込は止めた。5列目を列名で確かめずに別名として読んでいたため、
// 5列目が別の意味を持つファイルで全件衝突し、取込が事実上できなくなっていた。
describe('エイリアスは取り込まない', () => {
  beforeEach(() => {
    cfg.loadFromCSV(`${HEAD}\nトマト,箱,120,野菜,"あかいやつ"\nレタス,玉,100,野菜,`)
  })

  it('衝突を出さず、選択なしでそのまま取り込める', async () => {
    const { text, events } = await mount({ csvText: `${HEAD}\nレタス,玉,100,野菜,"あかいやつ"` })
    expect(text()).not.toContain('ぶつかっています')

    const btn = [...host.querySelectorAll('button')].find(b => b.textContent.includes('取り込む'))
    expect(btn.disabled).toBe(false)
    await click('取り込む')
    expect(events.imported).toHaveLength(1)
  })

  it('既存の別名は取込後も残る', async () => {
    cfg.config.dictionary = { とまと: 'トマト' }
    await mount({ csvText: `${HEAD}\nレタス,玉,100,野菜,"あかいやつ"` })
    await click('取り込む')
    expect(cfg.config.dictionary['とまと']).toBe('トマト')
    expect(cfg.config.dictionary['あかいやつ']).toBeUndefined()
  })

  it('5列目が関係のない値でも取込が止まらない（不具合の再現）', async () => {
    const csv = [
      HEAD,
      'コーヒー豆,kg,,飲料,"アイスコーヒー粉22"',
      'ホットコーヒー豆,kg,,飲料,"アイスコーヒー粉22"',
    ].join('\n')
    const { text, events } = await mount({ csvText: csv })
    expect(text()).not.toContain('ぶつかっています')
    await click('取り込む')
    expect(events.imported).toHaveLength(1)
  })
})

describe('取込方法の切り替え', () => {
  beforeEach(() => { cfg.loadFromCSV(`${HEAD}\n既存A,箱,120,野菜,\n既存B,玉,100,野菜,`) })

  it('既定は追加・更新で、既存品目を消さない', async () => {
    const { events } = await mount({ csvText: `${HEAD}\n新規,個,50,野菜,` })
    await click('取り込む')
    expect(events.imported[0].mode).toBe('merge')
    expect(cfg.config.order).toEqual(['既存A', '既存B', '新規'])
  })

  it('全入れ替えは削除対象を出し、確認チェックを通すまで実行できない', async () => {
    const { text } = await mount({ csvText: `${HEAD}\n新規,個,50,野菜,` })
    await pickRadio('全入れ替え')
    expect(text()).toContain('2件の品目が削除されます')
    expect(text()).toContain('既存A')

    const btn = [...host.querySelectorAll('button')].find(b => b.textContent.includes('全入れ替えする'))
    expect(btn.disabled).toBe(true)
    expect(cfg.config.order).toEqual(['既存A', '既存B'])   // まだ何も変えていない
  })

  it('全入れ替えの説明が undo の実態（直後1回・端末メモリのみ）と一致する', async () => {
    const { text } = await mount({ csvText: `${HEAD}\n新規,個,50,野菜,` })
    await pickRadio('全入れ替え')
    expect(text()).toContain('1回だけ戻せます')
    expect(text()).not.toContain('この操作は取り消せません')
  })
})

describe('棚卸の最中', () => {
  it('全入れ替えは選べず理由が出る。追加・更新は取り込める', async () => {
    ;(await import('../composables/stocktakeLock.js')).stocktakeState.value = 'open'
    cfg.setEmptyList(); cfg.addItem('玉ねぎ', 0, '', 'kg')
    const { events, text } = await mount({ csvText: `${HEAD}\nレタス,玉,100,野菜,`, stocktakeOpen: true })
    expect(host.querySelector('input[value="replace"]').disabled).toBe(true)
    expect(host.querySelector('input[value="merge"]').disabled).toBe(false)
    expect(text()).toContain('棚卸が終わると使えます')
    await click('取り込む'); await new Promise(r => setTimeout(r, 30))
    expect(events.imported).toHaveLength(1)
    expect(cfg.config.order).toEqual(expect.arrayContaining(['玉ねぎ', 'レタス']))
  })

  it('全入れ替えを選んで確かめた後に棚卸が始まったら、実行できない', async () => {
    ;(await import('../composables/stocktakeLock.js')).stocktakeState.value = 'open'
    cfg.setEmptyList(); cfg.addItem('玉ねぎ', 0, '', 'kg')
    const { ref } = await import('vue')
    const open = ref(false)
    const { text } = await mount({ csvText: `${HEAD}\nレタス,玉,100,野菜,`, get stocktakeOpen() { return open.value } })
    await pickRadio('全入れ替え'); await pickRadio('上記を理解')
    const btn = () => [...host.querySelectorAll('button')].find(b => b.textContent.includes('全入れ替えする'))
    expect(btn().disabled).toBe(false)
    open.value = true; await nextTick()
    expect(btn().disabled).toBe(true)
    expect(text()).toContain('棚卸が終わると使えます')
    expect(cfg.config.order).toEqual(['玉ねぎ'])
  })
})

describe('閉じる操作', () => {
  it('キャンセルは close を1回だけ出し、config を変更しない', async () => {
    cfg.loadFromCSV(`${HEAD}\n既存,箱,120,野菜,`)
    const before = [...cfg.config.order]
    const { events } = await mount({ csvText: `${HEAD}\n新規,個,50,野菜,` })

    await click('キャンセル')
    await click('キャンセル')   // 二度押しても増えない
    expect(events.close).toHaveLength(1)
    expect(cfg.config.order).toEqual(before)
  })

  it('Escape とオーバーレイクリックが重なっても close は1回だけ', async () => {
    const { events } = await mount({ csvText: `${HEAD}\n新規,個,50,野菜,` })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    host.querySelector('.modal-overlay').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(events.close).toHaveLength(1)
  })
})

describe('プレビューと取込の一致', () => {
  it('プレビューに出した計画をそのまま適用する（取込結果が件数と一致する）', async () => {
    cfg.loadFromCSV(`${HEAD}\nトマト,箱,120,野菜,`)
    const { events, text } = await mount({ csvText: `${HEAD}\nトマト,ケース,150,野菜,\n新規,個,50,野菜,` })
    expect(text()).toContain('取込後の登録品目は')

    await click('取り込む')
    const r = events.imported[0]
    expect(r.added).toBe(1)
    expect(r.updated).toBe(1)
    expect(cfg.config.units['トマト']).toBe('ケース')
    expect(cfg.config.prices['トマト']).toBe(150)
  })
})

describe('ヘッダ無しCSV（列指定）— 1行目の品目を失わない', () => {
  const MAPPING = { name: 0, unit: 1, price: 2, category: null, code: null, lotSize: null, prevMonth: null, axisA: null, axisB: null }
  const NO_HEADER_CSV = 'トマト,箱,120\nレタス,玉,80'

  it('hasHeader:false で1行目も品目として取り込む（実際に config へ入る）', async () => {
    const { events, text } = await mount({
      origin: 'mapped', hasHeader: false, mapping: MAPPING, csvText: NO_HEADER_CSV,
    })
    expect(text()).toContain('1行目からデータ')
    await click('取り込む')
    expect(events.imported[0].added).toBe(2)
    expect(cfg.config.order).toEqual(['トマト', 'レタス'])
    expect(cfg.config.prices['トマト']).toBe(120)
    expect(cfg.config.units['トマト']).toBe('箱')
  })

  it('hasHeader:true では1行目を見出しとして捨てる（同じファイル・同じ画面）', async () => {
    const { events } = await mount({
      origin: 'mapped', hasHeader: true, mapping: MAPPING, csvText: NO_HEADER_CSV,
    })
    await click('取り込む')
    expect(events.imported[0].added).toBe(1)
    expect(cfg.config.order).toEqual(['レタス'])   // 修正前はこれが既定で、トマトが消えていた
  })

  it('画面の表示（取込後の件数）と実際の取込結果が一致する', async () => {
    const { events, text } = await mount({
      origin: 'mapped', hasHeader: false, mapping: MAPPING, csvText: NO_HEADER_CSV,
    })
    expect(text()).toContain('2件')
    await click('取り込む')
    expect(events.imported[0].count).toBe(2)
  })
})

describe('PDF/Excel 由来の不正な数値をプレビューで止める', () => {
  it('単価 -100 / abc100 を正常値へ変換せず、行番号つきのエラーにする', async () => {
    const { text } = await mount({
      origin: 'pdf',
      csvText: `${HEAD}\nトマト,箱,-100,野菜,\nレタス,玉,abc100,野菜,\nなす,本,120,野菜,`,
    })
    expect(text()).toContain('2行目')
    expect(text()).toContain('3行目')
    expect(text()).toContain('-100')
    expect(text()).toContain('abc100')
    expect(text()).not.toContain('100円')
  })

  it('正しい 1,200 と小数は受理する', async () => {
    const { events } = await mount({ csvText: `${HEAD}\nトマト,箱,"1,200",野菜,\nレタス,玉,0.5,野菜,` })
    await click('取り込む')
    expect(events.imported[0].added).toBe(2)
    expect(cfg.config.prices['トマト']).toBe(1200)
    expect(cfg.config.prices['レタス']).toBe(0.5)
  })
})

describe('規格から入数を読み取る（D-050④）', () => {
  const MAPPING = { name: 0, unit: 1, price: null, category: null, code: null, lotSize: 2, spec: 3, prevMonth: null, axisA: null, axisB: null }
  const CSV = '品名,単位,入数,規格\n紙カップ,個,,50入×10袋\nおしぼり,枚,100,\nストロー,本,,業務用\nソース,袋,6×4P,'

  it('候補として出し、確かめたものだけ品目へ入れる（入数の欄の規格の書き方は数として入れない）', async () => {
    const { events, text } = await mount({ origin: 'mapped', hasHeader: true, mapping: MAPPING, csvText: CSV })
    expect(text()).toContain('規格から入数を読み取りました（2品目）')
    expect(text()).toContain('規格「50入×10袋」')
    expect(text()).toContain('規格「6×4P」')
    // ソースは使わない
    const rows = [...host.querySelectorAll('.pk-row')]
    rows.find(r => r.textContent.includes('ソース')).querySelector('.pk-off').click(); await nextTick()
    // 紙カップの1袋を 40 に直す
    const inp = host.querySelector('[aria-label="紙カップの1袋の数"]'); inp.value = '40'; inp.dispatchEvent(new Event('input')); await nextTick()
    expect(host.querySelector('.pk-row').textContent).toContain('400')
    await click('取り込む')
    expect(events.imported).toHaveLength(1)
    expect(cfg.config.lotSizes['紙カップ']).toBe('400')
    expect(cfg.config.packs['紙カップ']).toEqual({ inner: { name: '袋', size: 40 } })
    expect(cfg.config.lotSizes['おしぼり']).toBe('100')
    expect(cfg.config.lotSizes['ソース'], '入数の欄の「6×4P」は数として入れない・使わないにした').toBeUndefined()
    expect(cfg.config.packs['ソース']).toBeUndefined()
    expect(cfg.config.lotSizes['ストロー']).toBeUndefined()
  })
})
