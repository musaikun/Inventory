// 今日のタスク: 非公開と全員完了を同じ欄に混ぜ、自分の分の 済み / 全部を数える。ほかは担当で分けて開閉する
import { it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import HomeToday from './HomeToday.vue'

let app, host
const V = (left, total, x) => ({ show: true, left, total, load: 'ok', next: null, allDone: false, alert: false, ...x })
afterEach(() => { localStorage.clear(); app?.unmount(); host?.remove() })
it('非公開と全員完了は○か › で、済んだものは下で開く', async () => {
  const row = (src, id, x) => ({ key: id, id, src, title: id, time: '', who: 'me', late: false, done: false, ...x }), ev = []
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeToday, {
    list: [row('shared', '検品', { done: true }), row('mine', '私用の準備', { sub: '非公開', markable: true }), row('team', '避難訓練', { sub: '全員完了 50%', markable: false })], rowOf: new Map(),
    now: '10:00', split: true, busy: false, error: '', v: V(2, 3), onCheck: r => ev.push(['check', r.id]), onOpen: r => ev.push(['open', r.id]),
  }) })
  app.mount(host); await nextTick()
  expect(host.querySelector('.hp-h small').textContent).toBe('1 / 3 済み')
  expect(host.textContent).toContain('全員完了 50%')
  expect(host.querySelector('[aria-label="避難訓練を済みにする"]')).toBeNull()
  host.querySelector('[aria-label="私用の準備を済みにする"]').click()
  ;[...host.querySelectorAll('.ht-nm')].find(b => b.textContent.includes('避難訓練')).click()
  expect(host.querySelector('.fins details').open).toBe(false)
  host.querySelector('.fins summary').click(); await nextTick()
  expect(host.querySelector('.fins details').open).toBe(true)
  ;[...host.querySelectorAll('button')].find(b => b.textContent.includes('検品')).click()
  expect(ev).toEqual([['check', '私用の準備'], ['open', '避難訓練'], ['open', '検品']])
})
it('読み込み中・取得できない・0件を分ける', async () => {
  const { ref } = await import('vue')
  const load = ref('loading'), retry = []
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeToday, { list: [], rowOf: new Map(), now: '10:00', split: true, busy: false, error: '', load: load.value, v: V(0, 0, { load: load.value }), onRetry: () => retry.push(1) }) })
  app.mount(host); await nextTick()
  const said = () => host.querySelector('.hp-none').textContent
  expect(said()).toBe('読み込み中…')
  load.value = 'failed'; await nextTick()
  expect(host.textContent).toContain('取得できませんでした')
  expect(said()).toBe('まだ読み込めていません')
  host.querySelector('.lm button').click()
  expect(retry).toHaveLength(1)
  load.value = 'ok'; await nextTick()
  expect(said()).toBe('今はありません')
})
it('自分の分を先に、引き受けられる・担当者未定・自分以外を分ける。遅れは閉じていても赤い。人のいない店では分けない', async () => {
  const { ref } = await import('vue')
  const split = ref(true), row = (id, who, x) => ({ key: id, id, src: 'shared', title: id, time: '', who, late: false, done: false, ...x })
  const shared = [row('他', 'others', { late: true }), row('自2', 'me', { time: '15:00' }), row('未', 'none'), row('自1', 'me', { time: '09:00' }), row('誰', 'offer'), row('他済', 'others', { done: true })]
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeToday, { list: shared, rowOf: new Map(shared.map(r => [r.key, r])), now: '10:00', split: split.value, busy: false, error: '', load: 'ok', v: V(5, 6) },
    { default: ({ row }) => h('p', row.title) }) })
  app.mount(host); await nextTick()
  expect([...host.querySelectorAll('.hs-h')].map(e => e.querySelector('b').textContent + e.querySelector('i').textContent)).toEqual(['引き受けられる1', '担当者未定1', '自分以外1', '完了済み1'])
  expect([...host.querySelectorAll('.sub details')].map(d => d.open)).toEqual([true, false, false, false])
  expect([...host.querySelectorAll('.hs-h i.late')].map(e => e.getAttribute('aria-label'))).toEqual(['1件・遅れあり'])
  expect([...host.querySelectorAll('.own p')].map(e => e.textContent)).toEqual(['自1', '自2'])
  split.value = false; await nextTick()
  expect([...host.querySelectorAll('.hs-h')].map(e => e.querySelector('b').textContent + e.querySelector('i').textContent)).toEqual(['完了済み1'])
})

it('閉じた見出しにも「!」（遅れ）と「新」（まだ開いていない）を出す。遅れも新しいものも無ければ出さない', async () => {
  const row = (id, who, x) => ({ key: id, id, src: 'shared', title: id, time: '', who, late: false, done: false, ...x })
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeToday, { list: [row('a', 'offer'), row('b', 'none'), row('c', 'others', { late: true }), row('d', 'others', { done: true })], rowOf: new Map(), now: '10:00',
    split: true, busy: false, error: '', load: 'ok', v: V(3, 4), news: new Set(['a', 'b']) }, { default: () => null }) })
  app.mount(host); await nextTick()
  expect([...host.querySelectorAll('.hs-h')].map(e => e.querySelector('b').textContent + [...e.querySelectorAll('em')].map(x => x.textContent).join(''))).toEqual(['引き受けられる新', '担当者未定新', '自分以外!', '完了済み'])
})

it('残りが無いときは、ほかの人の分が残っていても自分の分のことだけを言い、要確認があれば先にそれを言う', async () => {
  const { ref } = await import('vue')
  const row = (id, who, x) => ({ key: id, id, src: 'shared', title: id, time: '', who, late: false, done: false, ...x }), v = ref(V(0, 1, { rest: true }))
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeToday, { list: [row('a', 'me', { done: true }), row('b', 'others', { busy: true })], rowOf: new Map(), now: '10:00', split: true, busy: false, error: '', load: 'ok', v: v.value }, { default: () => null }) })
  app.mount(host); await nextTick()
  expect(host.querySelector('.hp-none').textContent).toBe('自分のタスクは、全部終わりました')
  expect(host.querySelector('.w-others small').textContent).toBe('進行中 1')
  v.value = V(0, 1, { rest: true, alert: true }); await nextTick()
  expect(host.textContent).toContain('あとは要確認だけです'); expect(host.textContent).not.toContain('全部終わりました')
})
