// @vitest-environment node
// 品目の変更のお知らせ: 何を数えるか・名前の変更・自分の分・まとめの記録（User 2026-12-31）
import { it, expect } from 'vitest'
import { itemNews, itemLogRow } from './itemNews.js'
import { configChanges } from '../../../worker/src/changeLog.js'

let seq = 0
const row = (id, action, changes, by = '高木') => ({ seq: ++seq, at: new Date(2026, 11, 31, 14, 20).toISOString(), by, byId: by, id, action, changes })
const say = (rows, more) => itemNews(rows, id => id === '自分', '2026-12-31', more)

it('新規・変更・削除を数え、並べ方や写真だけの変更と自分の変更は数えない', () => {
  const rows = [row('a', 'create', { name: [null, 'トマト'] }), row('b', 'edit', { name: ['ナス', 'ナス'], prices: [1, 2] }), row('b', 'edit', { units: ['個', '袋'] }),
    row('c', 'delete', { name: ['卵', null] }, '田中'), row('d', 'edit', { tagsR: [null, '冷蔵庫'] }), row('*', 'edit', { order: [null, null] }), row('e', 'create', { name: [null, '塩'] }, '自分')]
  expect(say(rows)).toEqual({ title: '品目の変更：新規 1・変更 1・削除 1', sub: '田中 ほか1人 ・ 今日 14:20' })
  expect(say(rows.slice(4))).toBeNull()
  expect(itemNews(rows.slice(0, 1), () => false, '2027-01-02').sub).toBe('高木 ・ 12/31 14:20')
})
it('サーバーが残す形のまま、名前の変更は変更1つになる', () => {
  const prev = { order: ['トマト'], itemIds: { トマト: 'i1' }, units: { トマト: '個' } }, next = { order: ['ミニトマト'], itemIds: { ミニトマト: 'i1' }, units: { ミニトマト: '個' } }
  const rows = configChanges(prev, next).map(r => row(r.targetId, r.action, r.changes))
  expect(say(rows).title).toBe('品目の変更：変更 1')
})
it('足してすぐ消したものは出さない。足して直したものは新規1つ', () => {
  expect(say([row('a', 'create', { name: [null, '仮'] }), row('a', 'delete', { name: ['仮', null] })])).toBeNull()
  expect(say([row('a', 'create', { name: [null, '卵'] }), row('a', 'edit', { units: [null, '個'] })]).title).toBe('品目の変更：新規 1')
})
it('取り込みのまとめの記録と、読み切れないとき', () => {
  expect(say([row('*', 'bulk', { items: [null, 300], created: [null, 280], removed: [null, 5] })], true).title).toBe('品目の変更：新規 280・変更 15・削除 5 以上')
  expect(itemLogRow({ seq: 'x' })).toBeNull()
})
