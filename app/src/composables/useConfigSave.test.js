// 品目リストの保存と受け取り（composables/useConfigSave.js）。
// 設定・同期・保存の口は差し替え、受けた設定の当て方と保存の待ち方を見る。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useConfig.js', () => ({
  useConfig: () => ({ clearConfig: () => m.calls.push(['clear']), serializeConfigData: () => ({ ...m.cfg }) }),
  applyRemoteConfig: (c) => { m.calls.push(['apply', c]); m.cfg = { ...c } },
  setConfigChangedCallback: (f) => { m.changed = f },
  noteConfigSplit: (v) => m.calls.push(['split', v]),
}))
vi.mock('./useSync.js', () => ({ setConfigCallback: (f) => { m.onConfig = f }, setResetConfigCallback: (f) => { m.onReset = f } }))
vi.mock('./useStore.js', () => ({
  saveConfigToD1: (c) => m.calls.push(['save', c]),
  queuePendingSave: (...a) => m.calls.push(['queue', ...a]),
  noteConfigBase: (c, v) => m.calls.push(['base', c, v]),
  setConfigRebaseHook: (f) => { m.rebase = f },
}))
const { useConfigSave } = await import('./useConfigSave.js')

let d, api
function setup({ sync = false, host = false } = {}) {
  Object.assign(m, { calls: [], cfg: { order: ['トマト'] } })
  d = { syncActive: ref(sync), syncIsHost: ref(host), showToast: vi.fn() }
  api = useConfigSave(d)
}
beforeEach(() => { vi.useFakeTimers(); setup() })
afterEach(() => vi.useRealTimers())

describe('useConfigSave', () => {
  it('ルームから届いた設定を当て、ゲストにだけ知らせる', () => {
    setup({ sync: true, host: false })
    m.onConfig({ order: ['なす'] })
    expect(m.calls).toEqual([['apply', { order: ['なす'] }]])
    expect(d.showToast).toHaveBeenCalledWith('品目一覧が更新されました', 3000, 'update')
    setup({ sync: true, host: true })
    m.onConfig({ order: ['なす'] })
    expect(d.showToast).not.toHaveBeenCalled()
  })

  it('ホストに品目リストが無ければ空に揃える', () => {
    m.onReset()
    expect(m.calls).toEqual([['clear']])
  })

  it('D1 の設定を当てて、前に受けた版として覚える', () => {
    api._adoptConfigFromD1({ order: ['なす'], _split: true, _version: 7 })
    expect(m.calls[0]).toEqual(['split', true])
    expect(m.calls.at(-1)).toEqual(['base', { order: ['なす'], _split: true, _version: 7 }, 7])
  })

  it('変わったら 2 秒待って保存し、続けて変われば1回にまとめる', () => {
    m.changed(); vi.advanceTimersByTime(1500); m.changed(); vi.advanceTimersByTime(1999)
    expect(m.calls).toEqual([])
    vi.advanceTimersByTime(1)
    expect(m.calls).toEqual([['save', { order: ['トマト'] }]])
  })

  it('すぐ保存すると待っている保存は消える', () => {
    m.changed()
    api._persistConfigToD1()
    vi.advanceTimersByTime(3000)
    expect(m.calls.filter(c => c[0] === 'save')).toHaveLength(1)
  })

  it('失効したら待っている保存だけをキューへ入れる', () => {
    api.queueConfigSave('ABC')
    expect(m.calls).toEqual([])
    m.changed()
    api.queueConfigSave('ABC')
    vi.advanceTimersByTime(3000)
    expect(m.calls).toEqual([['queue', 'config', { order: ['トマト'] }, { shopCode: 'ABC' }]])
  })

  it('保存の間に他の人が変えていたら、サーバーの設定に手元の変更を重ね直して保存する', () => {
    const sent = { order: ['トマト'] }
    m.cfg = { order: ['トマト', 'なす'] }        // 送った後に手元で なす を足した
    m.rebase({ order: ['トマト', 'きゅうり'] }, 9, sent)
    const applied = m.calls.filter(c => c[0] === 'apply').map(c => c[1].order)
    expect(applied[0]).toEqual(['トマト', 'きゅうり'])
    expect(applied[1]).toEqual(expect.arrayContaining(['トマト', 'きゅうり', 'なす']))
    expect(m.calls.some(c => c[0] === 'save')).toBe(true)
    expect(d.showToast).toHaveBeenCalledWith('他の端末の変更も取り込みました', 2500, 'update')
  })
})
