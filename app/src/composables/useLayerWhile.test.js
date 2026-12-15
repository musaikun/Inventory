// 部品の中で開くシートも、端末の戻るで閉じる（積み忘れると終了の確認が出た・User報告 2026-12-05・並べ方）
import { describe, it, expect } from 'vitest'
import { createApp, h, ref, nextTick } from 'vue'
import { useLayerWhile } from './useEscapeKey.js'
import { consumeModalLayerBack, modalLayerCount } from './appMenuState.js'

describe('useLayerWhile', () => {
  it('開いている間だけ層に積み、戻るで閉じる。閉じたら外す', async () => {
    const open = ref(false)
    const host = document.createElement('div')
    const app = createApp({ setup() { useLayerWhile(() => open.value, () => { open.value = false }); return () => h('div') } })
    app.mount(host)
    const base = modalLayerCount.value
    open.value = true; await nextTick()
    expect(modalLayerCount.value).toBe(base + 1)
    expect(consumeModalLayerBack()).toBe(true)
    await nextTick()
    expect(open.value).toBe(false)
    expect(modalLayerCount.value).toBe(base)
    open.value = true; await nextTick()
    app.unmount()
    expect(modalLayerCount.value).toBe(base)
  })
})
