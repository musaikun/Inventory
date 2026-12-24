// 今日のタスク: 非公開と全員完了を同じ一覧に混ぜ、済み / 全部を数える
import { it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import HomeToday from './HomeToday.vue'

let app, host
afterEach(() => { app?.unmount(); host?.remove() })
it('非公開は○で済みに、全員完了は自分の分だけ。済んだものは下で開く', async () => {
  const mine = { id: 'p1', text: '私用の準備', day: '2026-12-24', repeat: 'once', completed: [], version: '1' }
  const team = (id, x) => ({ id, text: id, day: '2026-12-26', percent: 50, mine: { done: false, version: 0 }, ...x })
  const ev = []
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeToday, {
    shared: [{ key: 's', id: 's', src: 'shared', title: '検品', time: '', method: 1, owner: '田中', created: '', done: true, offer: false }], rowOf: new Map(),
    mine: [{ t: mine, done: false, sub: '' }], team: [team('手順の確認'), team('避難訓練', { mine: { done: true, version: 1 } })],
    order: 0, now: '10:00', today: '2026-12-24', solo: false, busy: false, error: '',
    onToggleMine: t => ev.push(['mine', t.id]), onToggleTeam: t => ev.push(['team', t.id]), onOpenTeam: t => ev.push(['open', t.id]), onOpenShared: id => ev.push(['shared', id]),
  }) })
  app.mount(host); await nextTick()
  expect(host.querySelector('.ht-bxh span').textContent).toBe('1 / 4 完了')
  expect(host.textContent).toContain('非公開')
  expect(host.textContent).toContain('全員完了 50% ・ 12/26まで ・ 自分は完了')
  expect(host.querySelector('[aria-label="避難訓練を済みにする"]')).toBeNull()
  for (const l of ['私用の準備を済みにする', '手順の確認を済みにする', '避難訓練を開く']) host.querySelector(`[aria-label="${l}"]`).click()
  expect(host.querySelector('[aria-label="検品を開く"]')).toBeNull()
  ;[...host.querySelectorAll('.cap')].at(-1).click(); await nextTick()
  host.querySelector('[aria-label="検品を開く"]').click()
  expect(ev).toEqual([['mine', 'p1'], ['team', '手順の確認'], ['open', '避難訓練'], ['shared', 's']])
})
it('読み込み中・取得できない・0件を分ける', async () => {
  const { ref } = await import('vue')
  const load = ref('loading'), retry = []
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeToday, { shared: [], rowOf: new Map(), mine: [], team: [], order: 0, now: '10:00', today: '2026-12-24', solo: false, busy: false, error: '', load: load.value, onRetry: () => retry.push(1) }) })
  app.mount(host); await nextTick()
  expect(host.textContent).toContain('読み込み中')
  expect(host.textContent).not.toContain('ありません')
  load.value = 'failed'; await nextTick()
  expect(host.textContent).toContain('取得できませんでした')
  expect(host.textContent).not.toContain('タスクはありません')
  host.querySelector('.miss button').click()
  expect(retry).toHaveLength(1)
  load.value = 'ok'; await nextTick()
  expect(host.textContent).toContain('今日のタスクはありません')
})
