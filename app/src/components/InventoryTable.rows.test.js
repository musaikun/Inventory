// 表の行の組み立て（REF-001 で TS へ移す前に今の動きを留めた）。
// 食材・資材の範囲・非表示・入力済み／未入力・グループ（分類・並び替え・導線）の順と件数・品目リストに無い品目。
import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'

let app = null, host = null
const tick = async () => { for (let i = 0; i < 3; i++) await nextTick() }
async function mount(props) {
  const { default: Table } = await import('./InventoryTable.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(Table, { inventory: {}, filledCount: 0, ...props }) })
  app.mount(host)
  await tick()
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; localStorage.clear() })

const click = async el => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
// 全部開く（帯が少ないと最初から開いているので、閉じているときだけ押す）
const openAll = async () => {
  const t = host.querySelector('.th-toggle')
  if (t && t.getAttribute('aria-expanded') !== 'true') await click(host.querySelector('thead tr'))
}
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label)
const names = () => [...host.querySelectorAll('.item-row')].map(r => r.dataset.item)
const headers = () => [...host.querySelectorAll('.group-header-row')].map(r =>
  `${r.querySelector('.cat-label').textContent.trim()} ${r.querySelector('.cat-badge').textContent.replace(/\s/g, '')}`)
const progress = () => host.textContent.match(/(\d+)\s*\/\s*(\d+)\s*件/)?.slice(1).map(Number)

const base = (extra = {}) => ({
  order: ['にんじん', 'たまねぎ', 'ラップ', 'ごぼう'],
  categories: { にんじん: '野菜', たまねぎ: '野菜', ラップ: '資材', ごぼう: '根菜' },
  axisNames: ['', ''],
  ...extra,
})

describe('食材・資材の範囲', () => {
  it('食材では資材を外し、資材では資材だけ。件数も範囲で数える', async () => {
    await mount({ configSource: base(), categoryScope: 'food', inventory: { にんじん: { qty: 1 }, ラップ: { qty: 2 } } })
    await openAll()
    // 分類の名前の順（根菜・野菜）
    expect(names()).toEqual(['ごぼう', 'にんじん', 'たまねぎ'])
    expect(progress()).toEqual([1, 3])
    app.unmount(); host.remove()
    await mount({ configSource: base(), categoryScope: 'supply', inventory: { にんじん: { qty: 1 }, ラップ: { qty: 2 } } })
    await openAll()
    expect(names()).toEqual(['ラップ'])
    expect(progress()).toEqual([1, 1])
  })
})

describe('入力済み・未入力', () => {
  it('入力済みは数の入った品目、未入力は品目リストの中の入っていない品目（リストに無い品目は出さない）', async () => {
    await mount({ configSource: base(), inventory: { にんじん: { qty: 1 }, 持ち込み: { qty: 3 } } })
    await openAll()
    expect(names()).toEqual(expect.arrayContaining(['持ち込み']))
    await click(button('入力済み'))
    await openAll()
    expect(names().sort()).toEqual(['にんじん', '持ち込み'].sort())
    await click(button('未入力'))
    await openAll()
    expect(names().sort()).toEqual(['ごぼう', 'たまねぎ', 'ラップ'].sort())
  })

  it('発注では、発注数・発注なしで確定・在庫のどれかがあれば確認済み', async () => {
    await mount({
      configSource: base(), orderMode: true,
      orderMap: { にんじん: { orderQty: 2 } }, orderNone: ['たまねぎ'], inventory: { ラップ: { qty: 1 } },
    })
    await openAll()
    expect(progress()).toEqual([3, 4])
    await click(button('未確認'))
    await openAll()
    expect(names()).toEqual(['ごぼう'])
  })
})

describe('グループの順と件数', () => {
  it('分類は分類コードの順。帯の件数は絞り込みに関係なく範囲の全体で数える', async () => {
    await mount({ configSource: base({ categoryCodes: { 根菜: 1, 野菜: 2, 資材: 3 } }), inventory: { にんじん: { qty: 1 } } })
    expect(headers()).toEqual(['根菜 0/1', '野菜 1/2', '資材 0/1'])
    await click(button('未入力'))
    expect(headers()).toEqual(['根菜 0/1', '野菜 1/2', '資材 0/1'])
  })

  it('並び替えは決めたグループの順。2つに入る品目は両方に出し、どこにも入らない品目は「その他」で最後', async () => {
    const cfg = base({
      axisNames: ['場所', ''], axisGroupsA: ['冷蔵', '棚'],
      tagsA: { にんじん: ['棚', '冷蔵'], たまねぎ: ['棚'] },
      axisItemOrderA: ['たまねぎ', 'にんじん'],
    })
    await mount({ configSource: cfg, inventory: { にんじん: { qty: 1 } } })
    await click(button('場所'))
    expect(headers()).toEqual(['冷蔵 1/1', '棚 1/2', 'その他 0/2'])
    await openAll()
    expect(names()).toEqual(['にんじん', 'たまねぎ', 'にんじん', 'ラップ', 'ごぼう'])
  })

  it('導線があれば最初は導線の順。入っていない品目は「導線に入っていない」で最後', async () => {
    const cfg = base({ axisGroupsR: ['入口', '奥'], tagsR: { ごぼう: ['入口'], にんじん: ['奥'] } })
    await mount({ configSource: cfg })
    expect(headers()).toEqual(['入口 0/1', '奥 0/1', '導線に入っていない 0/2'])
  })
})

describe('行に出すもの', () => {
  it('ケース入数を品目の下に出す', async () => {
    await mount({ configSource: base({ lotSizes: { にんじん: 12 } }) })
    await openAll()
    expect(host.querySelector('[data-item="にんじん"]').textContent).toContain('ケース入数: 12')
  })
})
