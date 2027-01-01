// ホームのショートカット（最大9枚・説明文なし・品目リスト整理とデータ。User決定 2026-10-26・名前は 2026-10-28）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('../composables/useStore.js', async (orig) => ({ ...(await orig()), loadTasksFromD1: vi.fn(async () => []) }))

let app = null, host = null, events = []
const tick = async () => { for (let i = 0; i < 6; i++) await nextTick() }
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const card = label => [...host.querySelectorAll('.ht-sc')].find(b => b.querySelector('b').textContent === label)
const sheetBtn = label => [...document.body.querySelectorAll('.ht-sh button')].find(b => b.textContent.includes(label))
async function mountTop(props = {}) {
  const { default: HomeTop } = await import('./HomeTop.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeTop, { onGo: k => events.push(k), ...props }) }); app.mount(host); await tick()
}
async function seedItems(tagged) {
  const { useConfig } = await import('../composables/useConfig.js')
  const { config, setAxisName } = useConfig()
  config.order = ['キャベツ', 'トマト', '牛乳', '卵']
  if (tagged != null) {
    setAxisName(0, '保管場所')
    config.tagsA = Object.fromEntries(config.order.slice(0, tagged).map(n => [n, ['冷蔵庫']]))
  }
}
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.resetModules(); events = [] })
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = '' })

describe('権限とメニュー（User 2027-01-01）', () => {
  async function as(groups) {
    localStorage.setItem('_auth_token', 'tok')
    localStorage.setItem('_auth_staff', JSON.stringify({ id: 'st1', name: '佐藤', role: 'arbeit', grants: { v: 2, groups } }))
    await seedItems(null)
    await mountTop()
    return [...host.querySelectorAll('button.ht-sc b')].map(b => b.textContent)
  }
  it('在庫の権限が1つも無い人には、在庫のメニューも履歴も AI とつなぐも出さない', async () => {
    const got = await as([])
    for (const x of ['品目・在庫', '棚卸', '発注', '品目整理', '在庫の履歴', '帳票', '取り込み', 'レポート', 'スタッフ', 'AI とつなぐ']) expect(got).not.toContain(x)
    expect(got).toContain('業務管理')
    expect(got).toContain('設定')
  })
  it('在庫管理の人には在庫のメニューを出す。管理者だけの物は出さない', async () => {
    const got = await as(['inventory'])
    for (const x of ['品目・在庫', '棚卸', '発注', '在庫の履歴']) expect(got).toContain(x)
    for (const x of ['取り込み', 'スタッフ', 'AI とつなぐ']) expect(got).not.toContain(x)
  })
})

describe('ホームのショートカット', () => {
  it('棚卸の最中は品目・在庫のアイコンの中に鍵（在庫を直せない・User 2026-12-05）', async () => {
    await seedItems(null)
    await mountTop()
    expect(card('品目・在庫').querySelector('.ht-lock')).toBeNull()
    app.unmount(); host.remove()
    await mountTop({ activeSession: { id: 's1', type: 'stock' } })
    expect(card('品目・在庫').querySelector('.ht-ic .ht-lock')).not.toBeNull()
    expect(card('品目・在庫').getAttribute('aria-label')).toContain('棚卸の最中')
  })
  it('品目整理: 非表示の候補があれば数を出し、押すと「非表示」から候補のページへ（D-067）', async () => {
    await seedItems(null)
    const { useConfig } = await import('../composables/useConfig.js')
    useConfig().markHideCandidate('卵', '佐藤')
    await mountTop()
    expect(card('品目整理').querySelector('.ht-bd').textContent).toBe('非表示候補 1')
    await click(card('品目整理'))
    const b = [...document.body.querySelectorAll('.ht-sh-b')].find(x => x.textContent.includes('非表示'))
    expect(b.textContent).toContain('候補 1')
    await click(b)
    expect(events).toEqual(['hidden'])
  })
  it('説明文を出さない。帳票と取り込みは別の2枚で、押すとそのまま開く（User決定 2026-12-04）', async () => {
    await seedItems(null)
    await mountTop()
    expect(host.querySelector('.ht-sc small')).toBeNull()
    expect(card('データ')).toBeUndefined()
    await click(card('帳票'))
    await click(card('取り込み'))
    expect(events).toEqual(['export', 'import'])
    expect(document.body.querySelector('.ht-sh')).toBeNull()
  })

  it('品目整理: 導線がまだ無ければ「順番 未設定」。押すと 導線作成／品目並び替え の2択で、導線作成から導線の振り分けへ（User決定 2026-10-30）', async () => {
    await seedItems(null)
    await mountTop()
    const c = card('品目整理')
    expect(c.querySelector('.ht-bd').textContent).toBe('数える順 まだ')
    await click(c)
    expect(document.body.querySelector('.ht-sh').textContent).toContain('並びを作成')
    const { showAxisAssign, axisAssignInitial, axisAssignUnassigned } = await import('../composables/appMenuState.js')
    await click(sheetBtn('導線作成'))
    expect(showAxisAssign.value).toBe(true)
    expect(axisAssignInitial.value).toBe(2)
    expect(axisAssignUnassigned.value).toBe(false)
  })

  it('品目整理: 導線に入っていない品目があれば数を出し、押すとその品目だけで開く', async () => {
    await seedItems(null)
    const { useConfig, ROUTE } = await import('../composables/useConfig.js')
    const cfg = useConfig()
    cfg.addAxisGroup(ROUTE, '冷蔵庫')
    cfg.addItemToGroup(ROUTE, 'キャベツ', '冷蔵庫')
    await mountTop()
    expect(card('品目整理').querySelector('.ht-bd').textContent).toBe('導線 3')
    // 非表示の候補もあると、まとめずに印を2つ並べる（User 2026-12-07）
    cfg.markHideCandidate('卵', '佐藤')
    await tick()
    expect([...card('品目整理').querySelectorAll('.ht-bd')].map(x => x.textContent)).toEqual(['導線 3', '非表示候補 1'])
    cfg.unmarkHideCandidates(['卵'])
    await click(card('品目整理'))
    await click(sheetBtn('導線に入っていない品目'))
    const { axisAssignInitial, axisAssignUnassigned } = await import('../composables/appMenuState.js')
    expect(axisAssignInitial.value).toBe(2)
    expect(axisAssignUnassigned.value).toBe(true)
    app.unmount(); host.remove()
    for (const n of ['トマト', '牛乳', '卵']) cfg.addItemToGroup(ROUTE, n, '冷蔵庫')
    await mountTop()
    expect(card('品目整理').querySelector('.ht-bd'), '全部入っていれば印なし').toBeNull()
  })

  it('並びを作成: 分類が無ければ名前の入力 → 作成で振り分けへ', async () => {
    await seedItems(null)
    await mountTop()
    await click(card('品目整理'))
    await click(sheetBtn('並びを作成'))
    const add = sheetBtn('作成する')
    expect(add.disabled).toBe(true)
    expect(document.body.querySelector('.ht-sh-chips')).toBeNull()   // 名前の例のチップは出さない（User 2026-12-05）
    const inp = document.body.querySelector('.ht-sh-in')
    inp.value = '仕入先'; inp.dispatchEvent(new Event('input', { bubbles: true })); await tick()
    await click(add)
    const { useConfig } = await import('../composables/useConfig.js')
    expect(useConfig().config.axisNames[0]).toBe('仕入先')
    const { showAxisAssign, axisAssignInitial } = await import('../composables/appMenuState.js')
    expect(showAxisAssign.value).toBe(true)
    expect(axisAssignInitial.value).toBe(0)
  })

  it('並び替えに「保管場所」があって導線が無ければ、1回だけ導線にするか訊く', async () => {
    await seedItems(2)
    await mountTop()
    await click(card('品目整理'))
    expect(document.body.querySelector('.ht-sh').textContent).toContain('「保管場所」は、棚卸で歩く順番ですか')
    await click(sheetBtn('導線にする'))
    const { useConfig } = await import('../composables/useConfig.js')
    const { config } = useConfig()
    expect(config.axisGroupsR, '一覧に無い割り当ても場所になる').toEqual(['冷蔵庫'])
    expect(config.tagsR['キャベツ']).toEqual(['冷蔵庫'])
    expect(config.axisNames[0]).toBe('')
    expect(document.body.querySelector('.ht-sh').textContent).toContain('導線作成')
  })

  it('始まっている棚卸: だれかがルームにいれば「進行中」で輪が回る。いなければ「中断中」（User決定 2026-10-27）', async () => {
    const session = { id: 's1', type: 'stock', status: 'active', startedAt: new Date().toISOString() }
    await mountTop({ activeSession: session, live: { isActive: true, sessionId: 's1', participants: [{ name: '佐藤' }] } })
    expect(card('棚卸').querySelector('.ht-bd').textContent).toBe('数えています')
    expect(card('棚卸').querySelector('.ht-spin')).not.toBeNull()
    app.unmount(); host.remove()
    await mountTop({ activeSession: session, live: { isActive: true, sessionId: 's1', participants: [] } })
    expect(card('棚卸').querySelector('.ht-bd').textContent).toBe('中断中')
    expect(card('棚卸').querySelector('.ht-spin')).toBeNull()
    expect(card('棚卸').getAttribute('aria-label')).toBe('棚卸（中断中）を続ける')
  })

  it('品目が無い店には最初の一歩（取り込む／数えながら登録）を出す。品目がある店には出さない（User 2026-11-13）', async () => {
    const got = []
    await mountTop({ firstRun: true, onFirstImport: () => got.push('import'), onFirstCount: () => got.push('count') })
    const first = host.querySelector('.ht-first')
    expect(first.textContent).toContain('まず、品目を用意します')
    const [imp, cnt] = first.querySelectorAll('button')
    await click(imp); await click(cnt)
    expect(got).toEqual(['import', 'count'])
    app.unmount(); host.remove()
    await mountTop()
    expect(host.querySelector('.ht-first')).toBeNull()
  })

  it('最初の一歩は、その人ができるものだけ出す。どちらもできない人には出さない', async () => {
    const acts = async groups => {
      app?.unmount(); host?.remove(); vi.resetModules()
      localStorage.setItem('_auth_token', 't')
      localStorage.setItem('_auth_staff', JSON.stringify({ id: 'st1', name: '田中', role: 'arbeit', grants: { v: 2, groups } }))
      await mountTop({ firstRun: true })
      return [...host.querySelectorAll('.ht-first button')].map(b => b.firstChild.textContent)
    }
    expect(await acts(['inventory', 'tasks'])).toEqual(['数えながら登録する'])
    expect(await acts(['data'])).toEqual(['ファイルから取り込む'])
    expect(await acts(['tasks'])).toEqual([])
    expect(host.querySelector('.ht-first')).toBeNull()
  })
})
