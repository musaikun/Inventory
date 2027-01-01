// 自分のみ・全員完了: 1回だけは「今日」、繰り返しは「繰り返し」へ。戻すときは今の一覧から探し直す
import { it, expect } from 'vitest'
import { ref } from 'vue'
import { useHomeOwn } from './useHomeOwn.js'

const T = '2027-01-01'
const mine = (id, x) => ({ id, text: id, day: T, repeat: 'once', completed: [], version: '1', ...x })
const team = (id, x) => ({ id, text: id, day: T, percent: 50, mine: { done: false, version: 0 }, ...x })
function setup(items, groups) {
  const log = [], said = []
  const personal = ref({ ready: true, items, today: T, scheduled: () => true, done: t => t.completed.includes(T), describe: t => (t.repeat === 'once' ? t.day : '毎日'), toggle: async t => { log.push(['mine', t.id, t.version]); return true }, open: t => log.push(['open', t.id]) })
  const g = ref({ ready: true, items: groups, toggle: async t => { log.push(['team', t.id]); return true }, show: t => log.push(['show', t.id]) })
  return { log, said, personal, own: useHomeOwn({ personal, groups: g, today: ref(T), split: () => true, check: async (title, mark, back) => { said.push({ title, back }); await mark() } }) }
}
it('繰り返すものと1回だけのものを分け、2行目と○を決める', () => {
  const { own } = setup([mine('買い物'), mine('ふり返り', { repeat: 'daily' })],
    [team('手順', { day: '2027-01-03' }), team('体調', { rule: 'r' }), team('昨日の体調', { rule: 'r', day: '2026-12-31' }), team('訓練', { mine: { done: true, version: 1 } }), team('見るだけ', { mine: null }), team('先月', { percent: 100, day: '2026-12-01' })])
  const say = r => [r.id, r.sub, r.markable, r.who]
  expect(own.once.value.map(say)).toEqual([['買い物', '非公開', true, 'me'], ['手順', '全員完了 50% ・ 1/3まで', true, 'me'], ['訓練', '全員完了 50% ・ 自分は完了', false, 'me'], ['見るだけ', '全員完了 50%', false, 'others']])
  expect(own.repeat.value.map(say), '繰り返しの過ぎた回は持ち越さない').toEqual([['ふり返り', '非公開 ・ 毎日', true, 'me'], ['体調', '全員完了 50%', true, 'me']])
})
it('✓を付け、戻すときは新しい版で送る', async () => {
  const { own, log, said, personal } = setup([mine('買い物')], [team('手順')])
  await own.check(own.once.value[0])
  personal.value.items = [mine('買い物', { version: '2', completed: [T] })]
  await said[0].back()
  await own.check(own.once.value[1]); own.open(own.once.value[0]); own.open(own.once.value[1])
  expect(log).toEqual([['mine', '買い物', '1'], ['mine', '買い物', '2'], ['team', '手順'], ['open', '買い物'], ['show', '手順']])
})
