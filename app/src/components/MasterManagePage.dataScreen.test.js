// データ管理の作り直し（2026-09-15）。
//   - 取り込む / 書き出す の入口を1つずつにし、押してから種類を選ぶ
//   - 並び順は「グループ」で数える。ジャンルも取込元由来のグループとして同じ列に並ぶ
//   - 2026-09-23: 品目一覧は常設をやめ「設定済み品目一覧」のボタンから別ページで開く
//   - 2026-09-24: 設定済み品目一覧は確認用にする（発注点・目標・出す/出さないの欄を外す）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({
  HTTP_BASE: '', WS_BASE: '',
  apiFetch: vi.fn(async () => ({})),
  setAuthInvalidatedHandler: vi.fn(),
}))

let app = null
let host = null
let cfg = null

async function mountPage() {
  const { default: Page } = await import('./MasterManagePage.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(Page)
  app.mount(host)
  await nextTick()
  return host
}

const rowTitles = sel => [...host.querySelectorAll(sel)].map(e => e.textContent.trim())
const topRows   = () => rowTitles('.mp-scroll > .mm-card .mm-row-title')
const sheet     = () => host.querySelector('.mm-pick')
const sheetRows = () => rowTitles('.mm-pick .mm-row-title')
const groupRows = () => [...host.querySelectorAll('.mm-axis-row')]
const invRow    = name => [...host.querySelectorAll('.item-row')]
  .find(r => r.querySelector('.name-main')?.textContent.trim().startsWith(name))

// 設定済み品目一覧のページを開く
async function openList() {
  await click(host.querySelector('.mm-listopen'))
}

async function click(el) {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await nextTick()
}
async function setInput(el, value) {
  el.value = value
  el.dispatchEvent(new Event('change', { bubbles: true }))
  await nextTick()
}

beforeEach(async () => {
  localStorage.clear()
  vi.resetModules()
  const { useConfig } = await import('../composables/useConfig.js')
  cfg = useConfig()
  cfg.setEmptyList()
  cfg.addItem('トマト', 120, '野菜', '個')
  cfg.addItem('豚バラ', 800, '肉', 'kg')
  cfg.config.axisNames = ['', '']
})
afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null
})

describe('帳票・データ管理（ホームのカードから開く）', () => {
  // DataPort をホームのカードと同じく open(kind) で開く
  let port = null
  async function mountPort() {
    const { default: DataPort } = await import('./DataPort.vue')
    const { h, ref } = await import('vue')
    const r = ref(null)
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(DataPort, { ref: r }) })
    app.mount(host)
    await nextTick()
    port = r.value
  }

  it('設定（以前の管理）には取り込む・書き出すの入口を置かない', async () => {
    await mountPage()
    expect(topRows()).toEqual([])
  })

  it('「データ管理」で、取り込む種類（品目・過去の納品・過去の棚卸）と書き出しを選べる', async () => {
    await mountPort()
    expect(sheet()).toBeNull()
    port.open('data'); await nextTick()
    expect(sheetRows()).toEqual(['品目', '過去の納品', '過去の棚卸', 'Excel・CSV に書き出す'])
  })

  it('「データ管理」の書き出しで、品目・棚卸結果・発注の記録・入出庫の記録と、サーバーの記録（やること・チェック表・変更）を選べる', async () => {
    await mountPort()
    port.open('data'); await nextTick()
    ;[...document.body.querySelectorAll('.mm-row')].at(-1).click(); await nextTick()
    expect(rowTitles('.ex .ex-tx b')).toEqual(['品目', '棚卸結果', '発注の記録', '入出庫の記録', 'やること', 'チェック表の記録', '変更の記録'])
  })

  it('「帳票」で種類を押すと確認のページ。戻るで帳票の一覧へ（User 2026-12-07）', async () => {
    const { consumeModalLayerBack } = await import('../composables/appMenuState.js')
    await mountPort()
    port.open('reports'); await nextTick()
    expect(document.body.querySelector('.rv'), '選ぶまでは確認のページを出さない').toBeNull()
    const k = [...document.body.querySelectorAll('.rpp-k')].find(b => b.textContent.includes('棚卸表'))
    k.click(); await nextTick()
    expect(document.body.querySelector('.rv')).not.toBeNull()
    expect(document.body.querySelector('.rv-h b').textContent).toBe('棚卸表')
    expect(consumeModalLayerBack()).toBe(true); await nextTick()
    expect(document.body.querySelector('.rv')).toBeNull()
    expect(document.body.querySelector('.rpp'), '帳票の一覧は残る').not.toBeNull()
  })

  it('戻る操作は、画面を閉じる前にシートを閉じる', async () => {
    const { consumeModalLayerBack } = await import('../composables/appMenuState.js')
    await mountPort()
    port.open('data'); await nextTick()
    expect(consumeModalLayerBack()).toBe(true)
    await nextTick()
    expect(sheet()).toBeNull()
  })
})

describe('品目をすべて削除（控えめに・User決定 2026-11-09）', () => {
  it('いちばん下の小さな文字だけ。押すと店舗コードの欄が開き、✕で閉じる', async () => {
    await mountPage()
    expect(host.querySelector('.mm-del-input')).toBeNull()
    const open = host.querySelector('.mm-del-open')
    expect(open.textContent).toContain('品目をすべて削除')
    await click(open)
    expect(host.querySelector('.mm-del-input')).not.toBeNull()
    expect(host.querySelector('.mm-del-btn').disabled).toBe(true)
    await click(host.querySelector('.mm-block.danger [aria-label="閉じる"]'))
    expect(host.querySelector('.mm-del-input')).toBeNull()
  })
})
