// 招待（SyncModal）: 最初の画面・端末名の入力・招待を始める（再接続／続き／新しい棚卸）・受付を止める・共有・QR・参加者・退出。
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { seen } from '../test-stubs/seen.js'

const H = vi.hoisted(() => ({ calls: [], confirmAnswer: true, asked: [], createFails: false, roomFails: false, activeExists: false }))
vi.mock('./LineIcon.vue', async () => {
  const { h: hh } = await import('vue')
  return { default: { props: ['name'], setup: p => () => hh('i', { 'data-icon': p.name, 'data-ic': p.name }) } }
})
vi.mock('qrcode', () => ({ default: { toDataURL: async url => { H.calls.push(['qr', url]); return 'data:image/png;base64,QR' } } }))
vi.mock('../composables/askConfirm.js', () => ({ askConfirm: async o => { H.asked.push(o); return H.confirmAnswer } }))
vi.mock('../composables/useSync.js', async () => {
  const { reactive, ref, computed } = await import('vue')
  const S = globalThis.__syncM = {
    state: reactive({ guestsClosed: false, sessionId: '', isSessionActive: false, error: '' }),
    participantList: ref([]),
    mode: ref('idle'),
  }
  return {
    useSync: () => ({
      state: S.state,
      participantList: S.participantList,
      isHost: computed(() => S.mode.value === 'host'),
      isGuest: computed(() => S.mode.value === 'guest'),
      createRoom: async type => {
        H.calls.push(['createRoom', type])
        if (H.roomFails) throw new Error('x')
        S.mode.value = 'host'
      },
      leaveRoom: () => { H.calls.push(['leaveRoom']); S.mode.value = 'idle' },
      getShareUrl: () => (S.mode.value === 'idle' ? '' : 'https://x.test/j/ABCD'),
    }),
    setGuestsClosed: v => { H.calls.push(['guestsClosed', v]); S.state.guestsClosed = v },
  }
})
vi.mock('../composables/useDeviceId.js', async () => {
  const { ref } = await import('vue')
  const deviceName = globalThis.__devName = ref('厨房')
  return { deviceName, setDeviceName: n => { H.calls.push(['setName', n]); deviceName.value = n } }
})
vi.mock('../composables/useAuth.js', async () => {
  const { ref } = await import('vue')
  const isAuthenticated = globalThis.__authed = ref(true)
  return {
    isAuthenticated,
    createSession: async type => {
      H.calls.push(['createSession', type])
      if (H.activeExists) throw Object.assign(new Error('進行中の棚卸があります'), { code: 'active_exists' })
      if (H.createFails) throw new Error('down')
      return { id: 'new-sess' }
    },
  }
})
vi.mock('../composables/useSession.js', async () => {
  const { ref } = await import('vue')
  const pendingSession = globalThis.__pending = ref(null)
  return {
    useSession: () => ({
      pendingSession,
      markActive: async n => { H.calls.push(['markActive', n]) },
      begin: s => { H.calls.push(['begin', s.id]) },
    }),
  }
})

let app = null
let host = null
let ev = []
const G = () => globalThis

async function mount(props = {}) {
  const { default: Sync } = await import('./SyncModal.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({
    render: () => h(Sync, {
      ...props,
      onClose: () => ev.push('close'),
      onNewSession: p => ev.push(['newSession', p]),
      onViewMember: p => ev.push(['viewMember', p.id]),
    }),
  })
  app.mount(host)
  await flush()
}
async function flush() { for (let i = 0; i < 6; i++) { await nextTick(); await Promise.resolve() } }
const $ = s => host.querySelector(s)
const $$ = s => [...host.querySelectorAll(s)]
const text = s => seen($(s))
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await flush() }
const btn = label => $$('button').find(b => b.textContent.includes(label))
const calls = name => H.calls.filter(c => c[0] === name)

beforeEach(() => {
  const S = G().__syncM
  if (S) {
    Object.assign(S.state, { guestsClosed: false, sessionId: '', isSessionActive: false, error: '' })
    S.participantList.value = []
    S.mode.value = 'idle'
    G().__devName.value = '厨房'
    G().__authed.value = true
    G().__pending.value = null
  }
  H.calls = []; H.asked = []; H.confirmAnswer = true; H.createFails = false; H.roomFails = false; H.activeExists = false
  ev = []
})
afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('最初の画面', () => {
  it('棚卸と発注で言葉を変える。端末名が無ければ知らせる', async () => {
    await mount()
    expect(text('.sheet-title')).toBe('複数デバイスで棚卸')
    expect(text('.sync-main-btn')).toBe('[link] 棚卸に招待する')
    expect($('.sync-warn')).toBeNull()
    app.unmount(); host.remove()
    G().__devName.value = ''
    await mount({ roomType: 'order' })
    expect(text('.sheet-title')).toBe('複数デバイスで発注')
    expect(text('.sync-intro')).toContain('同時に発注を行うと')
    expect($('.sync-warn')).not.toBeNull()
  })

  it('もうホスト・ゲストならその画面から開く', async () => {
    G().__syncM.mode.value = 'host'
    await mount()
    expect(text('.sheet-title')).toBe('招待する')
    app.unmount(); host.remove()
    G().__syncM.mode.value = 'guest'
    await mount()
    expect(text('.sheet-title')).toBe('参加中')
  })

  it('CTA から開いたら招待を自動で始める（ホスト・ゲストのときは始めない）', async () => {
    await mount({ autoCreate: true })
    expect(calls('createRoom')).toEqual([['createRoom', 'stock']])
    expect(text('.sheet-title')).toBe('招待する')
    app.unmount(); host.remove(); H.calls = []
    G().__syncM.mode.value = 'guest'
    await mount({ autoCreate: true })
    expect(calls('createRoom')).toEqual([])
  })

  it('外側と「戻る」で閉じる', async () => {
    await mount()
    await click($('.modal-overlay'))
    expect(ev).toEqual(['close'])
  })
})

describe('端末名', () => {
  it('端末名が無いと先に名前を訊き、空なら止め、入れたら名前を付けて招待を始める', async () => {
    G().__devName.value = ''
    await mount()
    await click($('.sync-main-btn'))
    expect(text('.sheet-title')).toBe('端末名を設定')
    expect(calls('createRoom')).toEqual([])
    const input = $('.name-input')
    input.value = '   '; input.dispatchEvent(new Event('input'))
    await click(btn('設定して続行'))
    expect(text('.msg.error')).toBe('端末名を入力してください')
    input.value = ' Aさん '; input.dispatchEvent(new Event('input'))
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }))
    await flush()
    expect(calls('setName')).toEqual([['setName', 'Aさん']])
    expect(calls('createRoom')).toEqual([['createRoom', 'stock']])
    expect(text('.sheet-title')).toBe('招待する')
  })

  it('キャンセルで最初の画面へ戻る（招待は始めない）', async () => {
    G().__devName.value = ''
    await mount()
    await click($('.sync-main-btn'))
    await click(btn('キャンセル'))
    expect(text('.sheet-title')).toBe('複数デバイスで棚卸')
    expect(calls('createRoom')).toEqual([])
  })
})

describe('招待を始める', () => {
  it('ログイン中で続きの棚卸が無ければ、新しい棚卸を作って知らせ、QR を出す', async () => {
    await mount({ roomType: 'order' })
    await click($('.sync-main-btn'))
    expect(calls('createRoom')).toEqual([['createRoom', 'order']])
    expect(calls('createSession')).toEqual([['createSession', 'order']])
    expect(calls('begin')).toEqual([['begin', 'new-sess']])
    expect(ev).toEqual([['newSession', { sessionId: 'new-sess', isResume: false }]])
    expect(calls('qr')).toEqual([['qr', 'https://x.test/j/ABCD']])
    expect($('.qr-img').getAttribute('src')).toBe('data:image/png;base64,QR')
  })

  it('続きの棚卸があればそれを使い、途中なら進行中に戻す', async () => {
    G().__pending.value = { id: 'p1', status: 'incomplete', itemCount: 12 }
    await mount()
    await click($('.sync-main-btn'))
    expect(calls('createSession')).toEqual([])
    expect(calls('markActive')).toEqual([['markActive', 12]])
    expect(ev).toEqual([['newSession', { sessionId: 'p1', isResume: false }]])
  })

  it('続きが進行中なら進行中に戻さない。品目数が無ければ 0', async () => {
    G().__pending.value = { id: 'p1', status: 'active' }
    await mount()
    await click($('.sync-main-btn'))
    expect(calls('markActive')).toEqual([])
    G().__pending.value = { id: 'p2', status: 'incomplete' }
    G().__syncM.mode.value = 'idle'
    app.unmount(); host.remove(); H.calls = []
    await mount()
    await click($('.sync-main-btn'))
    expect(calls('markActive')).toEqual([['markActive', 0]])
  })

  it('棚卸を終えた後なら、続きがあっても新しく作る', async () => {
    G().__pending.value = { id: 'p1', status: 'incomplete' }
    await mount({ isInventoryCompleted: true })
    await click($('.sync-main-btn'))
    expect(calls('createSession')).toEqual([['createSession', 'stock']])
    expect(ev).toEqual([['newSession', { sessionId: 'new-sess', isResume: false }]])
  })

  it('ルームの棚卸と続きの棚卸が同じなら再接続として知らせない', async () => {
    G().__pending.value = { id: 'p1', status: 'active' }
    Object.assign(G().__syncM.state, { isSessionActive: true, sessionId: 'p1' })
    await mount()
    await click($('.sync-main-btn'))
    expect(ev).toEqual([])
    expect(text('.sheet-title')).toBe('招待する')
  })

  it('ID が同じでもルームが進行中でなければ知らせる', async () => {
    G().__pending.value = { id: 'p1', status: 'active' }
    Object.assign(G().__syncM.state, { isSessionActive: false, sessionId: 'p1' })
    await mount()
    await click($('.sync-main-btn'))
    expect(ev).toEqual([['newSession', { sessionId: 'p1', isResume: false }]])
  })

  it('ルームが進行中でも ID が違えば新しく知らせる', async () => {
    G().__pending.value = { id: 'p1', status: 'active' }
    Object.assign(G().__syncM.state, { isSessionActive: true, sessionId: 'old' })
    await mount()
    await click($('.sync-main-btn'))
    expect(ev).toEqual([['newSession', { sessionId: 'p1', isResume: false }]])
  })

  it('ログインしていなければ ID 無しで知らせる。作るのに失敗しても ID 無しで続ける', async () => {
    G().__authed.value = false
    G().__pending.value = { id: 'p1', status: 'incomplete' }
    await mount()
    await click($('.sync-main-btn'))
    expect(calls('createSession')).toEqual([])
    expect(ev).toEqual([['newSession', { sessionId: '', isResume: false }]])
    app.unmount(); host.remove(); ev = []
    G().__authed.value = true
    G().__pending.value = null
    G().__syncM.mode.value = 'idle'
    H.createFails = true
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await mount()
    await click($('.sync-main-btn'))
    expect(ev).toEqual([['newSession', { sessionId: '', isResume: false }]])
    expect(text('.sheet-title')).toBe('招待する')
  })

  it('別の端末で棚卸が始まっていたら、ルームを出て続きからの再開を促す（進行中は店に1つ・User 2027-01-01）', async () => {
    H.activeExists = true
    await mount({ autoCreate: true })
    expect(calls('leaveRoom')).toHaveLength(1)
    expect(ev).toEqual([])
    expect(host.textContent).toContain('進行中の棚卸があります')
  })

  it('ルームを作れなければ理由を出して最初の画面のまま', async () => {
    H.roomFails = true
    await mount()
    await click($('.sync-main-btn'))
    expect(text('.msg.error')).toBe('[alert] 招待を始められませんでした')
    H.calls = []
    G().__syncM.state.error = 'つながりません'
    await click($('.sync-main-btn'))
    expect(text('.msg.error')).toBe('[alert] つながりません')
    expect(ev).toEqual([])
    expect(text('.sheet-title')).toBe('複数デバイスで棚卸')
  })
})

describe('招待する画面', () => {
  async function openHost(people = []) {
    G().__syncM.participantList.value = people
    await mount()
    await click($('.sync-main-btn'))
    ev = []
  }

  it('受付を止めるときはゲストの数を添えて確かめる。やめれば変えない', async () => {
    await openHost([{ id: 'h', name: '店長', isHost: true, isMe: true }, { id: 'g1', name: 'A', isHost: false }, { id: 'g2', name: 'B', isHost: false }])
    expect(text('.accepting-status')).toBe('参加を受け付け中')
    H.confirmAnswer = false
    await click($('.accepting-btn'))
    expect(H.asked[0].title).toBe('ゲストの受付を止めますか？')
    expect(H.asked[0].body).toBe('招待リンク／QRでは入れなくなります。\n入っているゲスト（2人）は退室します。\n店のスタッフはこのまま続けられます。')
    expect(calls('guestsClosed')).toEqual([])
    H.confirmAnswer = true
    await click($('.accepting-btn'))
    expect(calls('guestsClosed')).toEqual([['guestsClosed', true]])
    expect($('.accepting-card').classList.contains('closed')).toBe(true)
    expect(text('.accepting-status')).toBe('ゲストの受付を止めています')
    expect($('.share-section')).toBeNull()
    expect($('.qr-toggle-btn')).toBeNull()
    // 再開は確かめない
    H.asked = []
    await click($('.accepting-btn'))
    expect(H.asked).toEqual([])
    expect(calls('guestsClosed')).toEqual([['guestsClosed', true], ['guestsClosed', false]])
    expect($('.share-section')).not.toBeNull()
  })

  it('ゲストがいなければ退室の一文を入れない', async () => {
    await openHost([{ id: 'h', name: '店長', isHost: true }])
    await click($('.accepting-btn'))
    expect(H.asked[0].body).toBe('招待リンク／QRでは入れなくなります。\n店のスタッフはこのまま続けられます。')
  })

  it('リンクを押すとコピーして、少しの間だけ✓', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await openHost()
    expect(text('.share-url-text')).toBe('https://x.test/j/ABCD')
    await click($('.share-url-row'))
    expect(writeText).toHaveBeenCalledWith('https://x.test/j/ABCD')
    expect($('.share-url-copy i').dataset.icon).toBe('check')
    vi.advanceTimersByTime(1499); await flush()
    expect($('.share-url-copy i').dataset.icon).toBe('check')
    vi.advanceTimersByTime(1); await flush()
    expect($('.share-url-copy i').dataset.icon).toBe('copy')
  })

  it('LINE とメールで招待の文を付けて送る', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    await openHost()
    await click($('.share-btn-line'))
    expect(open).toHaveBeenCalledWith(
      'https://line.me/R/msg/text/?' + encodeURIComponent('棚卸への招待です。下記リンクから参加してください。\nhttps://x.test/j/ABCD'),
      '_blank', 'noopener',
    )
    const loc = { href: '' }
    vi.spyOn(window, 'location', 'get').mockReturnValue(loc)
    await click($('.share-btn-mail'))
    expect(loc.href).toBe('mailto:?subject=' + encodeURIComponent('棚卸への招待') + '&body=' + encodeURIComponent('棚卸への招待です。下記リンクから参加してください。\n\nhttps://x.test/j/ABCD'))
  })

  it('端末の共有があれば「共有」ボタンを出して使う', async () => {
    const share = vi.fn(async () => {})
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    try {
      G().__syncM.participantList.value = []
      await mount({ roomType: 'order' })
      await click($('.sync-main-btn'))
      await click($('.share-btn-native'))
      expect(share).toHaveBeenCalledWith({ title: '発注への招待', text: '発注への招待です。下記リンクから参加してください。', url: 'https://x.test/j/ABCD' })
    } finally {
      delete navigator.share
    }
  })

  it('共有が無ければ「共有」ボタンを出さない', async () => {
    await openHost()
    expect($('.share-btn-native')).toBeNull()
  })

  it('QR は閉じたり開いたりできる', async () => {
    await openHost()
    expect($('.qr-wrap')).not.toBeNull()
    expect(text('.qr-toggle-btn')).toBe('[up] QRコードを閉じる')
    await click($('.qr-toggle-btn'))
    expect($('.qr-wrap')).toBeNull()
    expect(text('.qr-toggle-btn')).toBe('[qr] QRコードを表示')
    await click($('.qr-toggle-btn'))
    expect($('.qr-wrap')).not.toBeNull()
    expect(calls('qr').length).toBe(1)
  })

  it('参加者を並べ、押すとその人の変更履歴へ（閉じる）', async () => {
    await openHost([
      { id: 'h', name: '店長', isMe: true, isDone: false, isHost: true },
      { id: 'g1', name: 'A', isMe: false, isDone: true },
    ])
    expect(text('.participants-title')).toBe('参加者（2名）')
    const items = $$('.participant-item')
    expect(items.map(i => seen(i))).toEqual(['店長あなた作業中[right]', 'A[check] 完了[right]'])
    expect(items[0].querySelector('.participant-dot').classList.contains('me')).toBe(true)
    expect(items[1].querySelector('.participant-dot').classList.contains('done')).toBe(true)
    await click(items[1])
    expect(ev).toEqual([['viewMember', 'g1'], 'close'])
  })

  it('押した参加者は actorId などを付けたまま渡す（変更履歴は actorId で探す）', async () => {
    const person = { id: 'g1', actorId: 'staff-9', name: 'A', isMe: false, isDone: false }
    G().__syncM.participantList.value = [person]
    G().__syncM.mode.value = 'host'
    const got = []
    const { default: Sync } = await import('./SyncModal.vue')
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(Sync, { onViewMember: q => got.push(q) }) })
    app.mount(host)
    await flush()
    await click($('.participant-item'))
    expect(got).toEqual([person])
  })

  it('「棚卸に戻る」で閉じる', async () => {
    await openHost()
    await click(btn('棚卸に戻る'))
    expect(ev).toEqual(['close'])
  })
})

describe('参加中（ゲスト）', () => {
  it('参加者を出し、退出するとルームを出て最初の画面へ', async () => {
    G().__syncM.mode.value = 'guest'
    G().__syncM.participantList.value = [{ id: 'g', name: '自分', isMe: true }]
    await mount({ roomType: 'order' })
    expect(text('.connect-status')).toBe('同期中')
    expect(text('.participants-title')).toBe('参加者（1名）')
    await click($('.participant-item'))
    expect(ev).toEqual([['viewMember', 'g'], 'close'])
    ev = []
    await click(btn('発注に戻る'))
    expect(ev).toEqual(['close'])
    await click(btn('退出する'))
    expect(calls('leaveRoom')).toEqual([['leaveRoom']])
    expect(text('.sheet-title')).toBe('複数デバイスで発注')
  })
})
