// ルームに入る前の名前の入力（components/NameModal.vue）。入れた名前と誤りの印を App と分け合い、決定・取り消しを返す。
import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import NameModal from './NameModal.vue'

let app, host, st, ev
async function mount(init = {}) {
  ev = []
  st = reactive({ name: '', error: false, ...init })
  host = document.createElement('div')
  app = createApp({
    render: () => h(NameModal, {
      name: st.name, error: st.error,
      'onUpdate:name': v => { st.name = v }, 'onUpdate:error': v => { st.error = v },
      onConfirm: () => ev.push('confirm'), onCancel: () => ev.push('cancel'),
    }),
  })
  app.mount(host)
  await nextTick()
}
afterEach(() => app?.unmount())

describe('NameModal', () => {
  it('打つと名前が App へ届き、誤りの印が消える', async () => {
    await mount({ error: true })
    expect(host.querySelector('.name-modal-error')).not.toBe(null)
    const input = host.querySelector('input')
    input.value = '花子'; input.dispatchEvent(new Event('input'))
    await nextTick()
    expect(st.name).toBe('花子')
    expect(st.error).toBe(false)
    expect(host.querySelector('.name-modal-error')).toBe(null)
  })

  it('Enter と「参加する」で決定、「キャンセル」と外側で取り消し', async () => {
    await mount()
    host.querySelector('input').dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }))
    const btn = (t) => [...host.querySelectorAll('button')].find(b => b.textContent === t)
    btn('参加する').click(); btn('キャンセル').click()
    host.querySelector('.name-modal-overlay').click()
    expect(ev).toEqual(['confirm', 'confirm', 'cancel', 'cancel'])
  })
})
