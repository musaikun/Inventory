// 棚卸・発注の画面への受け渡し（composables/sessionScreenContext.js）。App が provide したものをそのまま受け、
// App の下でないところで使ったら黙って空で動かずに止まる。
import { describe, it, expect } from 'vitest'
import { createApp, h, defineComponent } from 'vue'
import { provideSessionScreen, useSessionScreen } from './sessionScreenContext.js'

function run(withProvide) {
  let got = null, err = null
  const Child = defineComponent({ setup() { try { got = useSessionScreen() } catch (e) { err = e } return () => h('div') } })
  const ctx = { actNoun: '棚卸' }
  const app = createApp({ setup() { if (withProvide) provideSessionScreen(ctx); return () => h(Child) } })
  app.config.warnHandler = () => {}
  app.mount(document.createElement('div'))
  app.unmount()
  return { got, err, ctx }
}

describe('sessionScreenContext', () => {
  it('App が渡したものを同じオブジェクトで受ける', () => {
    const { got, ctx } = run(true)
    expect(got).toBe(ctx)
  })
  it('App の下でなければ止まる', () => {
    expect(run(false).err?.message).toMatch(/provideSessionScreen/)
  })
})
