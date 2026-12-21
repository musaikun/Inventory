// バーコードの読み取り: 読めたとき・閉じたときにカメラを止める（@zxing/browser は decodeFromConstraints が返す controls で止める）
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const Z = vi.hoisted(() => ({ stop: vi.fn(), cb: null, resolve: null }))
vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatReader: class {
    decodeFromConstraints(_c, _v, cb) { Z.cb = cb; return new Promise(r => { Z.resolve = () => r({ stop: Z.stop }) }) }
  },
}))

let app = null, host = null
const tick = async () => { for (let i = 0; i < 6; i++) await nextTick(); await new Promise(r => setTimeout(r, 0)) }
async function mount(onScanned = () => {}) {
  const { default: BarcodeScanner } = await import('./BarcodeScanner.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(BarcodeScanner, { onScanned }) }); app.mount(host); await tick()
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; Z.stop.mockClear(); Z.cb = null; Z.resolve = null })

describe('カメラを止める', () => {
  it('閉じる（画面から外す）とカメラを止める', async () => {
    await mount(); Z.resolve(); await tick()
    app.unmount(); app = null
    expect(Z.stop).toHaveBeenCalledTimes(1)
  })
  it('読めたら知らせてカメラを止める', async () => {
    const got = []
    await mount(t => got.push(t)); Z.resolve(); await tick()
    Z.cb({ getText: () => '4901234567890' })
    expect(got).toEqual(['4901234567890'])
    expect(Z.stop).toHaveBeenCalledTimes(1)
  })
  it('カメラが立ち上がる前に閉じても、立ち上がったところで止める', async () => {
    await mount()
    app.unmount(); app = null
    Z.resolve(); await tick()
    expect(Z.stop).toHaveBeenCalledTimes(1)
  })
})
