import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { nextTick } from 'vue'
import { pushModalLayer, handleBack, openLayerKeys, initNavHistory, restoreLayers, registerRestorer, forgetScreens, _resetNav } from './nav.js'

let roots = 0
const onPop = () => handleBack({ onRoot: () => { roots++ } })
const settle = async () => { for (let i = 0; i < 6; i++) { await nextTick(); await new Promise(r => setTimeout(r, 0)) } }
const back = async () => { history.back(); await settle() }

beforeEach(() => {
  _resetNav(); roots = 0
  window.history.replaceState(null, '', '/'); initNavHistory()
  window.addEventListener('popstate', onPop)
})
afterEach(() => window.removeEventListener('popstate', onPop))

describe('nav: 戻るは直前に開いていたところへ', () => {
  it('開いた順に1つずつ閉じる', async () => {
    const a = pushModalLayer(() => a.release(), { key: 'sub:x' })
    const b = pushModalLayer(() => b.release(), { key: 'item:y' })
    expect(history.state.keys).toEqual(['sub:x', 'item:y'])
    await back()
    expect(openLayerKeys()).toEqual(['sub:x'])
    await back()
    expect(openLayerKeys()).toEqual([])
  })

  it('上を閉じたら下も一緒に閉じたとき、今の履歴を開いているものに合わせる', async () => {
    // 品目の情報（item）の上にシート（layer）。シートを閉じると品目の情報も閉じる
    const s = pushModalLayer(() => s.release(), { key: 'sub:x' })
    const i = pushModalLayer(() => i.release(), { key: 'item:y' })
    const sh = pushModalLayer(() => { sh.release(); i.release() }, { key: 'layer' })
    await back()
    expect(openLayerKeys()).toEqual(['sub:x'])
    expect(history.state.keys).toEqual(['sub:x'])
    await back()
    expect(openLayerKeys()).toEqual([])
    expect(roots).toBe(0)
  })

  it('ボタンで閉じた層の履歴は読み飛ばす', async () => {
    const a = pushModalLayer(() => a.release(), { key: 'sub:x' })
    const b = pushModalLayer(() => b.release(), { key: 'layer' })
    b.release()   // ボタンで閉じた（履歴は残る）
    await back()  // 履歴 [sub:x] に着く → 閉じるもの無し → 読み飛ばして sub:x を閉じる
    expect(openLayerKeys()).toEqual([])
    expect(roots).toBe(0)
  })

  it('閉じた層の履歴は、次に開くときに上書きして使う', async () => {
    const a = pushModalLayer(() => a.release(), { key: 'sub:x' })
    const b = pushModalLayer(() => b.release(), { key: 'layer' })
    b.release()
    const len = history.length
    const c = pushModalLayer(() => c.release(), { key: 'item:z' })
    expect(history.length).toBe(len)
    expect(history.state.keys).toEqual(['sub:x', 'item:z'])
  })
})

it('ログアウトで忘れると、次に読み込んでも前の画面を開き直さない', async () => {
  const opened = []
  registerRestorer('settings', () => opened.push('settings'))
  const a = pushModalLayer(() => a.release(), { key: 'settings' })
  a.release(); forgetScreens()
  await restoreLayers()
  expect(opened).toEqual([])
  await back(); expect(roots, '履歴は壊れず、いちばん下で終了の確認').toBe(1)
})
