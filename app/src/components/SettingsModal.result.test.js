/**
 * 取込の確認画面との受け渡し。確認画面を受け口だけの部品にして、
 * 確認画面へ何を渡し、確認画面の結果（件数・やり直し）をどう出すかを見る。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const m = vi.hoisted(() => ({ preview: null, pdf: null }))

vi.mock('./ItemImportPreviewModal.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['origin', 'csvText', 'mapping', 'hasHeader', 'headerRow', 'headerNamed',
        'recipeShape', 'matchedRecipe', 'filename'],
      emits: ['imported', 'mapColumns', 'close'],
      setup(props, { emit }) {
        m.preview = { props, emit }
        return () => h('div', { class: 'preview-stub' })
      },
    },
  }
})
vi.mock('./PdfImporterModal.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['initialFile'],
      emits: ['close', 'imported', 'mapColumns'],
      setup(props, { emit }) {
        m.pdf = { props, emit }
        return () => h('div', { class: 'pdf-stub' })
      },
    },
  }
})

let app = null
let host = null
let events = []

async function mount(props = {}) {
  const { default: Settings } = await import('./SettingsModal.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  events = []
  app = createApp({
    render: () => h(Settings, {
      section: 'import',
      ...props,
      onClose: () => events.push(['close']),
      onOpenUpgrade: (msg) => events.push(['openUpgrade', msg]),
    }),
  })
  app.mount(host)
  await nextTick()
}

const macrotask = () => new Promise(r => setTimeout(r, 0))
const settle = async (n = 6) => {
  for (let i = 0; i < n; i++) { await nextTick(); await macrotask() }
}
const button = (label) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(label))
const message = () => host.querySelector('.msg')

async function chooseFile(selector, text, filename, { type = 'text/csv', size } = {}) {
  const input = host.querySelector(selector)
  const file = new File([text], filename, { type })
  file.text = async () => text
  if (size != null) Object.defineProperty(file, 'size', { value: size })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await settle()
  return file
}

/** 列指定を通して確認画面（受け口）まで進む */
async function throughMapper() {
  const rows = [...host.querySelectorAll('.peek.headerRow .peek-row')]
  if (!rows[0].classList.contains('picked')) { rows[0].querySelector('.peek-c').click(); await settle() }
  host.querySelector('.imp-next').click()
  await settle()
  host.querySelector('.imp-go').click()
  await settle()
}

const RESULT = {
  mode: 'merge', added: 1, updated: 2, removed: 0, unchanged: 0, merged: 0, codeCollisions: 0,
  metaRows: 0, skipped: 0, unreadable: 0, restoredTags: 0, truncated: 0, count: 3,
}

beforeEach(async () => {
  localStorage.clear()
  vi.resetModules()
  m.preview = null
  m.pdf = null
  const { useConfig } = await import('../composables/useConfig.js')
  useConfig().setEmptyList()
})
afterEach(() => {
  app?.unmount()
  host?.remove()
  app = null; host = null
  localStorage.clear()
})

describe('取り込んだ結果の知らせ', () => {
  async function importWith(result) {
    await mount()
    await chooseFile('input.import-file', '品目名\n牛乳', 'items.csv')
    await throughMapper()
    m.preview.emit('imported', { ...RESULT, ...result })
    await settle()
  }

  it('追加・更新・登録の件数', async () => {
    await importWith({})
    expect(message().classList.contains('success')).toBe(true)
    expect(message().textContent.trim()).toContain('追加1件・更新2件。登録3件になりました')
    expect(host.querySelector('.preview-stub')).toBeNull()
  })

  it('入れ替え・変更なし・統合・別コード・小計・除外・読めない・分け方の復元を並べる', async () => {
    await importWith({
      mode: 'replace', removed: 4, unchanged: 5, merged: 6, codeCollisions: 7,
      metaRows: 8, skipped: 9, unreadable: 10, restoredTags: 11,
    })
    expect(message().textContent.trim()).toContain(
      '全入れ替え（4件を削除） / 追加1件・更新2件 / 変更なし5件 / ファイル内の重複6行を統合 / ' +
      '同名・別コード7行は未取込 / 小計・見出しらしい8行を除外 / 9行を除外 / ' +
      '10件は値が読めず未変更 / 分け方を11品目復元。登録3件になりました')
    expect(events).toEqual([])
  })

  it('無料プランの上限で入らなかった分は、注意として出し、上げる画面を開く', async () => {
    await importWith({ truncated: 2 })
    expect(message().classList.contains('warning')).toBe(true)
    expect(message().textContent).toContain('登録3件になりました（2件は無料プラン上限超過のため未取込）')
    expect(events).toHaveLength(1)
    expect(events[0][0]).toBe('openUpgrade')
    expect(events[0][1]).toContain('2件が上限を超えたため取り込まれませんでした')
  })
})

describe('確認画面へ渡すもの', () => {
  it('列指定の結果とファイル名を渡す', async () => {
    await mount()
    await chooseFile('input.import-file', '品目名,単位\n牛乳,本', 'items.csv')
    await throughMapper()
    const p = m.preview.props
    expect(p.origin).toBe('mapped')
    expect(p.filename).toBe('items.csv')
    expect(p.headerRow).toBe(0)
    expect(p.mapping.name).toBe(0)
    expect(p.recipeShape).toBeTruthy()
    expect(p.hasHeader).toBe(true)
  })

  it('このアプリが書き出した品目リストは、問いを出さずに確認画面へ', async () => {
    const { OWN_ITEM_HEADERS } = await import('../utils/itemImportParse.ts')
    await mount()
    await chooseFile('input.import-file', `${OWN_ITEM_HEADERS.join(',')}\n牛乳,本,,,,,,,`, 'export.csv')
    expect(host.querySelector('.imp-q')).toBeNull()
    const p = m.preview.props
    expect(p.origin).toBe('mapped')
    expect(p.headerRow).toBe(0)
    expect(p.headerNamed).toBe(true)
    expect(p.filename).toBe('export.csv')
    expect(p.mapping.reorderPoint).toBe(OWN_ITEM_HEADERS.indexOf('発注点'))
  })

  it('PDFを表に均した結果は、元のファイル名で渡す', async () => {
    await mount()
    await chooseFile('input.import-file', '%PDF', '請求書.pdf', { type: 'application/pdf' })
    m.pdf.emit('imported', { csvText: '品目名\n牛乳' })
    await settle()
    expect(m.preview.props.origin).toBe('pdf')
    expect(m.preview.props.filename).toBe('請求書.pdf')
    expect(m.preview.props.csvText).toBe('品目名\n牛乳')
  })

  it('Excel は PDF の画面から File のまま戻ってきたら、列指定で読む', async () => {
    await mount()
    await chooseFile('input.import-file', '%PDF', 'a.pdf', { type: 'application/pdf' })
    const csv = new File(['品目名\n牛乳'], 'b.csv')
    csv.text = async () => '品目名\n牛乳'
    m.pdf.emit('mapColumns', { file: csv })
    await settle()
    expect(host.querySelector('.pdf-stub')).toBeNull()
    expect(host.querySelector('.imp-q')).toBeTruthy()
  })

  it('大きすぎる Excel は読まずに理由を出す', async () => {
    await mount()
    await chooseFile('input.import-file', 'x', 'big.xlsx', { size: 6 * 1024 * 1024 })
    expect(message().classList.contains('error')).toBe(true)
    expect(message().textContent).toContain('5MB以下')
    expect(host.querySelector('.imp-q')).toBeNull()
  })

  it('大きすぎる Excel からは復元しない', async () => {
    await mount({ canRestore: true })
    await chooseFile('input.restore-file', 'x', 'big.xlsx', { size: 6 * 1024 * 1024 })
    expect(message().textContent).toContain('5MB以下')
    expect(events).toEqual([])
  })
})

describe('確認画面から列指定へ戻る', () => {
  it('確認画面の中身のまま列指定を開き、PDFなら元の紙も出せる', async () => {
    await mount()
    const pdfFile = await chooseFile('input.import-file', '%PDF', 'a.pdf', { type: 'application/pdf' })
    m.pdf.emit('mapColumns', { csvText: '品目名\n牛乳', filename: 'a.pdf', pdfFile })
    await settle()
    await throughMapper()
    m.preview.emit('mapColumns', { csvText: '品目名\n卵', filename: 'a.pdf' })
    await settle()
    expect(host.querySelector('.preview-stub')).toBeNull()
    expect(host.querySelector('.imp-q')).toBeTruthy()
    expect(host.textContent).toContain('卵')
    expect(host.querySelector('.imp-pdf')).toBeTruthy()
  })

  it('確認画面を閉じると何も残さない', async () => {
    await mount()
    await chooseFile('input.import-file', '品目名\n牛乳', 'items.csv')
    await throughMapper()
    m.preview.emit('close')
    await settle()
    expect(host.querySelector('.preview-stub')).toBeNull()
    expect(host.querySelector('.imp-q')).toBeNull()
    expect(message()).toBeNull()
  })
})

describe('読み方の保存', () => {
  it('名前を空にして保存すると「無題のレシピ」', async () => {
    await mount()
    await chooseFile('input.import-file', '品目名\n牛乳', 'items.csv')
    await throughMapper()
    m.preview.emit('imported', RESULT)
    await settle()
    const name = host.querySelector('.recipe-name')
    expect(name.value).not.toBe('')
    name.value = '   '
    name.dispatchEvent(new Event('input'))
    button('保存する').click()
    await settle()
    expect(host.textContent).toContain('レシピ「無題のレシピ」として保存しました')
  })

  it('あとでにすると保存しない', async () => {
    await mount()
    await chooseFile('input.import-file', '品目名\n牛乳', 'items.csv')
    await throughMapper()
    m.preview.emit('imported', RESULT)
    await settle()
    button('あとで').click()
    await settle()
    expect(host.querySelector('.recipe-ask')).toBeNull()
    const { listRecipes } = await import('../composables/importRecipes.js')
    expect(listRecipes()).toEqual([])
  })

  it('PDF由来なら、紙を表にした作り方も同じレシピに入れる', async () => {
    await mount()
    const pdfFile = await chooseFile('input.import-file', '%PDF', 'a.pdf', { type: 'application/pdf' })
    m.pdf.emit('mapColumns', {
      csvText: '品目名\n牛乳', filename: 'a.pdf', pdfFile,
      pdf: { fp: 'fp1', grid: { cols: 2 } }, pdfPages: [{ page: 1 }],
    })
    await settle()
    await throughMapper()
    m.preview.emit('imported', RESULT)
    await settle()
    button('保存する').click()
    await settle()
    const { listRecipes } = await import('../composables/importRecipes.js')
    const [rec] = listRecipes()
    expect(rec.pdfFp).toBe('fp1')
    expect(rec.grid).toEqual({ cols: 2 })
  })

  it('入口には覚えている名前を3つまで出し、残りは件数にする', async () => {
    const { STORAGE_KEYS } = await import('../utils/storageKeys.js')
    const recs = ['A', 'B', 'C', 'D'].map((name, i) => ({ id: `r${i}`, name, kind: 'table', fp: { cols: i + 2 }, columns: [] }))
    localStorage.setItem(STORAGE_KEYS.importRecipes, JSON.stringify(recs))
    await mount()
    expect(host.querySelector('.recipe-zone .drop-hint').textContent.trim()).toBe('A・B・C ほか1件')
  })
})
