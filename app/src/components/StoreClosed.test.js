// 店の休業日の画面と、定期の「この日から」
import { it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

const sent = vi.hoisted(() => [])
vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', ApiError: Error, setAuthInvalidatedHandler: vi.fn(),
  apiFetch: vi.fn(async (path, o) => { const b = JSON.parse(o?.body ?? '{}'); sent.push([path, b]); return { ok: true, closed: { week: b.week, dates: b.dates, updatedAt: 't1' } } }) }))
const tick = async () => { for (let i = 0; i < 8; i++) await nextTick() }
let app, host
const mount = async (C, props) => { host = document.body.appendChild(document.createElement('div')); app = createApp({ render: () => h(C, props?.()) }); app.mount(host); await tick() }
const btn = t => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === t)
beforeEach(() => { localStorage.clear(); localStorage.setItem('inventory_shop_code', 'SHOPAA'); sent.length = 0; vi.resetModules() })
afterEach(() => { app?.unmount(); document.body.innerHTML = '' })

it('曜日を押すと今日からの休みとして送り、もう一度で外れる。古い Worker では出さない', async () => {
  const { routinePlan } = await import('../composables/taskFeatures.js')
  const { shopCode } = await import('../composables/storeShopCode.js'); shopCode.value = 'SHOPAA'
  const { localDateKey } = await import('../utils/localDate.js')
  const { default: C } = await import('./StoreClosed.vue')
  await mount(C)
  expect(host.querySelector('.sc')).toBeNull()
  routinePlan.value = true; await tick()
  host.querySelector('.sc').click(); await tick()   // 変えるのは上に開くページ
  btn('水').click(); await tick()
  expect(sent.at(-1)).toEqual(['/store/SHOPAA/checklists/closed', { week: [[localDateKey(), '3']], dates: [], baseUpdatedAt: null }])
  expect(host.querySelector('.sc').textContent).toContain('毎週 水')
  btn('水').click(); await tick()
  expect(sent.at(-1)[1]).toMatchObject({ week: [[localDateKey(), '']], baseUpdatedAt: 't1' })
  btn('臨時の休みを追加').click(); await tick()
  expect(sent.at(-1)[1].dates).toEqual([[localDateKey(), localDateKey()]])
})
it('「この日から」は明日以降で、始まる日より後から選ぶ', async () => {
  const { routinePlan } = await import('../composables/taskFeatures.js'); routinePlan.value = true
  const { default: C } = await import('./RoutineScope.vue')
  const day = ref(''), from = ref('')
  await mount(C, () => ({ id: 'x', start: '2999-01-31', modelValue: day.value, 'onUpdate:modelValue': v => { day.value = v }, from: from.value, 'onUpdate:from': v => { from.value = v } }))
  btn('この日から').click(); await tick()
  expect(from.value).toBe('2999-02-01')
  expect(host.querySelector('input[type=date]').min).toBe('2999-02-01')
  btn('これから全部').click(); await tick()
  expect(from.value).toBe('')
})
