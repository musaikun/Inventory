// 直前の非表示を戻す帯（HideUndoBar.vue）: offer で出て、9 秒・✕・「元に戻す」で消える。戻すときだけ undo を出す。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, ref, nextTick } from 'vue'
import HideUndoBar from './HideUndoBar.vue'

let app = null, host = null, undone = []
const api = ref(null)
// 消えるときの動き（Transition）は jsdom では終わらないので、出ていく途中のものは消えたと見る
const bar = () => host.querySelector('.undo-bar:not(.undo-leave-active)')
const btn = (sel) => host.querySelector(sel)

beforeEach(() => {
  vi.useFakeTimers()
  undone = []
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(HideUndoBar, { ref: api, onUndo: (n) => undone.push(n) }) })
  app.mount(host)
})
afterEach(() => { app.unmount(); host.remove(); vi.useRealTimers() })

describe('HideUndoBar', () => {
  it('offer で品目の名前を出し、「元に戻す」で undo(name)', async () => {
    expect(bar()).toBeNull()
    api.value.offer('トマト')
    await nextTick()
    expect(bar().textContent).toContain('「トマト」を一覧から非表示にしました')
    btn('.undo-btn').click()
    await nextTick()
    expect(bar()).toBeNull()
    expect(undone).toEqual(['トマト'])
  })

  it('✕ は戻さずに閉じる', async () => {
    api.value.offer('トマト')
    await nextTick()
    btn('.undo-x').click()
    await nextTick()
    expect(bar()).toBeNull()
    expect(undone).toEqual([])
  })

  it('出るのは直前の1件。9 秒で消える', async () => {
    api.value.offer('トマト')
    vi.advanceTimersByTime(5000)
    api.value.offer('なす')
    vi.advanceTimersByTime(8999)
    await nextTick()
    expect(bar().textContent).toContain('なす')
    vi.advanceTimersByTime(1)
    await nextTick()
    expect(bar()).toBeNull()
  })
})
