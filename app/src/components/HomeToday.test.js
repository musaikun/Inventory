// 今日のタスク: 非公開と全員完了を同じ欄に混ぜ、自分の分の 済み / 全部を数える。ほかは担当で分けて開閉する
import { it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import HomeToday from './HomeToday.vue'

let app, host
afterEach(() => { localStorage.clear(); app?.unmount(); host?.remove() })
it('非公開は○で済みに、全員完了は自分の分だけ。済んだものは下で開く', async () => {
  const mine = { id: 'p1', text: '私用の準備', day: '2026-12-24', repeat: 'once', completed: [], version: '1' }
  const team = (id, x) => ({ id, text: id, day: '2026-12-26', percent: 50, mine: { done: false, version: 0 }, ...x })
  const ev = []
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeToday, {
    shared: [{ key: 's', id: 's', src: 'shared', title: '検品', time: '', who: 'me', late: false, done: true }], rowOf: new Map(),
    mine: [{ t: mine, done: false, sub: '' }], team: [team('手順の確認'), team('避難訓練', { mine: { done: true, version: 1 } })],
    now: '10:00', today: '2026-12-24', split: true, busy: false, error: '',
    onToggleMine: t => ev.push(['mine', t.id]), onToggleTeam: t => ev.push(['team', t.id]), onOpenTeam: t => ev.push(['open', t.id]), onOpenShared: id => ev.push(['shared', id]),
  }) })
  app.mount(host); await nextTick()
  expect(host.querySelector('.hs-h i').textContent).toBe('1 / 4 完了')
  expect(host.textContent).toContain('非公開')
  expect(host.textContent).toContain('全員完了 50% ・ 12/26まで ・ 自分は完了')
  expect(host.querySelector('[aria-label="避難訓練を済みにする"]')).toBeNull()
  for (const l of ['私用の準備を済みにする', '手順の確認を済みにする', '避難訓練を開く']) host.querySelector(`[aria-label="${l}"]`).click()
  expect(host.querySelector('.fins details').open).toBe(false)
  host.querySelector('.fins summary').click(); await nextTick()
  expect(host.querySelector('.fins details').open).toBe(true)
  host.querySelector('[aria-label="検品を開く"]').click()
  expect(ev).toEqual([['mine', 'p1'], ['team', '手順の確認'], ['open', '避難訓練'], ['shared', 's']])
})
it('読み込み中・取得できない・0件を分ける', async () => {
  const { ref } = await import('vue')
  const load = ref('loading'), retry = []
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeToday, { shared: [], rowOf: new Map(), mine: [], team: [], now: '10:00', today: '2026-12-24', split: true, busy: false, error: '', load: load.value, onRetry: () => retry.push(1) }) })
  app.mount(host); await nextTick()
  const head = () => host.querySelector('.hs-h i')
  expect([head().textContent, head().getAttribute('aria-label')]).toEqual(['…', '読み込み中'])
  load.value = 'failed'; await nextTick()
  expect(host.textContent).toContain('取得できませんでした')
  expect(head().textContent).toBe('—')
  host.querySelector('.miss button').click()
  expect(retry).toHaveLength(1)
  load.value = 'ok'; await nextTick()
  expect([head().textContent, head().getAttribute('aria-label')]).toEqual(['0', '0件'])
  expect(host.querySelector('details'), '0件は開けない').toBeNull()
})
it('自分の分を先に、引き受けられる・担当者未定・自分以外を分ける。遅れは閉じていても赤い。人のいない店では分けない', async () => {
  const { ref } = await import('vue')
  const split = ref(true), row = (id, who, x) => ({ key: id, id, src: 'shared', title: id, time: '', who, late: false, done: false, ...x })
  const shared = [row('他', 'others', { late: true }), row('自2', 'me', { time: '15:00' }), row('未', 'none'), row('自1', 'me', { time: '09:00' }), row('誰', 'offer'), row('他済', 'others', { done: true })]
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeToday, { shared, rowOf: new Map(shared.map(r => [r.key, r])), mine: [], team: [], now: '10:00', today: '2026-12-24', split: split.value, busy: false, error: '', load: 'ok' },
    { default: ({ row }) => h('p', row.title) }) })
  app.mount(host); await nextTick()
  expect([...host.querySelectorAll('.hs-h')].map(e => e.querySelector('b').textContent + e.querySelector('i').textContent)).toEqual(['今日のタスク0 / 2 完了', '引き受けられる1', '担当者未定1', '自分以外1', '完了済み1'])
  expect([...host.querySelectorAll('.sub details')].map(d => d.open)).toEqual([true, false, false, false])
  expect([...host.querySelectorAll('.hs-h i.late')].map(e => e.getAttribute('aria-label'))).toEqual(['0 / 2 完了・遅れあり', '1件・遅れあり'])
  expect([...host.querySelectorAll('.own p')].map(e => e.textContent)).toEqual(['自1', '自2'])
  split.value = false; await nextTick()
  expect([...host.querySelectorAll('.hs-h')].map(e => e.querySelector('b').textContent + e.querySelector('i').textContent)).toEqual(['今日のタスク1 / 6 完了', '完了済み1'])
})

it('閉じた見出しにも「!」（遅れ・対応が要る）と「新」（まだ開いていない）を出す。遅れも新しいものも無ければ出さない', async () => {
  const row = (id, who, x) => ({ key: id, id, src: 'shared', title: id, time: '', who, late: false, done: false, ...x })
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeToday, { shared: [row('a', 'offer'), row('b', 'none'), row('c', 'others', { late: true }), row('d', 'others', { done: true })], rowOf: new Map(), mine: [], team: [], now: '10:00', today: '2026-12-24',
    split: true, busy: false, error: '', load: 'ok', alerts: new Set(['b']), news: new Set(['a', 'b']) }, { default: () => null }) })
  app.mount(host); await nextTick()
  expect([...host.querySelectorAll('.hs-h')].map(e => e.querySelector('b').textContent + [...e.querySelectorAll('em')].map(x => x.textContent).join(''))).toEqual(['今日のタスク!新', '引き受けられる新', '担当者未定!新', '自分以外!', '完了済み'])
})
