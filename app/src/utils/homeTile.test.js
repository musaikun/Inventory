import { it, expect } from 'vitest'
import { menuSections } from './homeTile.js'

const t = key => ({ key, label: key, d: [] })
it('メニュー: 出せるものだけを決まった並びで分け、空の見出しは出さない。分け方に無いものも落とさない', () => {
  const got = menuSections(['settings', 'stock', 'inventory', 'new', 'history'].map(t)).map(s => [s.label, s.tiles.map(x => x.key)])
  expect(got).toEqual([['在庫', ['inventory', 'stock']], ['記録・設定', ['history', 'settings', 'new']]])
})

it('「AI とつなぐ」はいちばん下の「準備中」に、これから足す機能と並ぶ（User 2027-01-01）', () => {
  const got = menuSections(['ai', 'stock', 'linebot', 'haccp'].map(t)).map(s => [s.label, s.tiles.map(x => x.key)])
  expect(got).toEqual([['在庫', ['stock']], ['準備中', ['ai', 'linebot', 'haccp']]])
})
