// 初回の使い方（OnboardingGuide.vue）: 棚卸の画面に初めて入ったときだけ出る。
// 発注では出さない。画面を離れたら畳むが、読んだことにはしない。「はじめる」で以後は出ない。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createApp, h, ref, nextTick } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import OnboardingGuide from './OnboardingGuide.vue'

let app = null, host = null
const view = ref('landing'), mode = ref('stock')
// 消えるときの動き（Transition）は jsdom では終わらないので、出ていく途中のものは消えたと見る
const card = () => host.querySelector('.onboard-overlay:not(.onboard-leave-active)')
const go = async (v) => { view.value = v; await nextTick(); await nextTick() }

beforeEach(() => {
  localStorage.clear()
  view.value = 'landing'; mode.value = 'stock'
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(OnboardingGuide, { view: view.value, mode: mode.value }) })
  app.mount(host)
})
afterEach(() => { app.unmount(); host.remove() })

describe('OnboardingGuide', () => {
  it('棚卸の画面に入ると出る。「はじめる」で閉じ、以後は出ない', async () => {
    expect(card()).toBeNull()
    await go('session')
    expect(card()).not.toBeNull()
    ;[...host.querySelectorAll('button')].find(b => b.textContent.includes('はじめる')).click()
    await nextTick()
    expect(card()).toBeNull()
    expect(localStorage.getItem(STORAGE_KEYS.onboarded)).toBe('1')
    await go('landing'); await go('session')
    expect(card()).toBeNull()
  })

  it('発注では出さない', async () => {
    mode.value = 'order'
    await go('session')
    expect(card()).toBeNull()
  })

  it('画面を離れたら畳むが、読んだことにはしない', async () => {
    await go('session')
    await go('landing')
    expect(localStorage.getItem(STORAGE_KEYS.onboarded)).toBeNull()
    await go('session')
    expect(card()).not.toBeNull()
  })
})
