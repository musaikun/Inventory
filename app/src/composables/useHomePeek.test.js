// 横に払うともう1枚あることを、はじめの1回だけ動いて見せる
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { createApp, h, ref, nextTick } from 'vue'
import { useHomePeek } from './useHomePeek.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

let app, el, top, moved, cancelled, page, peek
beforeEach(() => {
  vi.useFakeTimers(); localStorage.clear(); moved = []; cancelled = 0; page = ref(0)
  el = document.createElement('div'); el.append(document.createElement('div'), document.createElement('div')); document.body.append(el)
  for (const c of el.children) c.animate = f => { moved.push(f[1].transform); return { cancel: () => { cancelled++ }, finished: Promise.resolve() } }
  top = el
  document.elementFromPoint = () => top
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
})
afterEach(() => { app?.unmount(); el.remove(); delete document.elementFromPoint; vi.unstubAllGlobals(); vi.useRealTimers() })
function start() { app = createApp({ setup() { peek = useHomePeek(ref(el), page); return () => h('i') } }); app.mount(document.createElement('div')) }

it('起動の画面などが重なっている間は待ち、見えてから1回だけ動く', async () => {
  top = document.body
  start(); vi.advanceTimersByTime(3000); expect(moved).toEqual([])
  top = el.firstChild
  vi.advanceTimersByTime(5000)
  expect(moved).toEqual(['translateX(-72%)', 'translateX(-72%)'])
  await vi.runAllTimersAsync(); expect(el.style.scrollSnapType).toBe('')
  app.unmount(); start(); vi.advanceTimersByTime(3000); expect(moved, '次からは動かない').toHaveLength(2)
})
it('触るとやめる。メニューから始まったときは逆へ', () => {
  page.value = 1; start(); vi.advanceTimersByTime(1000)
  expect(moved[0]).toBe('translateX(72%)')
  peek.stop(); expect(cancelled).toBe(2)
})
it('先に自分で切り替えた人には見せない', async () => {
  start(); page.value = 1; await nextTick(); vi.advanceTimersByTime(3000)
  expect(moved).toEqual([]); expect(localStorage.getItem(STORAGE_KEYS.homePeek)).toBe('1')
})
