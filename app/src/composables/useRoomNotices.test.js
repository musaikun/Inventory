// ルームからの知らせと競合（composables/useRoomNotices.js）。
// 同期の口は差し替え、届いた知らせに何を出し・競合をどう決めて配信するかを見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, reactive } from 'vue'

const m = vi.hoisted(() => ({ cb: {} }))
vi.mock('./useConfig.js', () => ({ useConfig: () => ({ addItem: m.addItem, serializeConfigData: () => 'CFG' }) }))
vi.mock('./useInventory.js', () => ({ useInventory: () => ({ setItem: m.setItem }) }))
vi.mock('./useSync.js', () => {
  const on = (k) => (f) => { m.cb[k] = f }
  return {
    setDoneCallback: on('done'), setMessageCallback: on('message'), setParticipantJoinCallback: on('join'),
    setParticipantLeaveCallback: on('leave'), setConflictCallback: on('conflict'), setConflictQueueCallback: on('queue'),
    setConflictNotifyCallback: on('notify'), setNameTakenCallback: on('nameTaken'), setRemoteUpdateCallback: on('remote'),
    broadcastConfig: (...a) => m.sent.push(['config', ...a]),
    broadcastItemAddResponse: (...a) => m.sent.push(['itemRes', ...a]),
    dismissItemAddRequest: (...a) => m.sent.push(['dismissReq', ...a]),
    broadcastUpdate: (...a) => m.sent.push(['update', ...a]),
    broadcastMessage: (...a) => m.sent.push(['msg', ...a]),
    dismissConflict: (...a) => m.sent.push(['dismissConflict', ...a]),
  }
})
vi.mock('./useDeviceId.js', async () => { const { ref } = await import('vue'); return { deviceName: ref('厨房'), setDeviceName: (n) => m.sent.push(['name', n]) } })
const st = await import('./sessionScreenState.js')
const { useRoomNotices } = await import('./useRoomNotices.js')

let d, api
function setup({ sync = false, host = false } = {}) {
  st.resetSessionScreenState()
  Object.assign(m, { sent: [], addItem: vi.fn(), setItem: vi.fn() })
  d = {
    syncActive: ref(sync), syncIsHost: ref(host), showToast: vi.fn(), showChat: ref(false), showChatNotif: vi.fn(),
    markActivity: vi.fn(), _localAudit: vi.fn(),
  }
  api = useRoomNotices(d)
}
beforeEach(() => setup())

describe('useRoomNotices: 知らせ', () => {
  it('完了の報告とチャットは知らせの帯に出す。チャットを開いていれば出さない', () => {
    m.cb.done('佐藤', false)
    m.cb.done('', true)
    expect(d.showChatNotif.mock.calls.map(c => c[0])).toEqual(['佐藤 が棚卸完了を報告しました ✓', '棚卸が締められました。入力を終了してください。'])
    m.cb.message({ text: 'こんにちは', senderName: '佐藤' })
    d.showChat.value = true
    m.cb.message({ text: '見えない', senderName: '佐藤' })
    expect(d.showChatNotif).toHaveBeenLastCalledWith('こんにちは', '佐藤')
  })

  it('他の人の更新は稼働とみなして知らせる', () => {
    m.cb.remote('トマト', null, '', '')
    expect(d.markActivity).toHaveBeenCalled()
    expect(d.showToast).toHaveBeenCalledWith('他のメンバー: 「トマト」を削除', 2800, 'update')
  })

  it('端末名が重なったら前の名前に戻す', () => {
    m.cb.nameTaken('前の名前')
    expect(m.sent).toEqual([['name', '前の名前']])
  })

  it('競合のキューを画面の状態へ渡す', () => {
    m.cb.queue([{ ingredient: 'トマト' }])
    expect(st.conflictQueue.value).toEqual([{ ingredient: 'トマト' }])
  })

  it('ゲストからの競合の知らせは、ホストだけが同じ品目に5秒に1回チャットへ書く', () => {
    m.cb.notify('トマト')
    expect(m.sent).toEqual([])
    setup({ host: true })
    m.cb.notify('トマト'); m.cb.notify('トマト')
    expect(m.sent).toEqual([['msg', '「トマト」で同時入力が発生しました']])
  })
})

describe('useRoomNotices: 競合の解決と品目の追加の願い', () => {
  const c = { ingredient: 'トマト', local: { qty: 2, unit: '個' }, remoteQty: 3.1, remoteUnit: '箱' }

  it('合計で決めたら記録して配信し、チャットにも書く', () => {
    setup({ sync: true })
    api.onResolveConflict(c, 'sum')
    expect(m.setItem).toHaveBeenCalledWith('トマト', 5.1, '個', false, '厨房')
    expect(m.sent).toEqual([
      ['update', 'トマト', 5.1, '個', '厨房', false], ['dismissConflict', 'トマト'], ['msg', '「トマト」: 合計（5.1個）で確定 — 厨房'],
    ])
  })

  it('ひとりなら相手の値を記録だけ付ける', () => {
    api.onResolveConflict(c, 'theirs')
    expect(d._localAudit).toHaveBeenCalledWith('トマト', 'overwrite', 3.1, 3.1, '箱')
    expect(m.sent).toEqual([['dismissConflict', 'トマト']])
  })

  it('品目の追加を認めたら足して設定を配信し、断ったら返事だけする', () => {
    api.approveItemAdd({ requestId: 'r1', name: 'なす', unit: '本' })
    expect(m.addItem).toHaveBeenCalledWith('なす', null, null, '本', null)
    api.rejectItemAdd({ requestId: 'r2', name: 'きゅうり' })
    expect(m.sent).toEqual([['config', 'CFG'], ['itemRes', 'r1', true, 'なす'], ['dismissReq', 'r1'], ['itemRes', 'r2', false, 'きゅうり'], ['dismissReq', 'r2']])
  })
})
