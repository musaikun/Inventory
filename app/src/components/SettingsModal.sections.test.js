/**
 * 設定シートの各項目（端末名・天気・操作の説明・表示のリセット・アプリ情報・
 * 利用状況の共有・規約・アカウント）と、取込の入口の周り（復元・取り消し・
 * PDF・保留中のファイル）を画面から確かめる。
 *
 * 取込の列指定そのものは SettingsModal.import.test.js が見る。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const m = vi.hoisted(() => ({
  confirm: vi.fn(),
  geo: vi.fn(),
  asked: vi.fn(),
  off: vi.fn(),
  setConsent: vi.fn(),
  analyticsEnabled: false,
  consent: null,
  wx: null,
  pdf: null,
  grid: null,
}))

vi.mock('../composables/askConfirm.js', async (orig) => ({ ...await orig(), askConfirm: m.confirm }))
vi.mock('../composables/useWeather.js', async (orig) => {
  const { reactive } = await import('vue')
  m.wx = reactive({ loc: null })
  return {
    ...await orig(),
    useWeather: () => ({ state: m.wx, requestGeolocation: m.geo }),
    markWeatherAsked: m.asked,
    disableWeather: m.off,
  }
})
vi.mock('../utils/analytics.js', async (orig) => {
  const { ref } = await import('vue')
  return {
    ...await orig(),
    get ANALYTICS_ENABLED() { return m.analyticsEnabled },
    analyticsConsent: (m.consent = ref('denied')),
    setAnalyticsConsent: m.setConsent,
  }
})
// PDFの画面は pdf.js を読む。ここで見たいのは受け渡しだけなので、受け口だけの部品にする
vi.mock('./PdfImporterModal.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['initialFile'],
      emits: ['close', 'imported', 'mapColumns'],
      setup(props, { emit }) {
        m.pdf = { props, emit }
        return () => h('div', { class: 'pdf-stub' })
      },
    },
  }
})
vi.mock('./PdfGridSetup.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['file', 'pages', 'initial'],
      emits: ['close', 'ready'],
      setup(props, { emit }) {
        m.grid = { props, emit }
        return () => h('div', { class: 'grid-stub' })
      },
    },
  }
})

let app = null
let host = null
let events = []

async function mount(props = {}) {
  const { default: Settings } = await import('./SettingsModal.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  events = []
  app = createApp({
    render: () => h(Settings, {
      ...props,
      onClose: () => events.push(['close']),
      onOpenUpgrade: (msg) => events.push(['openUpgrade', msg]),
      onRestoreInventory: (rows) => events.push(['restoreInventory', rows]),
    }),
  })
  app.mount(host)
  await nextTick()
}

const macrotask = () => new Promise(r => setTimeout(r, 0))
const settle = async (n = 6) => {
  for (let i = 0; i < n; i++) { await nextTick(); await macrotask() }
}
const button = (label) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(label))
const labels = () => [...host.querySelectorAll('.device-label, .danger-label')].map(e => e.textContent.trim())
const title = () => host.querySelector('.sheet-title').textContent.trim()
const names = (evs) => evs.map(e => e[0])

async function chooseFile(selector, text, filename, type = 'text/csv') {
  const input = host.querySelector(selector)
  if (!input) throw new Error(`input not found: ${selector}`)
  const file = new File([text], filename, { type })
  file.text = async () => text
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await settle()
  return file
}

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
  m.confirm.mockReset()
  m.geo.mockReset()
  m.asked.mockReset()
  m.off.mockReset()
  m.setConsent.mockReset()
  m.analyticsEnabled = false
  if (m.consent) m.consent.value = 'denied'
  if (m.wx) m.wx.loc = null
  m.pdf = null
  m.grid = null
})
afterEach(() => {
  app?.unmount()
  host?.remove()
  app = null; host = null
  localStorage.clear()
})

describe('どの項目を出すか', () => {
  it('各種設定はまとめて出し、取込の入口は出さない', async () => {
    await mount({ section: 'general' })
    expect(title()).toBe('各種設定')
    expect(labels()).toEqual([
      '端末名（マルチデバイス同期の準備）', '通知', 'カレンダーの天気', '操作の説明',
      '表示の不具合をリセット', 'アプリ情報', '匿名の利用状況の共有', '法的情報・サポート',
    ])
    expect(host.querySelector('.drop-zone')).toBeNull()
  })

  it('1項目ずつ開くと、その項目だけを出す', async () => {
    await mount({ section: 'weather' })
    expect(title()).toBe('カレンダーの天気')
    expect(labels()).toEqual(['カレンダーの天気'])
  })

  it('知らない項目名は「品目の設定」とし、何も出さない', async () => {
    await mount({ section: 'axis' })
    expect(title()).toBe('品目の設定')
    expect(labels()).toEqual([])
    expect(host.querySelector('.drop-zone')).toBeNull()
  })

  it('all は取込と各項目を両方出す', async () => {
    await mount({ section: 'all' })
    expect(title()).toBe('品目の設定')
    expect(host.querySelector('.drop-zone')).toBeTruthy()
    expect(labels()).toContain('端末名（マルチデバイス同期の準備）')
  })

  it('各項目の題', async () => {
    const want = {
      import: '品目のインポート', device: '端末名', push: '通知', hints: '操作の説明',
      cache: '表示の不具合をリセット', info: 'アプリ情報', analytics: '匿名の利用状況の共有',
      legal: '規約・プライバシー・サポート', account: 'アカウントの削除',
    }
    for (const [section, t] of Object.entries(want)) {
      await mount({ section })
      expect(title(), section).toBe(t)
      app.unmount(); host.remove()
    }
    app = null; host = null
  })

  it('閉じるボタンと外側のタップで閉じる', async () => {
    await mount({ section: 'info' })
    button('閉じる').click()
    host.querySelector('.modal-overlay').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(names(events)).toEqual(['close', 'close'])
  })
})

describe('端末名', () => {
  it('入力を離れると保存し、閉じない', async () => {
    await mount({ section: 'device' })
    const input = host.querySelector('.device-input')
    input.value = '厨房'
    input.dispatchEvent(new Event('input'))
    input.dispatchEvent(new Event('blur'))
    const { storedDeviceName } = await import('../composables/useDeviceId.js')
    expect(storedDeviceName.value).toBe('厨房')
    expect(events).toEqual([])
  })

  it('保存ボタンとEnterは、保存して閉じる', async () => {
    await mount({ section: 'device' })
    const input = host.querySelector('.device-input')
    input.value = 'ホール'
    input.dispatchEvent(new Event('input'))
    button('保存').click()
    const { storedDeviceName } = await import('../composables/useDeviceId.js')
    expect(storedDeviceName.value).toBe('ホール')
    input.value = 'Aさん'
    input.dispatchEvent(new Event('input'))
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }))
    expect(storedDeviceName.value).toBe('Aさん')
    expect(names(events)).toEqual(['close', 'close'])
  })

  it('前に保存した名前が入っていて、端末IDの頭8文字を出す', async () => {
    localStorage.setItem('_device_name', '前の名前')
    const { deviceId, storedDeviceName } = await import('../composables/useDeviceId.js')
    storedDeviceName.value = '前の名前'
    await mount({ section: 'device' })
    expect(host.querySelector('.device-input').value).toBe('前の名前')
    expect(host.querySelector('.device-id-value').textContent).toBe(`${deviceId.slice(0, 8)}…`)
  })

  it('スタッフ・オーナーとしてログイン中は名前を変えさせない', async () => {
    localStorage.setItem('_auth_token', 'tok')
    localStorage.setItem('_auth_staff', JSON.stringify({ id: 'st_1', name: '鈴木', role: 'staff' }))
    await mount({ section: 'device' })
    expect(host.querySelector('.device-input')).toBeNull()
    expect(host.querySelector('.device-staff').textContent).toContain('鈴木')
    app.unmount(); host.remove()

    localStorage.removeItem('_auth_staff')
    vi.resetModules()
    await mount({ section: 'device' })
    expect(host.querySelector('.device-input')).toBeNull()
    expect(host.querySelector('.device-staff').textContent).toContain('オーナーとしてログイン中のため、どの端末でも記録には オーナー と出ます')
  })
})

describe('カレンダーの天気', () => {
  it('現在地で表示する。取得中はボタンを止め、終わったら訊いた印を付ける', async () => {
    let done
    m.geo.mockImplementation(() => new Promise(r => { done = r }))
    await mount({ section: 'weather' })
    expect(host.querySelector('.cache-note').textContent.trim()).toBe('表示していません')
    expect(button('表示しない')).toBeUndefined()
    button('現在地で表示する').click()
    await nextTick()
    expect(button('取得しています…').disabled).toBe(true)
    expect(m.asked).not.toHaveBeenCalled()
    m.wx.loc = { name: '渋谷' }
    done()
    await settle(2)
    expect(m.asked).toHaveBeenCalledTimes(1)
    expect(host.querySelector('.cache-note').textContent.trim()).toBe('表示中：渋谷')
    expect(button('現在地で更新').disabled).toBe(false)
  })

  it('取り直すときは前の理由を消す', async () => {
    m.geo.mockRejectedValueOnce(new Error('denied'))
    let done
    m.geo.mockImplementationOnce(() => new Promise(r => { done = r }))
    await mount({ section: 'weather' })
    button('現在地で表示する').click()
    await settle(2)
    expect(host.querySelector('.cache-note').textContent).toContain('取得できません')
    button('現在地で表示する').click()
    await nextTick()
    expect(host.querySelector('.cache-note').textContent).not.toContain('取得できません')
    done()
    await settle(2)
  })

  it('取得できなければ理由を出し、やめると理由を消す', async () => {
    m.geo.mockRejectedValue(new Error('denied'))
    await mount({ section: 'weather' })
    m.wx.loc = { name: '' }
    await nextTick()
    button('現在地で更新').click()
    await settle(2)
    expect(host.querySelector('.cache-note').textContent).toContain('表示中：現在地 ・ 位置情報を取得できませんでした')
    expect(m.asked).toHaveBeenCalledTimes(1)
    button('表示しない').click()
    await nextTick()
    expect(m.off).toHaveBeenCalledTimes(1)
    expect(m.asked).toHaveBeenCalledTimes(2)
    expect(host.querySelector('.cache-note').textContent).not.toContain('取得できません')
  })
})

describe('操作の説明', () => {
  it('消した説明が無ければ押せない', async () => {
    await mount({ section: 'hints' })
    const b = button('消した説明はありません')
    expect(b.disabled).toBe(true)
  })

  it('消した説明を元に戻す', async () => {
    const hints = await import('../composables/useHints.js')
    hints.dismissHint('a')
    hints.dismissHint('b')
    await mount({ section: 'hints' })
    button('消した説明 2件を元に戻す').click()
    await nextTick()
    expect(hints.hiddenHintCount.value).toBe(0)
    expect(button('消した説明はありません').disabled).toBe(true)
  })
})

describe('表示の不具合をリセット', () => {
  let unregister, cacheDelete
  beforeEach(() => {
    unregister = vi.fn(async () => true)
    cacheDelete = vi.fn(async () => true)
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { getRegistrations: async () => [{ unregister }, { unregister }] }, configurable: true,
    })
    window.caches = { keys: async () => ['a', 'b', 'c'], delete: cacheDelete }
  })
  afterEach(() => {
    delete navigator.serviceWorker
    delete window.caches
  })

  it('確かめて断れば何もしない', async () => {
    m.confirm.mockResolvedValue(false)
    await mount({ section: 'cache' })
    button('表示キャッシュを削除して再読込').click()
    await settle(2)
    expect(m.confirm).toHaveBeenCalledTimes(1)
    expect(m.confirm.mock.calls[0][0].ok).toBe('リセットする')
    expect(unregister).not.toHaveBeenCalled()
    expect(cacheDelete).not.toHaveBeenCalled()
  })

  it('確かめたら Service Worker と表示キャッシュを全部消す', async () => {
    m.confirm.mockResolvedValue(true)
    await mount({ section: 'cache' })
    button('表示キャッシュを削除して再読込').click()
    await settle(2)
    expect(unregister).toHaveBeenCalledTimes(2)
    expect(cacheDelete.mock.calls.map(c => c[0])).toEqual(['a', 'b', 'c'])
    const b = button('再読み込み中…')
    expect(b.disabled).toBe(true)
  })
})

describe('アプリ情報・規約', () => {
  it('バージョンを出す', async () => {
    const { default: pkg } = await import('../../package.json')
    await mount({ section: 'info' })
    expect(host.querySelector('.info-val').textContent).toContain(`v${pkg.version}`)
  })

  it('規約・プライバシー・サポートへのリンク', async () => {
    await mount({ section: 'legal' })
    const hrefs = [...host.querySelectorAll('.legal-link')].map(a => a.getAttribute('href'))
    expect(hrefs).toEqual(['./privacy.html', './terms.html', './support.html'])
  })
})

describe('匿名の利用状況の共有', () => {
  it('収集の準備ができていなければ押せない', async () => {
    await mount({ section: 'analytics' })
    expect(host.querySelector('.analytics-status').textContent.trim()).toBe('現在は収集していません')
    expect(host.querySelector('.analytics-disabled-note')).toBeTruthy()
    const t = host.querySelector('.notif-toggle')
    expect(t.disabled).toBe(true)
    t.click()
    expect(m.setConsent).not.toHaveBeenCalled()
  })

  it('同意していなければ OFF。押すと同意する', async () => {
    m.analyticsEnabled = true
    await mount({ section: 'analytics' })
    expect(host.querySelector('.analytics-status').textContent.trim()).toBe('送信しません')
    expect(host.querySelector('.analytics-disabled-note')).toBeNull()
    const t = host.querySelector('.notif-toggle')
    expect(t.textContent).toBe('OFF')
    expect(t.getAttribute('aria-pressed')).toBe('false')
    t.click()
    expect(m.setConsent).toHaveBeenCalledWith(true)
  })

  it('同意していれば ON。押すとやめる。送っている間は二度押せない', async () => {
    m.analyticsEnabled = true
    await import('../utils/analytics.js')
    m.consent.value = 'granted'
    let done
    m.setConsent.mockImplementation(() => new Promise(r => { done = r }))
    await mount({ section: 'analytics' })
    expect(host.querySelector('.analytics-status').textContent.trim()).toBe('同意済み・送信中')
    const t = host.querySelector('.notif-toggle')
    expect(t.textContent).toBe('ON')
    expect(t.classList.contains('on')).toBe(true)
    t.click()
    t.click()
    await nextTick()
    expect(m.setConsent).toHaveBeenCalledTimes(1)
    expect(m.setConsent).toHaveBeenCalledWith(false)
    expect(t.disabled).toBe(true)
    done()
    await settle(2)
    expect(t.disabled).toBe(false)
  })
})

describe('アカウントの削除', () => {
  it('参加中（ゲスト）には出さない', async () => {
    localStorage.setItem('_auth_token', 'tok')
    await mount({ section: 'account', isGuest: true })
    expect(host.querySelector('.danger-section')).toBeNull()
  })

  it('ログインしていなければ出さない', async () => {
    await mount({ section: 'account' })
    expect(host.querySelector('.danger-section')).toBeNull()
  })

  it('押すと設定を閉じて削除の画面を開く', async () => {
    localStorage.setItem('_auth_token', 'tok')
    await mount({ section: 'account' })
    button('アカウントを削除する').click()
    const { showDeleteAccount } = await import('../composables/appMenuState.js')
    expect(showDeleteAccount.value).toBe(true)
    expect(names(events)).toEqual(['close'])
  })
})

describe('取込の入口の周り', () => {
  it('参加中（ゲスト）は入口を出さず、まとめ役に任せると伝える', async () => {
    await mount({ section: 'import', isGuest: true })
    expect(host.querySelector('.guest-notice')).toBeTruthy()
    expect(host.querySelector('.drop-zone')).toBeNull()
  })

  it('品目の件数と、登録した品目かサンプルかを出す', async () => {
    const { useConfig } = await import('../composables/useConfig.js')
    const cfg = useConfig()
    cfg.setEmptyList()
    await mount({ section: 'import' })
    const bar = host.querySelector('.status-bar')
    expect(bar.classList.contains('custom')).toBe(true)
    expect(bar.textContent).toContain('登録している品目')
    expect(bar.textContent).toContain(`${cfg.itemCount.value}件`)
  })

  it('対応していないファイルは理由を出して止める', async () => {
    await mount({ section: 'import' })
    await chooseFile('input.import-file', 'x', 'photo.png', 'image/png')
    expect(host.querySelector('.msg.error').textContent).toContain('CSV / PDF / Excel ファイルを選択してください')
    expect(host.querySelector('.imp-q')).toBeNull()
  })

  it('ドロップでも同じ入口を通る', async () => {
    await mount({ section: 'import' })
    const zone = host.querySelector('.drop-zone')
    zone.dispatchEvent(new Event('dragover', { cancelable: true }))
    await nextTick()
    expect(zone.classList.contains('over')).toBe(true)
    zone.dispatchEvent(new Event('dragleave'))
    await nextTick()
    expect(zone.classList.contains('over')).toBe(false)
    const ev = new Event('drop', { cancelable: true })
    ev.dataTransfer = { files: [new File(['x'], 'a.png')] }
    zone.dispatchEvent(ev)
    await settle()
    expect(host.querySelector('.msg.error')).toBeTruthy()
  })

  it('棚卸中でなければ結果CSVからの復元を出さない', async () => {
    await mount({ section: 'import' })
    expect(host.querySelector('input.restore-file')).toBeNull()
  })

  it('棚卸結果CSVから数を戻し、閉じる', async () => {
    await mount({ section: 'import', canRestore: true })
    await chooseFile('input.restore-file', '日付,商品コード,品目名,単位,数量\n2026-12-01,A1,牛乳,本,3\n', 'result.csv')
    expect(names(events)).toEqual(['restoreInventory', 'close'])
    const rows = events[0][1]
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ name: '牛乳', qty: 3 })
  })

  it('読めない結果CSVは理由を出し、閉じない', async () => {
    await mount({ section: 'import', canRestore: true })
    await chooseFile('input.restore-file', '日付,商品コード,品目名,単位,数量\n2026-12-01,A1,牛乳,本,abc\n', 'result.csv')
    expect(events).toEqual([])
    expect(host.querySelector('.msg.error').textContent).toContain('そのまま読めない値')
  })

  it('品目が0件の画面で選んだファイルは、取込を開いたらそのまま読む', async () => {
    const { pendingImportFile } = await import('../composables/appMenuState.js')
    const f = new File(['品目名\n牛乳'], 'items.csv', { type: 'text/csv' })
    f.text = async () => '品目名\n牛乳'
    pendingImportFile.value = f
    await mount({ section: 'import' })
    await settle()
    expect(pendingImportFile.value).toBeNull()
    expect(host.querySelector('.imp-q')).toBeTruthy()
  })

  it('取込でない項目を開いたときは、選んだファイルを読まずに残す', async () => {
    const { pendingImportFile } = await import('../composables/appMenuState.js')
    const f = new File(['x'], 'items.csv')
    pendingImportFile.value = f
    await mount({ section: 'all' })
    await settle()
    expect(pendingImportFile.value).toBe(f)
    expect(host.querySelector('.imp-q')).toBeNull()
  })

  it('取り込んだ結果を件数で出し、取込前に戻せる', async () => {
    const { useConfig } = await import('../composables/useConfig.js')
    const cfg = useConfig()
    cfg.setEmptyList()
    await mount({ section: 'import' })
    await chooseFile('input.import-file', '品目名,単位\n牛乳,本\n卵,パック', 'items.csv')
    const rows = [...host.querySelectorAll('.peek.headerRow .peek-row')]
    if (!rows[0].classList.contains('picked')) { rows[0].querySelector('.peek-c').click(); await settle() }
    host.querySelector('.imp-next').click()
    await settle()
    host.querySelector('.imp-go').click()
    await settle()
    button('取り込む').click()
    await settle()
    const msg = host.querySelector('.msg.success')
    expect(msg.textContent).toContain('追加2件・更新0件。登録2件になりました')
    expect(cfg.config.order).toEqual(['牛乳', '卵'])
    button('取込前に戻す').click()
    await nextTick()
    expect(host.querySelector('.msg.success').textContent).toContain('取込前の品目に戻しました')
    expect(cfg.config.order).toEqual([])
  })
})

describe('PDF・Excel の画面との受け渡し', () => {
  it('PDFは表に均す画面を開き、その結果を確認画面へ流す', async () => {
    await mount({ section: 'import' })
    const file = await chooseFile('input.import-file', '%PDF', '請求書.pdf', 'application/pdf')
    expect(host.querySelector('.pdf-stub')).toBeTruthy()
    expect(m.pdf.props.initialFile).toBe(file)
    m.pdf.emit('imported', { csvText: '品目名,単位\n牛乳,本' })
    await settle()
    expect(host.querySelector('.pdf-stub')).toBeNull()
    expect(button('取り込む')).toBeTruthy()
    expect(host.querySelector('.imp-q')).toBeNull()
  })

  it('閉じると表に均す画面だけ閉じる', async () => {
    await mount({ section: 'import' })
    await chooseFile('input.import-file', '%PDF', 'a.pdf', 'application/pdf')
    m.pdf.emit('close')
    await nextTick()
    expect(host.querySelector('.pdf-stub')).toBeNull()
    expect(events).toEqual([])
  })

  it('列を指定する道では、均した表を列指定へ渡し、表の画面へ戻れる', async () => {
    await mount({ section: 'import' })
    const pdfFile = await chooseFile('input.import-file', '%PDF', 'a.pdf', 'application/pdf')
    m.pdf.emit('mapColumns', {
      csvText: '品目名,単位\n牛乳,本', filename: 'a.pdf', pdfFile,
      pdf: { fp: 'fp1', grid: { cols: 2 } }, pdfPages: [{ page: 1 }],
    })
    await settle()
    expect(host.querySelector('.pdf-stub')).toBeNull()
    expect(host.querySelector('.imp-q')).toBeTruthy()
    const back = host.querySelector('.imp-prev')
    expect(back).toBeTruthy()
    back.click()
    await settle()
    expect(host.querySelector('.imp-q')).toBeNull()
    expect(m.grid.props.file).toBe(pdfFile)
    expect(m.grid.props.pages).toEqual([{ page: 1 }])
    expect(m.grid.props.initial).toEqual({ cols: 2 })
    m.grid.emit('ready', { csvText: '品目名,単位\n卵,パック', grid: { cols: 3 } })
    await settle()
    expect(host.querySelector('.grid-stub')).toBeNull()
    expect(host.querySelector('.imp-q')).toBeTruthy()
    expect(host.textContent).toContain('卵')
    // もう一度戻ると、直した表の作り方から始まる
    host.querySelector('.imp-prev').click()
    await settle()
    expect(m.grid.props.initial).toEqual({ cols: 3 })
  })

  it('表の画面を閉じると列指定へ戻る', async () => {
    await mount({ section: 'import' })
    const pdfFile = await chooseFile('input.import-file', '%PDF', 'a.pdf', 'application/pdf')
    m.pdf.emit('mapColumns', { csvText: '品目名\n牛乳', pdfFile, pdfPages: [{ page: 1 }] })
    await settle()
    host.querySelector('.imp-prev').click()
    await settle()
    m.grid.emit('close')
    await settle()
    expect(host.querySelector('.grid-stub')).toBeNull()
    expect(host.querySelector('.imp-q')).toBeTruthy()
  })

  it('PDFでない列指定には戻る先が無い', async () => {
    await mount({ section: 'import' })
    await chooseFile('input.import-file', '%PDF', 'a.pdf', 'application/pdf')
    m.pdf.emit('mapColumns', { csvText: '品目名\n牛乳' })
    await settle()
    expect(host.querySelector('.imp-q')).toBeTruthy()
    expect(host.querySelector('.imp-prev')).toBeNull()
  })

  it('中身の無い受け渡しでは何も開かない', async () => {
    await mount({ section: 'import' })
    await chooseFile('input.import-file', '%PDF', 'a.pdf', 'application/pdf')
    m.pdf.emit('mapColumns', {})
    await settle()
    expect(host.querySelector('.pdf-stub')).toBeNull()
    expect(host.querySelector('.imp-q')).toBeNull()
  })
})
