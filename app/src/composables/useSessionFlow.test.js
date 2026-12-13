// 棚卸・発注の流れの組み立て（composables/useSessionFlow.ts）。中の動きは App のテスト（App.*.test.js）が外から見る。
// ここで見るのは受け渡しの漏れだけ: 棚卸の画面（components/SessionScreen.vue）が受け取る名前が全部渡っていること、
// App へ返すものが全部あること。名前を1つ落とすと、画面は開いても押したところで止まる。
import { describe, it, expect, vi } from 'vitest'
import { createApp, h, ref } from 'vue'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))

let provided = null
vi.mock('./sessionScreenContext.js', () => ({ provideSessionScreen: (ctx) => { provided = ctx } }))

const { useSessionFlow } = await import('./useSessionFlow.js')

function deps() {
  const fn = () => {}
  const names = [
    '_configPayload', '_loadOrderData', '_localAudit', '_offerCarryStock', '_orderId', '_orderUndecided',
    '_persistConfigToD1', '_pushSnapshot', '_replenishFor', '_restoreOrderDraft', '_setNewSession', '_setOrderNone',
    '_startSessionView', '_todayStr', 'markActivity', 'onCreateRoomFromMain', 'onItemNote', 'onToggleRecountFlag',
    'openUpgrade', 'queueConfigSave', 'showToast',
  ]
  const d = Object.fromEntries(names.map((n) => [n, fn]))
  for (const n of ['homeTab', 'dashboardOpen', 'settingsOpen', 'historyOpen', 'ordersOpen', 'showSync', 'recountOpen']) d[n] = ref(false)
  return {
    ...d, _ORDER_NONE_PREFIX: '__none__', actNoun: ref('棚卸'), activeTimer: ref(null), carriedStock: ref({}),
    currentView: ref('sessions'), detailReturnView: ref('sessions'), detailSession: ref(null), detailSnapshot: ref(null),
    inventoryTableRef: ref(null), practiceMode: ref(false), soloRoom: ref(false),
  }
}

function mount() {
  let out = null
  const app = createApp({ setup() { out = useSessionFlow(deps()); return () => h('div') } })
  app.config.warnHandler = () => {}
  app.mount(document.createElement('div'))
  return { out, app }
}

function destructured(src, call) {
  const m = src.match(new RegExp(`const \\{([^}]*)\\} = ${call}\\(`))
  const names = m[1].split(',').map((s) => s.trim()).filter(Boolean)
  expect(names.length).toBeGreaterThan(30)
  return names
}

describe('useSessionFlow', () => {
  it('棚卸の画面が受け取る名前を全部渡す', () => {
    const { app } = mount()
    const src = readFileSync(join(here, '../components/SessionScreen.vue'), 'utf8')
    const missing = destructured(src, 'useSessionScreen').filter((n) => provided[n] === undefined)
    app.unmount()
    expect(missing).toEqual([])
  })

  it('App が受け取る名前を全部返す', () => {
    const { out, app } = mount()
    const src = readFileSync(join(here, '../App.vue'), 'utf8')
    const missing = destructured(src, 'useSessionFlow').filter((n) => out[n] === undefined)
    app.unmount()
    expect(missing).toEqual([])
  })
})
