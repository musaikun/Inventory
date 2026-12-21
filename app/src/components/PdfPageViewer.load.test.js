/**
 * PDFを開いて親へ渡すもの（読み方向の座標のトークン・文字の当たり判定・失敗の知らせ）。
 *
 * 列指定（ImportMapper）と表へ均す画面（PdfGridSetup）は、ここで開いた1回の結果だけを使う。
 * 座標の作り方がずれると、紙の上で押した文字と読む列が食い違う。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const pdf = vi.hoisted(() => ({
  pages: [],          // [{ rotate, items, renderError }]
  openError: null,
  lastOptions: null,
  destroyed: 0,
}))

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  getDocument: (opts) => {
    pdf.lastOptions = opts
    return {
      promise: pdf.openError
        ? Promise.reject(pdf.openError)
        : Promise.resolve({
            numPages: pdf.pages.length,
            getPage: async (n) => {
              const pg = pdf.pages[n - 1]
              return {
                rotate: pg.rotate,
                getViewport: ({ scale }) => ({ width: 600 * scale, height: 800 * scale, transform: [scale, 0, 0, -scale, 0, 800 * scale] }),
                render: () => ({ promise: pg.renderError ? Promise.reject(pg.renderError) : Promise.resolve() }),
                getTextContent: async () => ({ items: pg.items }),
              }
            },
          }),
      // pdfjs 6 は文書に destroy を持たない。片付けは読み込みの task から
      destroy: async () => { pdf.destroyed++ },
    }
  },
  // 画面上の位置は「viewport の変形を掛けた後」。ここでは見分けがつくよう決まった値にする
  Util: { transform: (_v, t) => [1, 0, 0, 1, t[4] + 1000, t[5] + 2000] },
}))

const it_ = (str, x, y, width, height) => ({ str, transform: [1, 0, 0, 1, x, y], width, height })

let app = null, host = null, events = null

async function mount() {
  const { default: PdfPageViewer } = await import('./PdfPageViewer.vue')
  const file = new File(['x'], 'a.pdf', { type: 'application/pdf' })
  file.arrayBuffer = async () => new ArrayBuffer(8)
  host = document.createElement('div')
  document.body.appendChild(host)
  events = { loaded: [], error: [], boxes: [] }
  app = createApp({
    render: () => h(PdfPageViewer, {
      file,
      onLoaded: (v) => events.loaded.push(v),
      onError: (v) => events.error.push(v),
      onBoxes: (v) => events.boxes.push(v),
    }, {
      overlay: ({ boxes }) => h('i', { class: 'ov-count' }, String(boxes.length)),
    }),
  })
  app.mount(host)
}

async function waitFor(cond, label = '条件') {
  for (let i = 0; i < 400; i++) {
    if (cond()) return
    await nextTick()
    if (i % 20 === 19) await new Promise(r => setTimeout(r, 0))
  }
  throw new Error(label + ' が満たされませんでした')
}

beforeEach(() => {
  pdf.pages = []
  pdf.openError = null
  pdf.lastOptions = null
  pdf.destroyed = 0
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null })

describe('PdfPageViewer が開いて渡すもの', () => {
  it('全ページのトークンを読み方向の座標で1回だけ渡す（空の文字は捨てる・前後の空白は落とす）', async () => {
    pdf.pages = [
      { rotate: 0, items: [it_(' 品名 ', 30, 750, 18, 9), it_('  ', 40, 740, 5, 5), it_('単価', 90, 750)] },
      { rotate: 90, items: [it_('箱', 100, 200, 6, 7)] },
    ]
    await mount()
    await waitFor(() => events.loaded.length === 1, 'loaded')
    expect(events.loaded[0]).toEqual({
      pageCount: 2,
      readingPages: [
        { rotate: 0, tokens: [
          { text: '品名', x: 30, y: 750, w: 18, h: 9 },
          { text: '単価', x: 90, y: 750, w: 0, h: 0 },
        ] },
        // 90°の紙は (x, y) → (y, -x)
        { rotate: 90, tokens: [{ text: '箱', x: 200, y: -100, w: 6, h: 7 }] },
      ],
    })
  })

  it('閉じたら読み込みの task を1回だけ片付ける', async () => {
    pdf.pages = [{ rotate: 0, items: [] }]
    await mount()
    await waitFor(() => events.loaded.length === 1, 'loaded')
    expect(pdf.destroyed).toBe(0)
    app.unmount(); app = null
    expect(pdf.destroyed).toBe(1)
  })

  it('開くときは安全な設定を渡す（PDF の中のコードを動かさない）', async () => {
    pdf.pages = [{ rotate: 0, items: [] }]
    await mount()
    await waitFor(() => events.loaded.length === 1, 'loaded')
    expect(pdf.lastOptions).toMatchObject({ isEvalSupported: false, enableXfa: false, cMapPacked: true })
    expect(pdf.lastOptions.data).toBeInstanceOf(Uint8Array)
  })

  it('今のページの文字の当たり判定を渡す（小さすぎる字も押せる大きさにする）', async () => {
    pdf.pages = [{ rotate: 0, items: [it_('品名', 30, 750, 60, 20), it_('x', 5, 6, 0, 0), it_('', 1, 1, 1, 1)] }]
    await mount()
    await waitFor(() => events.boxes.length === 1, 'boxes')
    // jsdom では枠の幅が 0 なので 340 として測る → (340 - 2) / 600
    const scale = 338 / 600
    const [a, b] = events.boxes[0]
    expect(events.boxes[0]).toHaveLength(2)
    expect(a.text).toBe('品名')
    expect(a.x).toBe(30)
    expect(a.y).toBe(750)
    expect(a.left).toBe(1030)
    expect(a.w).toBeCloseTo(60 * scale)
    expect(a.h).toBeCloseTo(20 * scale)
    expect(a.top).toBeCloseTo(2750 - 20 * scale)
    // 幅は 8 まで、高さは 11 まで広げる（高さが無い字は 10 として扱う）
    expect(b.w).toBe(8)
    expect(b.h).toBe(11)
    expect(b.top).toBeCloseTo(2006 - 10 * scale)
    await waitFor(() => host.querySelector('.ov-count')?.textContent === '2', '重ねる側にも同じ当たり判定')
  })

  it('ページを送ると、そのページの当たり判定を渡し直す', async () => {
    pdf.pages = [
      { rotate: 0, items: [it_('一', 1, 1, 10, 10)] },
      { rotate: 0, items: [it_('二', 1, 1, 10, 10), it_('三', 2, 2, 10, 10)] },
    ]
    await mount()
    await waitFor(() => events.boxes.length === 1, 'boxes')
    host.querySelectorAll('.page-nav button')[1].click()
    await waitFor(() => events.boxes.length === 2, '2ページ目の boxes')
    expect(events.boxes[1].map(b => b.text)).toEqual(['二', '三'])
  })

  it('開けなかったら、理由を添えて知らせる', async () => {
    pdf.openError = new Error('壊れています')
    await mount()
    await waitFor(() => events.error.length === 1, 'error')
    expect(events.error[0]).toBe('PDFの表示に失敗しました。壊れています')
    expect(host.querySelector('.pdf-error').textContent).toBe('PDFの表示に失敗しました。壊れています')
    expect(events.loaded).toHaveLength(0)
    await waitFor(() => !host.querySelector('.pdf-busy'), '待ちの表示が消える')
  })

  it('描けなかったら、理由を添えて知らせる（トークンは先に渡してある）', async () => {
    pdf.pages = [{ rotate: 0, items: [it_('品名', 1, 1, 1, 1)], renderError: new Error('描画できません') }]
    await mount()
    await waitFor(() => events.error.length === 1, 'error')
    expect(events.error[0]).toBe('ページの描画に失敗しました。描画できません')
    expect(events.loaded).toHaveLength(1)
    expect(events.boxes).toHaveLength(0)
    await waitFor(() => !host.querySelector('.pdf-busy'), '待ちの表示が消える')
  })

  it('1枚だけのときはページ送りも案内も出さない', async () => {
    pdf.pages = [{ rotate: 0, items: [] }]
    await mount()
    await waitFor(() => events.loaded.length === 1, 'loaded')
    expect(host.querySelector('.page-nav').textContent.trim()).toBe('1 ページ')
    expect(host.querySelectorAll('.page-nav button')).toHaveLength(0)
    expect(host.querySelector('.pdf-hint').textContent.trim()).toBe('2本指で拡大・縮小')
  })

  it('縮小はボタンで 60% まで（そこで押せなくなる）', async () => {
    pdf.pages = [{ rotate: 0, items: [] }]
    await mount()
    await waitFor(() => events.loaded.length === 1, 'loaded')
    const minus = host.querySelectorAll('.zoom-nav button')[0]
    for (let i = 0; i < 2; i++) { minus.click(); await nextTick() }
    await waitFor(() => host.querySelector('.zoom-nav span').textContent === '60%', '60%')
    expect(minus.disabled).toBe(true)
  })
})
