// スタッフ画面の一覧の並び・時間の書き方・人の画面（権限・管理者・自分・オーナーの名前・使った日・やったこと・止める／戻す・削除）
// （REF-001 で人の画面を子の部品へ移す前に今の動きを留めた）。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { seen } from '../test-stubs/seen.js'

const S = vi.hoisted(() => ({ staff: [], invites: [], people: [], activity: null, me: null, actionLog: [], renamed: [] }))
const at = (d, h, m = 0) => new Date(2026, 9, d, h, m).toISOString()
vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:,' } }))
vi.mock('../composables/askConfirm.js', () => ({ askConfirm: vi.fn(async () => true) }))
vi.mock('../composables/useAuth.js', async () => {
  const { ref } = await import('vue')
  S.me = ref(null)
  return {
    listStaff: async () => ({ staff: S.staff, invites: S.invites }),
    createStaffInvite: async () => ({}), revokeStaffInvite: async () => {},
    staffAction: async (...a) => { S.actionLog.push(a) },
    currentStaff: S.me, ownerName: ref('無才'),
    updateOwnerName: async n => { S.renamed.push(n) },
    getPresence: async () => ({ people: S.people }),
    getStaffActivity: (...a) => S.activity(...a),
  }
})

let app = null, host = null, closed = 0
const tick = async () => { for (let i = 0; i < 8; i++) await nextTick(); await new Promise(r => setTimeout(r, 0)) }
const click = async el => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const btn = t => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === t)
const person = name => [...host.querySelectorAll('.sp2-p')].find(p => p.querySelector('.sp2-tx b').textContent.startsWith(name))
const perms = () => [...host.querySelectorAll('.sp2-perm')].map(p => `${p.querySelector('b').textContent}:${p.querySelector('.sp2-sw').getAttribute('aria-checked')}${p.querySelector('.sp2-sw').disabled ? ':x' : ''}`)
async function mount() {
  const { default: StaffPage } = await import('./StaffPage.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp(StaffPage, { onClose: () => { closed++ } }); app.mount(host); await tick()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 9, 20, 10, 0))   // 2026-10-20（火）10:00
  closed = 0
  if (S.me) S.me.value = null
  S.actionLog = []; S.renamed = []; S.invites = []
  S.staff = [
    { id: 'st_a', name: '山田', role: 'arbeit', status: 'active', groups: ['inventory', 'tasks'], approvedAt: at(7, 9) },
    { id: 'st_b', name: '佐藤', role: 'arbeit', status: 'pending', groups: [] },
    { id: 'st_c', name: '鈴木', role: 'admin', status: 'active', approvedAt: at(1, 9) },
    { id: 'st_d', name: '田中', role: 'arbeit', status: 'stopped', groups: [] },
    { id: 'st_e', name: '高橋', role: 'arbeit', status: 'active', groups: ['data', 'report'] },
    { id: 'st_f', name: '伊藤', role: 'arbeit', status: 'active', groups: ['tasks'] },
    { id: 'st_g', name: '渡辺', role: 'arbeit', status: 'active', groups: ['tasks'] },
    { id: 'st_x', name: '小林', role: 'arbeit', status: 'deleted' },
  ]
  S.people = [
    { id: 'owner', online: false, lastSeenAt: at(20, 8, 5) },
    { id: 'st_c', online: true, lastSeenAt: at(20, 9, 59) },
    { id: 'st_a', online: false, lastSeenAt: at(20, 9, 45) },
    { id: 'st_e', online: false, lastSeenAt: new Date(2026, 9, 20, 9, 59, 30).toISOString() },
    { id: 'st_d', online: false, lastSeenAt: at(19, 21, 5) },
    { id: 'st_f', online: false, lastSeenAt: at(17, 9) },
  ]
  S.activity = async () => ({
    work: [
      { startedAt: at(20, 8, 0), lastSeenAt: at(20, 8, 20), minutes: 20 },
      { startedAt: at(20, 7, 30), lastSeenAt: at(20, 7, 50), minutes: 20 },
      { startedAt: at(20, 9, 0), lastSeenAt: at(20, 9, 40), minutes: 40 },
      { startedAt: at(15, 18, 0), lastSeenAt: at(15, 19, 5), minutes: 65 },
      { startedAt: at(19, 22, 0), lastSeenAt: at(19, 22, 5), minutes: 5 },
    ],
    actions: [
      { at: at(20, 9, 10), kind: 'stock', text: '棚卸を始めた' },
      { at: at(20, 8, 0), kind: 'odd', text: 'なにか' },
      { at: at(19, 22, 1), kind: 'done', text: '掃除を済ませた', sub: 'やること' },
    ],
  })
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; vi.useRealTimers(); vi.resetModules() })

describe('一覧', () => {
  it('いま使っている人が上、次にオーナー、あとは最後に使った順。権限のまとめと時間の書き方', async () => {
    await mount()
    const rows = [...host.querySelectorAll('.sp2-box .sp2-p')].map(p => [...p.querySelectorAll('.sp2-tx > *, .sp2-rt')].map(e => seen(e)).join(' | '))
    expect(rows).toEqual([
      '鈴木管理者 | すべての権限・スタッフの管理 | [dot] いま使用中',
      '無才オーナー | すべての権限 | 今日 8:05',
      '高橋 | データ・レポート | 1分以内',
      '山田 | 在庫管理・タスク | 15分前',
      '田中ログイン停止中 | 権限なし（やることの完了だけ） | 昨日 21:05',
      '伊藤 | タスク | 10/17 9:00',
      '渡辺 | タスク | まだ使っていません',
    ])
    expect(host.querySelector('.sp2-sec').textContent).toBe('スタッフ 7人')
    expect(host.querySelector('.sp2-rl.adm').textContent).toBe('管理者')
    expect(host.textContent).toContain('削除済み 1人')
  })

  it('自分には（自分）が付く', async () => {
    await mount()
    S.me.value = { id: 'st_a' }; await tick()
    expect(person('山田').querySelector('b').textContent).toBe('山田（自分）')
  })
})

describe('人の画面', () => {
  it('名前の下に「いつから・最後に使った日」。権限のまとまりを外すと送る。管理者は店に1人で、ほかの人は切り替えられない', async () => {
    await mount()
    await click(person('山田'))
    expect(host.querySelector('.sp2-whocard small').textContent).toBe('10/7 から ・ 最後に使ったのは15分前')
    expect(perms()).toEqual(['在庫管理:true', 'タスク管理:true', 'データの更新:false', 'レポート・分析・証跡:false', 'スタッフの管理:false:x'])
    expect(host.querySelectorAll('.sp2-perm small')[4].textContent).toBe('店に1人です（今は鈴木さん）')
    await click(host.querySelector('.sp2-sw[aria-label="在庫管理"]'))
    expect(S.actionLog.at(-1)).toEqual(['st_a', 'grants', { groups: ['tasks'] }])
  })

  it('管理者の画面: 権限は全部オンで変えられず、スタッフの管理は外せる（店に1人の本人）', async () => {
    await mount()
    await click(person('鈴木'))
    expect(host.querySelector('.sp2-whocard small').textContent).toBe('管理者 ・ 10/1 から ・ いま使用中')
    expect(perms()).toEqual(['在庫管理:true:x', 'タスク管理:true:x', 'データの更新:true:x', 'レポート・分析・証跡:true:x', 'スタッフの管理:true'])
    expect(host.querySelector('.sp2-lock').textContent).toContain('オーナーと管理者はすべての権限を持っています')
    await click(host.querySelector('.sp2-sw[aria-label="スタッフの管理"]'))
    expect(S.actionLog.at(-1)).toEqual(['st_c', 'role', { role: 'arbeit' }])
  })

  it('管理者がいなければ、スタッフを管理者にできる', async () => {
    S.staff = S.staff.filter(s => s.role !== 'admin')
    await mount()
    await click(person('山田'))
    expect(host.querySelectorAll('.sp2-perm small')[4].textContent).toBe('店に1人。スタッフの招待・権限の付与。すべての権限を持ちます')
    await click(host.querySelector('.sp2-sw[aria-label="スタッフの管理"]'))
    expect(S.actionLog.at(-1)).toEqual(['st_a', 'role', { role: 'admin' }])
  })

  it('自分の画面: 権限は変えられず、止める・削除も出さない', async () => {
    await mount()
    S.me.value = { id: 'st_a' }; await tick()
    await click(person('山田'))
    expect(perms().every(p => p.endsWith(':x'))).toBe(true)
    expect(host.querySelector('.sp2-lock').textContent).toContain('自分の権限は変えられません')
    expect(host.querySelector('.sp2-foot')).toBeNull()
  })

  it('止めている人は「ログインを戻す」と説明。削除は一言確かめてから送り、一覧へ戻る', async () => {
    await mount()
    await click(person('田中'))
    expect(host.textContent).toContain('ログインを止めています。記録と権限はそのままで')
    await click(btn('ログインを戻す'))
    expect(S.actionLog.at(-1)).toEqual(['st_d', 'resume', undefined])
    await click(btn('削除'))
    expect(btn('削除')).toBeUndefined()
    expect(host.querySelector('.sp2-card.danger').textContent).toContain('記録は「田中（削除済み）」で残ります')
    await click(btn('やめる'))
    expect(host.querySelector('.sp2-card.danger')).toBeNull()
    await click(btn('削除'))
    await click(btn('削除する'))
    expect(S.actionLog.at(-1)).toEqual(['st_d', 'delete', undefined])
    expect(host.querySelector('.sp2-title').textContent).toBe('スタッフ')
  })

  it('一覧から消えた人の画面は閉じる', async () => {
    await mount()
    await click(person('山田'))
    S.staff = S.staff.filter(s => s.id !== 'st_a')
    await click(host.querySelector('.sp2-sw[aria-label="タスク管理"]'))
    expect(host.querySelector('.sp2-title').textContent).toBe('スタッフ')
  })

  it('戻るは 人の画面 → 一覧 → 閉じる', async () => {
    await mount()
    await click(person('山田'))
    expect(seen(host.querySelector('.sp2-back'))).toBe('[left] スタッフ')
    await click(host.querySelector('.sp2-back'))
    expect(host.querySelector('.sp2-title').textContent).toBe('スタッフ')
    expect(closed).toBe(0)
    await click(host.querySelector('.sp2-back'))
    expect(closed).toBe(1)
  })
})

describe('オーナーの名前', () => {
  it('オーナー本人だけが変えられる。空では変えず、変えたら閉じる。戻ると編集はやめる', async () => {
    await mount()
    await click(person('無才'))
    await click(btn('オーナーの名前を変える'))
    const input = host.querySelector('[aria-label="オーナーの名前"]')
    input.value = '  '; input.dispatchEvent(new Event('input')); await tick()
    await click(btn('名前を変える'))
    expect(host.querySelector('.sp2-err').textContent).toBe('名前を入れてください')
    expect(S.renamed).toEqual([])
    input.value = ' 無才2 '; input.dispatchEvent(new Event('input')); await tick()
    await click(btn('名前を変える'))
    expect(S.renamed).toEqual(['無才2'])
    expect(host.querySelector('[aria-label="オーナーの名前"]')).toBeNull()
    await click(btn('オーナーの名前を変える'))
    await click(host.querySelector('.sp2-back'))
    await click(person('無才'))
    expect(host.querySelector('[aria-label="オーナーの名前"]')).toBeNull()
  })

  it('スタッフが開いたオーナーの画面には出さない', async () => {
    await mount()
    S.me.value = { id: 'st_c' }; await tick()
    await click(person('無才'))
    expect(btn('オーナーの名前を変える')).toBeUndefined()
  })
})

describe('使った日・やったこと', () => {
  it('使った日は新しい日から1日1行（最初〜最後・合計・回数）。押すと開いた回が時刻順に出て、もう一度で閉じる', async () => {
    await mount()
    await click(person('山田'))
    const days = () => [...host.querySelectorAll('.sp2-day .sp2-tx')].map(d => d.textContent)
    expect(days()).toEqual([
      '今日 ・ 10月20日（火）7:30〜9:40 ・ 計1時間20分 ・ 3回',
      '昨日 ・ 10月19日（月）22:00〜22:05 ・ 計5分 ・ 1回',
      '10月15日（木）18:00〜19:05 ・ 計1時間5分 ・ 1回',
    ])
    const day = host.querySelector('.sp2-day')
    expect(day.getAttribute('aria-expanded')).toBe('false')
    await click(day)
    expect([...host.querySelectorAll('.sp2-run')].map(r => r.textContent)).toEqual(['7:30〜7:5020分', '8:00〜8:2020分', '9:00〜9:4040分'])
    await click(day)
    expect(host.querySelector('.sp2-runs')).toBeNull()
  })

  it('やったことは日ごとの見出しの下に時刻と線のアイコン（知らない種類は・）', async () => {
    await mount()
    await click(person('山田'))
    await click(btn('やったこと'))
    expect(btn('もっと見る（90日まで）')).toBeDefined()
    expect([...host.querySelectorAll('.sp2-dh')].map(d => d.textContent)).toEqual(['今日 ・ 10月20日（火）', '昨日 ・ 10月19日（月）'])
    const acts = [...host.querySelectorAll('.sp2-act')]
    expect(acts.map(a => a.querySelector('time').textContent)).toEqual(['9:10', '8:00', '22:01'])
    expect(acts.map(a => (a.querySelector('.sp2-k svg') ? 'icon' : a.querySelector('.sp2-k').textContent))).toEqual(['icon', '・', 'icon'])
    expect(acts[2].querySelector('small').textContent).toBe('やること')
  })

  it('記録が無ければそう書く。もっと見るで90日まで読み、ボタンは消える', async () => {
    const calls = []
    S.activity = async (...a) => { calls.push(a); return { work: [], actions: [] } }
    await mount()
    await click(person('山田'))
    expect(host.textContent).toContain('この30日は使っていません')
    await click(btn('もっと見る（90日まで）'))
    expect(calls).toEqual([['st_a', 30], ['st_a', 90]])
    expect(host.textContent).toContain('この90日は使っていません')
    expect(btn('もっと見る（90日まで）')).toBeUndefined()
    await click(btn('やったこと'))
    expect(host.textContent).toContain('この90日の記録はありません')
  })

  it('読み込み中・読めないときの表示。人を開き直すと「使った日」から', async () => {
    let release
    S.activity = () => new Promise(r => { release = r })
    await mount()
    await click(person('山田'))
    expect(host.querySelector('.sp2-body > .sp2-note:not(.pad)').textContent).toBe('読み込み中…')
    release({ work: [], actions: [] }); await tick()
    await click(btn('やったこと'))
    await click(host.querySelector('.sp2-back'))
    S.activity = async () => { throw new Error('読めませんでした') }
    await click(person('伊藤'))
    expect(host.querySelector('.sp2-tabs [aria-selected="true"]').textContent).toBe('使った日')
    expect([...host.querySelectorAll('.sp2-err')].map(e => e.textContent)).toContain('読めませんでした')
  })
})
