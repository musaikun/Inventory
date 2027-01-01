// キーで行を移る・次／前の品目（入力の確認から次の品目へ進むのにも使う）。
// 閉じたグループの品目は飛ばす。2つのグループに出る品目は1回だけ数える（REF-001 で TS へ移す前に今の動きを留めた）。
import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'

let app = null, host = null, table = null, taps = []
const tick = async () => { for (let i = 0; i < 3; i++) await nextTick() }
async function mount(props) {
  const { default: Table } = await import('./InventoryTable.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  taps = []
  app = createApp({ render: () => h(Table, {
    inventory: {}, filledCount: 0, onTap: i => taps.push(i), ...props, ref: r => { table = r },
  }) })
  app.mount(host)
  await tick()
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; table = null; localStorage.clear(); sessionStorage.clear() })

const click = async el => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label)
const row = n => host.querySelector(`.item-row[data-item="${n}"]`)
const group = label => host.querySelector(`tr.group-header-row[data-glabel="${label}"]`)
function key(el, k, opts = {}) {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts })
  el.dispatchEvent(e)
  return e
}

// 4グループ（畳んで始まる）
const four = {
  order: ['にんじん', 'ごぼう', '豚バラ', 'ラップ'],
  categories: { にんじん: '野菜', ごぼう: '根菜', 豚バラ: '肉', ラップ: '資材' },
  axisNames: ['', ''],
}

describe('次／前の品目', () => {
  it('閉じたグループの品目は飛ばす。端では null', async () => {
    await mount({ configSource: four })
    expect(table.getVisibleItems()).toEqual([])
    await click(group('肉'))
    await click(group('根菜'))
    // グループは分類の名前の順（根菜・資材・肉・野菜）
    expect(table.getVisibleItems()).toEqual(['ごぼう', '豚バラ'])
    expect(table.getNextVisibleItem('ごぼう')).toBe('豚バラ')
    expect(table.getNextVisibleItem('豚バラ')).toBeNull()
    expect(table.getPrevVisibleItem('豚バラ')).toBe('ごぼう')
    expect(table.getPrevVisibleItem('ごぼう')).toBeNull()
    expect(table.getNextVisibleItem('にんじん')).toBeNull()   // 見えていない品目から
    expect(table.getPrevVisibleItem('にんじん')).toBeNull()
  })

  it('2つのグループに出る品目は1回だけ数える', async () => {
    const cfg = {
      order: ['にんじん', 'たまねぎ'], categories: {},
      axisNames: ['場所', ''], axisGroupsA: ['冷蔵', '棚'],
      tagsA: { にんじん: ['棚', '冷蔵'], たまねぎ: ['棚'] },
      axisItemOrderA: ['たまねぎ', 'にんじん'],
    }
    await mount({ configSource: cfg })
    await click(button('場所'))
    expect(table.getVisibleItems()).toEqual(['にんじん', 'たまねぎ'])
  })
})

describe('行のキー操作', () => {
  it('↓・↑・Tab・Shift+Tab で見えている隣の行へ移る。止めた既定の動きは起こさない', async () => {
    await mount({ configSource: four })
    await click(group('肉'))
    await click(group('根菜'))
    const scrolled = []
    Element.prototype.scrollIntoView = function () { scrolled.push(this.dataset.item) }
    let e = key(row('ごぼう'), 'ArrowDown')
    expect(e.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(row('豚バラ'))
    expect(scrolled).toEqual(['豚バラ'])                  // 移った行を画面に入れる
    e = key(row('豚バラ'), 'ArrowDown')                     // 最後では動かない
    expect(document.activeElement).toBe(row('豚バラ'))
    key(row('豚バラ'), 'ArrowUp')
    expect(document.activeElement).toBe(row('ごぼう'))
    e = key(row('ごぼう'), 'Tab')
    expect(e.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(row('豚バラ'))
    key(row('豚バラ'), 'Tab', { shiftKey: true })
    expect(document.activeElement).toBe(row('ごぼう'))
  })

  it('Enter・空白はその行を押したのと同じ。ほかのキーは何もしない', async () => {
    await mount({ configSource: four })
    expect(host.querySelector('.item-row'), '閉じたグループの行は作らない').toBeNull()
    await click(group('根菜'))
    await click(group('資材'))
    expect(key(row('ごぼう'), 'Enter').defaultPrevented).toBe(true)
    key(row('ラップ'), ' ')
    expect(taps).toEqual(['ごぼう', 'ラップ'])
    expect(key(row('ラップ'), 'a').defaultPrevented).toBe(false)
    expect(taps).toEqual(['ごぼう', 'ラップ'])
  })
})
