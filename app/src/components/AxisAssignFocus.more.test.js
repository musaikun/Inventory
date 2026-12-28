// 振り分け画面（AxisAssignFocus）の細かな約束。分ける前に、今の振る舞いを押さえる（REF-001）。
//   - 分け方の名前の欄・2つまで
//   - 導線の「まだ」と進み具合
//   - 分け方を切り替えたら、検索・直近・取り消し・並べ直しの印を持ち越さない
//   - 絞り込み（前回入力・未計測・新規・非表示）と検索の読み方・並び
//   - 長押しの選ぶ画面・タップ順・見つける・外す・取り消し
//   - 分類先の名前の変更・削除・ジャンルの並び
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { seen } from '../test-stubs/seen.js'

let app = null, host = null, cfg = null, ROUTE = 2
let events = []
const tick = async () => { for (let i = 0; i < 3; i++) await nextTick() }
const wait = (ms = 0) => new Promise(r => setTimeout(r, ms))
async function settle() { await tick(); await wait(40); await tick() }
async function click(el) {
  if (!el) throw new Error('押そうとした要素が見つかりません')
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await tick()
}
async function type(el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); await tick() }
const btn = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(label))
const chip = label => [...host.querySelectorAll('.af-chip-btn')].find(b => b.textContent.trim() === label)
const rows = () => [...host.querySelectorAll('.af-item[data-item]')]
const rowNames = () => rows().map(r => r.getAttribute('data-item'))
const rowOf = name => rows().find(r => r.getAttribute('data-item') === name)
const centre = () => host.querySelector('.af-gcard.on .af-gname')?.textContent.trim()
const flashText = () => host.querySelector('.af-flashbar')?.textContent ?? ''
const undoText = () => host.querySelector('.af-undobar')?.textContent ?? ''
const progText = () => host.querySelector('.af-prog-text').textContent.replace(/\s+/g, ' ')
const pickNames = () => [...host.querySelectorAll('.af-pick-opt')].map(b => b.querySelector('.af-pick-gname').textContent.trim())
const pickWhy = name => [...host.querySelectorAll('.af-pick-opt')]
  .find(b => b.querySelector('.af-pick-gname').textContent.trim() === name)
  ?.querySelector('.af-pick-why')?.textContent.trim() ?? ''
const catHeads = () => [...host.querySelectorAll('.af-cat-head')]
const catNames = () => catHeads().map(h2 => h2.querySelector('.af-cat-name').textContent.trim())
const catArrow = name => seen(catHeads().find(h2 => h2.querySelector('.af-cat-name').textContent.trim() === name)
  ?.querySelector('.af-cat-arrow'))

async function mount(props = {}) {
  const { default: Focus } = await import('./AxisAssignFocus.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({
    render: () => h(Focus, {
      initialAxis: 0,
      onHideItem: n => { events.push(['hide-item', n]); cfg.hideItem(n) },
      onUnhideItem: n => { events.push(['unhide-item', n]); cfg.unhideItem(n) },
      onHideItems: list => events.push(['hide-items', [...list]]),
      onUnhideItems: list => events.push(['unhide-items', [...list]]),
      ...props,
    }),
  })
  app.mount(host)
  await tick()
}
// 直近の棚卸。新しい順に渡す（日付は新しいほど後）
function seedSnaps(list) {
  const out = {}
  list.forEach((items, k) => {
    const d = `2026-10-${String(20 - k).padStart(2, '0')}`
    out[`s${k}`] = { sessionId: `s${k}`, date: d, savedAt: `${d}T01:00:00Z`, items: Object.entries(items).map(([item, qty]) => ({ item, qty })) }
  })
  localStorage.setItem('inventory_history_v1', JSON.stringify(out))
}
function touch(el, type, x, y = 0) {
  const ev = new Event(type, { bubbles: true, cancelable: true })
  ev.changedTouches = [{ clientX: x, clientY: y }]
  el.dispatchEvent(ev)
}
function pointer(el, type, x = 10, y = 10) {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
  Object.defineProperties(ev, { pointerId: { value: 1 }, isPrimary: { value: true } })
  el.dispatchEvent(ev)
}
async function contextMenu(name) {
  rowOf(name).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  await tick()
}
// 長押しで開いた直後の click を選択として拾わない守りがあるので、時間を空けてから選ぶ
async function choose(group) {
  await wait(420)
  const opt = [...host.querySelectorAll('.af-pick-opt')]
    .find(b => b.querySelector('.af-pick-gname').textContent.trim() === group)
  await click(opt)
}
async function openEdit() { await click(host.querySelector('.af-rail-btn.gear')) }
const erow = g => [...host.querySelectorAll('.af-erow')].find(r => r.querySelector('.af-ename').textContent.trim() === g)
// シートは click を capture で先に見る。Vue は「描いたのと同じミリ秒の click」を後の handler で無視するので、
// 開いたら少し待ってから中を押す
async function openSheetFor(g) {
  await openEdit()
  await click(erow(g).querySelector('.af-ecount'))
  await wait(5)
}
// 偽の時計は setTimeout だけ。Date まで止めると、上と同じ理由で click が無視される
const fakeTimeouts = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
// ホイールを1枚送り、rAF の減速が止まるまでフレームを送る
async function stepWheel(key = 'ArrowDown') {
  const stage = host.querySelector('.af-stage')
  stage.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  await frames()
}
async function frames(n = 60) {
  for (let i = 0; i < n; i++) {
    await new Promise(r => (globalThis.requestAnimationFrame || setTimeout)(r))
    await nextTick()
  }
}

beforeEach(async () => {
  localStorage.clear()
  vi.resetModules()
  events = []
  // jsdom は scrollIntoView を持たない（「確認」で一覧の行へ寄せる）
  Element.prototype.scrollIntoView = () => {}
  const m = await import('../composables/useConfig.js')
  ROUTE = m.ROUTE
  cfg = m.useConfig()
  cfg.setEmptyList()
})
afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null
  document.body.innerHTML = ''
  vi.useRealTimers()
})

function baseList() {
  cfg.addItem('トマト', 0, '', '個')
  cfg.addItem('レタス', 0, '', '個')
  cfg.addItem('豚バラ', 0, '', '個')
  cfg.setAxisName(0, '場所')
  cfg.addAxisGroup(0, '冷蔵庫')
  cfg.addAxisGroup(0, '冷凍庫')
}

describe('分け方の名前', () => {
  it('名前を直すときは今の名前が入っている', async () => {
    baseList()
    await mount()
    await click(host.querySelector('.af-title-edit'))
    expect(host.querySelector('.af-axis-dialog .af-dialog-input').value).toBe('場所')
  })

  it('作る途中でもう一方が埋まったら「2つまで」と言う', async () => {
    baseList()
    await mount()
    await click(host.querySelector('.af-switch-btn.add'))
    cfg.setAxisName(1, '仕入先')
    await tick()
    await type(host.querySelector('.af-axis-dialog .af-dialog-input'), '担当')
    await click(host.querySelector('.af-axis-dialog .af-dialog-ok'))
    expect(host.querySelector('.af-axis-dialog .af-dialog-err').textContent).toBe('グループは2つまでです')
  })
})

describe('導線の「まだ」と進み具合', () => {
  function routeList() {
    for (const n of ['牛乳', 'バター', '米']) cfg.addItem(n, 0, '', '個')
    cfg.addAxisGroup(ROUTE, '冷蔵庫')
    cfg.addAxisGroup(ROUTE, '冷凍庫')
  }

  it('場所が無い品目は「まだ」に数えない', async () => {
    routeList()
    cfg.setRouteMore('米', true)
    await mount({ initialAxis: ROUTE })
    expect(host.querySelector('.af-prog-more')).toBeNull()
  })

  it('「まだ」の品目は場所があっても済みに数えない。割合は四捨五入', async () => {
    routeList()
    cfg.addItemToGroup(ROUTE, '牛乳', '冷蔵庫')
    cfg.addItemToGroup(ROUTE, 'バター', '冷蔵庫')
    cfg.setRouteMore('バター', true)
    await mount({ initialAxis: ROUTE })
    expect(progText()).toContain('分けた品目 1 / 3')
    expect(progText()).toContain('33%')
    cfg.setRouteMore('バター', false)
    await tick()
    expect(progText()).toContain('67%')
  })

  it('［他の場所にもある］と答えると、「まだ」に残ると言う', async () => {
    routeList()
    await mount({ initialAxis: ROUTE })
    await click(rowOf('牛乳'))
    await click(btn('他の場所にもある'))
    expect(cfg.config.routeMore).toEqual(['牛乳'])
    expect(flashText()).toContain('全部の場所に入れるまで「まだ」に残ります')
  })

  it('まだ分けていない品目だけ: 意味の1行は導線の言い方。「まだ」の品目を上へ寄せる', async () => {
    routeList()
    cfg.addItemToGroup(ROUTE, '米', '冷蔵庫')
    cfg.setRouteMore('米', true)
    await mount({ initialAxis: ROUTE })
    await click(chip('まだ分けていない品目だけ'))
    expect(host.querySelector('.af-filter-note').textContent).toContain('「まだ」（他の場所にもある）')
    expect(rowNames()).toEqual(['米', '牛乳', 'バター'])
  })

  it('順番: 番号を押しても運ぶ準備にはしない（掴めるのは ⋮⋮ だけ）', async () => {
    routeList()
    cfg.addItemToGroup(ROUTE, '牛乳', '冷蔵庫')
    cfg.addItemToGroup(ROUTE, 'バター', '冷蔵庫')
    await mount({ initialAxis: ROUTE })
    await click(btn('順番'))
    const row = host.querySelector('.af-ord-row[data-item="牛乳"]')
    pointer(row.querySelector('.af-ord-pick'), 'pointerdown')
    expect(row.classList.contains('holding')).toBe(false)
    pointer(row.querySelector('.af-ord-pick'), 'pointerup')
    pointer(row.querySelector('.af-ord-handle'), 'pointerdown')
    expect(row.classList.contains('holding')).toBe(true)
    pointer(row.querySelector('.af-ord-handle'), 'pointerup')
  })
})

describe('分け方を切り替えたら持ち越さない', () => {
  function twoAxes() {
    baseList()
    cfg.setAxisName(1, '仕入先')
    cfg.addAxisGroup(1, '冷蔵庫')
    cfg.addAxisGroup(1, '乾物屋')
  }

  it('検索の文字を消す', async () => {
    twoAxes()
    await mount()
    await type(host.querySelector('.af-search'), 'トマ')
    await click(host.querySelector('.af-switch-btn'))
    expect(host.querySelector('.af-search').value).toBe('')
    expect(rowNames()).toEqual(['トマト', 'レタス', '豚バラ'])
  })

  it('直近に使った分類先を、もう一方の推薦に混ぜない', async () => {
    twoAxes()
    await mount()
    await contextMenu('トマト')
    await choose('冷蔵庫')
    await contextMenu('レタス')
    expect(pickWhy('冷蔵庫')).toBe('直近')
    await click(host.querySelector('.af-pick-close'))
    await click(host.querySelector('.af-switch-btn'))
    await contextMenu('レタス')
    expect(pickNames()).toContain('冷蔵庫')
    expect(pickWhy('冷蔵庫')).toBe('')
  })

  it('取り消しの帯を閉じる', async () => {
    twoAxes()
    cfg.addItemToGroup(0, 'トマト', '冷蔵庫')
    await mount()
    await openSheetFor('冷蔵庫')
    await click(btn('外す'))
    expect(undoText()).toContain('外しました')
    await click(host.querySelector('.af-sheet-close'))
    await click(host.querySelector('.af-edit-done'))
    await click(host.querySelector('.af-switch-btn'))
    await settle()
    expect(host.querySelector('.af-undobar')).toBeNull()
  })

  it('並べ直した印を消す', async () => {
    const { STORAGE_KEYS } = await import('../utils/storageKeys.js')
    const a = (ingredient, t) => ({ ingredient, action: 'new', timestamp: t, enteredById: 'p1', enteredBy: '高木' })
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify({
      s1: { sessionId: 's1', date: '2026-10-01', savedAt: '2026-10-01T01:00:00Z', items: [], auditLog: [a('豚バラ', 1), a('トマト', 2)] },
    }))
    twoAxes()
    cfg.addItemToGroup(0, 'レタス', '冷蔵庫')
    await mount()
    await click(host.querySelector('.af-more'))
    await click(btn('前回の数えた順に並べ直す'))
    await click(btn('1つの場所を並べ直す'))
    await settle()
    expect(host.querySelector('.af-item[data-item="豚バラ"] .af-item-moved')).toBeTruthy()
    await click(host.querySelector('.af-switch-btn'))
    expect(host.querySelector('.af-item-moved')).toBeNull()
  })
})

describe('絞り込みと検索', () => {
  it('「〜のみ」を押すと、開きかけの行のスワイプを戻す', async () => {
    baseList()
    seedSnaps([{ トマト: 3, レタス: null, 豚バラ: null }])
    await mount()
    const el = rowOf('レタス')
    touch(el, 'touchstart', 300, 100)
    touch(el, 'touchmove', 240, 100)
    await tick()
    expect(rowOf('レタス').style.transform).toContain('translateX')
    await click(chip('未計測のみ'))
    expect(rowOf('レタス').style.transform).toBe('')
  })

  it('検索の ✕ で消すと、検索欄へ戻る', async () => {
    baseList()
    await mount()
    const input = host.querySelector('.af-search')
    await type(input, 'レ')
    await click(host.querySelector('.af-search-x'))
    await tick()
    expect(input.value).toBe('')
    expect(document.activeElement).toBe(input)
  })

  it('全角・大文字でも検索に当たる', async () => {
    cfg.addItem('ＡＢＣソース', 0, '', '本')
    cfg.addItem('トマト', 0, '', '個')
    cfg.setAxisName(0, '場所')
    cfg.addAxisGroup(0, '冷蔵庫')
    await mount()
    await type(host.querySelector('.af-search'), 'abc')
    expect(rowNames()).toEqual(['ＡＢＣソース'])
  })

  it('前回入力のみ: 直近3回のどこかで数量が入っていれば出る', async () => {
    baseList()
    seedSnaps([{ トマト: null, レタス: 1, 豚バラ: null }, { トマト: 3, レタス: null, 豚バラ: null }])
    await mount()
    await click(chip('前回入力のみ'))
    expect(rowNames().sort()).toEqual(['トマト', 'レタス'].sort())
  })

  it('未計測のみ: 前回の棚卸に居なかった品目（新規）は入れない', async () => {
    baseList()
    seedSnaps([{ トマト: 3, レタス: null }])
    await mount()
    await click(chip('未計測のみ'))
    expect(rowNames()).toEqual(['レタス'])
    await click(chip('新規のみ'))
    expect(rowNames()).toEqual(['豚バラ'])
  })

  it('よく数える品目ほど上（振り分けで並びは変えない）', async () => {
    baseList()
    seedSnaps([{ トマト: null, レタス: 1, 豚バラ: 1 }, { トマト: null, レタス: null, 豚バラ: 2 }])
    await mount()
    expect(rowNames()).toEqual(['豚バラ', 'レタス', 'トマト'])
  })
})

describe('タップで入れる', () => {
  it('分類先が1つも無ければ、先に作るよう言う', async () => {
    cfg.addItem('トマト', 0, '', '個')
    cfg.setAxisName(0, '場所')
    await mount()
    await click(rowOf('トマト'))
    expect(flashText()).toMatch(/^先に.+を作ってください$/)
    expect(cfg.config.tagsA['トマト']).toBeUndefined()
  })

  it('お知らせは少しで消える', async () => {
    fakeTimeouts()
    baseList()
    await mount()
    await click(rowOf('トマト'))
    expect(flashText()).toContain('トマト')
    vi.advanceTimersByTime(1200)
    await tick()
    await frames(5)   // 消える動きの後に外れる
    expect(host.querySelector('.af-flashbar')).toBeNull()
  })
})

describe('長押しで分類先を選ぶ', () => {
  it('直近は5件まで覚える', async () => {
    const names = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6']
    for (const [k] of names.entries()) cfg.addItem(`品${k}`, 0, '', '個')
    cfg.addItem('残り', 0, '', '個')
    cfg.setAxisName(0, '場所')
    for (const g of names) cfg.addAxisGroup(0, g)
    await mount()
    for (const [k, g] of names.entries()) {
      await contextMenu(`品${k}`)
      await choose(g)
    }
    await contextMenu('残り')
    expect(pickWhy('g1')).toBe('')
    for (const g of names.slice(1)) expect(pickWhy(g)).toBe('直近')
  }, 15000)

  it('非表示のみのときは開かない', async () => {
    baseList()
    cfg.hideItem('レタス')
    await mount()
    await click(chip('非表示のみ'))
    await contextMenu('レタス')
    expect(host.querySelector('.af-pick')).toBeNull()
  })

  it('Shift+Enter で開く（Enter だけなら入れる）', async () => {
    baseList()
    await mount()
    rowOf('トマト').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }))
    await tick()
    expect(host.querySelector('.af-pick')).toBeTruthy()
    expect(cfg.config.tagsA['トマト']).toBeUndefined()
  })

  it('開いている品目に二度目の context menu が来ても、焦点を動かさない', async () => {
    baseList()
    await mount()
    await contextMenu('トマト')
    const opts = host.querySelectorAll('.af-pick-opt')
    opts[1].focus()
    await contextMenu('トマト')
    expect(document.activeElement).toBe(opts[1])
  })
})

describe('振り分け済みのシート', () => {
  function withAssigned() {
    baseList()
    cfg.addItemToGroup(0, 'トマト', '冷蔵庫')
    cfg.addItemToGroup(0, 'レタス', '冷蔵庫')
  }

  it('タップ順が今の順と同じなら、何も変えない（取り消しも出さない）', async () => {
    withAssigned()
    await mount()
    await openSheetFor('冷蔵庫')
    await click(btn('並び替え'))
    await click(btn('① タップ順で並べる'))
    const names = [...host.querySelectorAll('.af-sheet-item')].map(r => r.getAttribute('data-item'))
    for (const n of names) await click(host.querySelector(`.af-sheet-item[data-item="${n}"] .af-sheet-item-name`))
    await click(host.querySelector('.af-sheet-apply'))
    await settle()
    expect(undoText()).not.toContain('並び順を変えました')
  })

  it('タップ順: 押した品目が上、押さなかった品目は後ろに残る', async () => {
    withAssigned()
    cfg.addItemToGroup(0, '豚バラ', '冷蔵庫')
    await mount()
    await openSheetFor('冷蔵庫')
    await click(btn('並び替え'))
    await click(btn('① タップ順で並べる'))
    await click(host.querySelector('.af-sheet-item[data-item="豚バラ"] .af-sheet-item-name'))
    await click(host.querySelector('.af-sheet-apply'))
    expect(cfg.axisItemSequence(0).filter(i => cfg.config.tagsA[i]?.includes('冷蔵庫'))).toEqual(['豚バラ', 'トマト', 'レタス'])
    await click(btn('元に戻す'))
    expect(cfg.axisItemSequence(0)).toEqual(['トマト', 'レタス', '豚バラ'])
    expect(flashText()).toContain('並び順を戻しました')
  })

  it('確認: 絞り込みを外し、品目のジャンルを開いて見せる', async () => {
    cfg.addItem('トマト', 0, '野菜', '個')
    cfg.addItem('豚バラ', 0, '肉', '個')
    cfg.setAxisName(0, '場所')
    cfg.addAxisGroup(0, '冷蔵庫')
    cfg.addItemToGroup(0, 'トマト', '冷蔵庫')
    await mount()
    expect(catArrow('野菜')).toBe('[right]')
    await click(chip('まだ分けていない品目だけ'))
    expect(chip('まだ分けていない品目だけ').classList.contains('on')).toBe(true)
    await openSheetFor('冷蔵庫')
    await click(host.querySelector('.af-sheet-item[data-item="トマト"] .af-sheet-item-go'))
    await click(host.querySelector('.af-edit-done'))
    expect(chip('まだ分けていない品目だけ').classList.contains('on')).toBe(false)
    expect(catArrow('野菜')).toBe('[down]')
    expect(rowNames()).toContain('トマト')
  })

  it('外した品目は「元に戻す」で同じ分類先へ戻り、帯は閉じる', async () => {
    withAssigned()
    await mount()
    await openSheetFor('冷蔵庫')
    await click(host.querySelector('.af-sheet-item[data-item="トマト"] .af-sheet-off'))
    expect(cfg.config.tagsA['トマト'] ?? []).toEqual([])
    await click(btn('元に戻す'))
    expect(cfg.config.tagsA['トマト']).toEqual(['冷蔵庫'])
    await settle()
    expect(host.querySelector('.af-undobar')).toBeNull()
  })

  it('取り消しの帯は9秒で消える', async () => {
    withAssigned()
    await mount()
    await openSheetFor('冷蔵庫')
    fakeTimeouts()
    await click(host.querySelector('.af-sheet-item[data-item="トマト"] .af-sheet-off'))
    expect(undoText()).toContain('外しました')
    vi.advanceTimersByTime(8000)
    await tick()
    expect(undoText()).toContain('外しました')
    vi.advanceTimersByTime(1100)
    await tick()
    await frames(5)   // 消える動きの後に外れる
    expect(host.querySelector('.af-undobar')).toBeNull()
  })
})

describe('残りをまとめる', () => {
  it('非表示にした分も、元に戻すで表示に戻す', async () => {
    baseList()
    seedSnaps([{ トマト: 3, レタス: null, 豚バラ: null }])
    await mount()
    await click(host.querySelector('.af-rest-btn'))
    await click([...host.querySelectorAll('.af-rest-opt')][1])
    await settle()
    expect(events).toContainEqual(['hide-items', ['レタス', '豚バラ']])
    await click(btn('元に戻す'))
    await settle()
    expect(events).toContainEqual(['unhide-items', ['レタス', '豚バラ']])
  })
})

describe('分類先の名前・削除', () => {
  function three() {
    baseList()
    cfg.addAxisGroup(0, '常温棚')
  }

  it('見ていない分類先を消しても、見ていた分類先のまま', async () => {
    three()
    await mount()
    await stepWheel(); await stepWheel()
    expect(centre()).toBe('常温棚')
    await openEdit()
    await click(erow('冷蔵庫').querySelector('.af-ebtn.del'))
    await click(host.querySelector('.af-dialog .af-dialog-ok.danger'))
    await frames()
    // 管理を閉じる前（閉じると開いたときの1枚へ戻すので、ここで見る）
    expect(centre()).toBe('常温棚')
    await click(host.querySelector('.af-edit-done'))
    await frames()
    expect(centre()).toBe('常温棚')
  })

  it('同じ名前のままなら、何も言わずに閉じる', async () => {
    three()
    await mount()
    await openEdit()
    await click(erow('冷凍庫').querySelector('.af-ebtn:not(.del)'))
    await click([...host.querySelectorAll('.af-dialog .af-dialog-ok')].find(b => b.textContent.trim() === '変える'))
    expect(host.querySelector('.af-dialog-err')).toBeNull()
    expect([...host.querySelectorAll('.af-dialog-title')].some(t => t.textContent.includes('名前を変える'))).toBe(false)
  })

  it('ほかと同じ名前には変えられない', async () => {
    three()
    await mount()
    await openEdit()
    await click(erow('冷凍庫').querySelector('.af-ebtn:not(.del)'))
    const input = [...host.querySelectorAll('.af-dialog-input')].pop()
    await type(input, '冷蔵庫')
    await click([...host.querySelectorAll('.af-dialog .af-dialog-ok')].find(b => b.textContent.trim() === '変える'))
    expect(host.querySelector('.af-dialog-err').textContent).toBe('その名前は既に使われています')
    expect(cfg.config.axisGroupsA).toEqual(['冷蔵庫', '冷凍庫', '常温棚'])
  })

  it('見ていた分類先の名前を変えて閉じても、その分類先へ戻る', async () => {
    three()
    await mount()
    await stepWheel()
    expect(centre()).toBe('冷凍庫')
    await openEdit()
    await click(erow('冷凍庫').querySelector('.af-ebtn:not(.del)'))
    await type([...host.querySelectorAll('.af-dialog-input')].pop(), '冷凍室')
    await click([...host.querySelectorAll('.af-dialog .af-dialog-ok')].find(b => b.textContent.trim() === '変える'))
    await click(host.querySelector('.af-edit-done'))
    await frames()
    expect(centre()).toBe('冷凍室')
  })
})

describe('分類先ホイール', () => {
  // 円筒ごと半径ぶん奥へ下げる。下げないと中央のカードが手前に出て、遠近法で拡大され左右が見切れる
  it('円筒を半径ぶん奥へ下げる', async () => {
    baseList()
    await mount()
    const z = /translateZ\((-?[\d.]+)px\)/.exec(host.querySelector('.af-stage-inner').style.transform)
    expect(z, '奥へ下げる transform が無い').toBeTruthy()
    expect(Number(z[1])).toBeLessThan(0)
  })
})

describe('ジャンルの並びと開閉', () => {
  it('コードのあるジャンルが先（コード順）、無いものは名前順、「その他」は最後', async () => {
    // 後から並びへ差し込まれる側（コードの大きい野菜・「その他」）が、比べる式の左に来るように置く
    cfg.addItem('豚バラ', 0, '肉', '個')
    cfg.addItem('トマト', 0, '野菜', '個')
    cfg.addItem('塩', 0, 'B調味料', '袋')
    cfg.addItem('酢', 0, 'A調味料', '本')
    cfg.addItem('鯛', 0, '魚', '尾')
    cfg.addItem('さけ', 0, '', '本')
    cfg.setAxisName(0, '場所')
    cfg.addAxisGroup(0, '冷蔵庫')
    cfg.config.categoryCodes = { 肉: 2, 野菜: 5 }
    await mount()
    expect(catNames()).toEqual(['肉', '野菜', 'A調味料', 'B調味料', '魚', 'その他'])
  })

  it('見出しを押すたびに開閉する', async () => {
    cfg.addItem('トマト', 0, '野菜', '個')
    cfg.setAxisName(0, '場所')
    cfg.addAxisGroup(0, '冷蔵庫')
    await mount()
    expect(catArrow('野菜')).toBe('[right]')
    await click(catHeads()[0])
    expect(catArrow('野菜')).toBe('[down]')
    await click(catHeads()[0])
    expect(catArrow('野菜')).toBe('[right]')
  })
})
