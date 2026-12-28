/**
 * 過去棚卸取込モーダルの細部。型を付ける前に、出す文字・閉じ方・取消のあとの画面・
 * 再試行で例外が出たときに残す日を留める。
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { buildPastImportPlan, OUTCOME_FAILED, OUTCOME_UNKNOWN, ON_CONFLICT_REPLACE } from '../services/pastImportPlan.js'
import { seen } from '../test-stubs/seen.js'

let app = null
let host = null

const PLAN_DAYS = [
  { date: '2026-05-01', items: [{ item: '米', qty: 3, unitPrice: 1000 }] },
  { date: '2026-05-08', items: [{ item: '米', qty: 2 }] },
  { date: '2026-05-15', items: [{ item: '米', qty: 1 }] },
]
const DATES = PLAN_DAYS.map(d => d.date)
const plan0 = (opts = {}) => buildPastImportPlan(PLAN_DAYS, { importBatchId: 'imp_test', ...opts })

async function mount({ plan, confirmImport, undoImport, filename = '過去棚卸.csv' } = {}) {
  const { default: Modal } = await import('./PastStocktakeImportModal.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  const events = { imported: [], close: 0, resolve: [] }
  app = createApp({
    render: () => h(Modal, {
      plan: plan ?? plan0(),
      filename,
      confirmImport: confirmImport ?? (async () => ({ importBatchId: 'imp_test', saved: [], failed: [], ok: false })),
      undoImport: undoImport ?? (async () => ({ ok: true, removedOnServer: 0, removedLocally: 0 })),
      onImported: (r) => events.imported.push(r),
      onClose: () => { events.close++ },
      onResolve: (r) => events.resolve.push(r),
    }),
  })
  app.mount(host)
  await nextTick()
  return events
}

afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null
})

const all = (sel) => [...host.querySelectorAll(sel)]
const text = (sel) => seen(host.querySelector(sel))
const button = (label) => all('button').find(b => b.textContent.includes(label))
const flush = async () => { for (let i = 0; i < 4; i++) await nextTick() }
async function click(label) { button(label).click(); await flush() }
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }

/** 指定した日を結果不明にして返す confirm（2回目以降は全部受け取る） */
function unknownThenOk(unknown) {
  let n = 0
  return vi.fn(async (only) => {
    const first = n++ === 0
    const dates = only ?? DATES
    return {
      importBatchId: 'imp_test',
      saved: dates.filter(d => !(first && unknown.includes(d))).map(d => ({ date: d, sessionId: `s-${d}` })),
      failed: first ? dates.filter(d => unknown.includes(d)).map(d => ({ date: d, error: '応答なし', outcome: OUTCOME_UNKNOWN, retryable: true })) : [],
      ok: !first,
    }
  })
}

describe('取込前に出す文字', () => {
  it('ファイル名・日数・品目数・日ごとの金額を出す', async () => {
    await mount()
    expect(text('.src-file')).toBe('過去棚卸.csv')
    expect(text('.src-now')).toBe('3日分 / 3品目')
    expect(all('.skip-row').map(r => r.querySelector('.skip-reason').textContent.trim())).toEqual(['3,000円', '金額なし', '金額なし'])
  })

  it('ファイル名が無ければ出さない', async () => {
    await mount({ filename: '' })
    expect(host.querySelector('.src-file')).toBeNull()
  })

  it('同じ日にある日だけを並べ、既存の中身と選んだ扱いを出す', async () => {
    const plan = plan0({ existing: [
      { date: '2026-05-08', sessionId: 'a', source: 'stocktake' },
      { date: '2026-05-08', sessionId: 'b', source: 'import' },
    ] })
    plan.days[1].resolution = ON_CONFLICT_REPLACE
    const ev = await mount({ plan })
    expect(all('.conflict-day')).toHaveLength(1)
    expect(text('.conflict-date')).toBe('2026-05-08 既存 2件（棚卸・取込）')
    const radios = all('.conflict-day input')
    expect(radios.map(r => r.checked)).toEqual([false, true])
    expect(all('.skip-reason').map(e => e.textContent.replace(/\s+/g, ' ').trim())).toEqual(['3,000円', '金額なし ／ 置き換え', '金額なし'])

    radios[0].checked = true
    radios[0].dispatchEvent(new Event('change', { bubbles: true }))
    expect(ev.resolve).toEqual([{ date: '2026-05-08', resolution: 'add' }])
  })

  it('読めない行は20行まで出し、扱いを選ぶまで止める理由を出す', async () => {
    const rowErrors = Array.from({ length: 23 }, (_, i) => ({ line: i + 2, columnLabel: '数量', value: 'x', reason: 'ng' }))
    await mount({ plan: { ...plan0(), rowErrors } })
    expect(all('.err-row')).toHaveLength(20)
    expect(text('.err-more')).toBe('ほか3行')
    expect(text('.actions ~ .blocked-note, .blocked-note')).toBe('取り込めない行の扱いを選ぶと取り込めます。')
    const ack = host.querySelector('.err-ack input')
    ack.checked = true
    ack.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    expect(host.querySelector('.blocked-note')).toBeNull()
  })

  it('取り込む日が無ければ押せない', async () => {
    await mount({ plan: { importBatchId: 'imp_x', days: [], totals: { days: 0, items: 0, conflicts: 0 } } })
    expect(button('取り込む').disabled).toBe(true)
  })
})

describe('閉じる', () => {
  it('取込前は Escape で閉じ、閉じる処理は1回だけ', async () => {
    const ev = await mount()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    host.querySelector('.modal-overlay').click()
    await click('キャンセル')
    expect(ev.close).toBe(1)
  })

  it('外側を押しても閉じる。中を押しても閉じない', async () => {
    const ev = await mount()
    host.querySelector('.past-sheet').click()
    expect(ev.close).toBe(0)
    host.querySelector('.modal-overlay').click()
    expect(ev.close).toBe(1)
  })
})

describe('取り込んだあとの画面', () => {
  it('全部受け取られたら成功の色で出し、閉じるに変わる', async () => {
    const ev = await mount({ confirmImport: unknownThenOk([]) })
    await click('取り込む')
    expect(host.querySelector('.msg').className).toBe('msg success')
    expect(text('.msg')).toBe('[check] 3日分をサーバーに保存しました。')
    expect(button('閉じる')).toBeTruthy()
    expect(ev.imported).toHaveLength(1)
    expect(all('.policy-note').some(p => p.textContent.includes('1つのまとまりとして取り消せます'))).toBe(true)
  })

  it('一部が結果不明なら警告の色で残りの日数を出す', async () => {
    await mount({ confirmImport: unknownThenOk(['2026-05-08']) })
    await click('取り込む')
    expect(host.querySelector('.msg').className).toBe('msg warning')
    expect(text('.msg')).toBe('[check] 2日分を保存しました。残り1日は確認が必要です。')
    expect(text('.warn-inline')).toMatch(/^1日は応答が届かず/)
    expect(all('.skip-row .skip-name').map(e => [e.textContent.trim(), e.className])).toEqual([['結果不明', 'skip-name st-unknown']])
    expect(text('.skip-row .skip-reason')).toBe('応答なし')
  })

  it('保存されなかった日は「保存されず」と出す', async () => {
    await mount({ confirmImport: async () => ({ importBatchId: 'imp_test', saved: [], ok: false,
      failed: [{ date: '2026-05-01', error: '多すぎます', outcome: OUTCOME_FAILED, retryable: false }] }) })
    await click('取り込む')
    expect(all('.skip-row .skip-name').map(e => [e.textContent.trim(), e.className])).toEqual([['保存されず', 'skip-name st-failed']])
  })

  it('1日も受け取られなければ imported を出さない', async () => {
    const ev = await mount({ confirmImport: unknownThenOk(DATES) })
    await click('取り込む')
    expect(ev.imported).toEqual([])
  })

  it('取込IDはサーバーが返したものを出す', async () => {
    await mount({ confirmImport: async () => ({ importBatchId: 'imp_srv', saved: [{ date: '2026-05-01', sessionId: 's' }], failed: [], ok: true }) })
    await click('取り込む')
    expect(text('.batch-id')).toBe('imp_srv')
  })

  it('再試行で例外が出たら、送った日だけを結果不明にする', async () => {
    let n = 0
    const confirmImport = vi.fn(async () => {
      if (n++ > 0) throw new TypeError('Failed to fetch')
      return { importBatchId: 'imp_test', saved: [{ date: '2026-05-01', sessionId: 's1' }, { date: '2026-05-15', sessionId: 's3' }], ok: false,
        failed: [{ date: '2026-05-08', error: '応答なし', outcome: OUTCOME_UNKNOWN, retryable: true }] }
    })
    await mount({ confirmImport })
    await click('取り込む')
    await click('同じ取込IDで再試行')
    expect(confirmImport.mock.calls[1][0]).toEqual(['2026-05-08'])
    expect(all('.skip-row .skip-line').map(e => e.textContent)).toEqual(['2026-05-08'])
    expect(text('.skip-row .skip-reason')).toBe('Failed to fetch')
  })

  it('保存中・再試行中・取消中はそう書く', async () => {
    const d1 = deferred()
    let n = 0
    const confirmImport = vi.fn(() => (n++ === 0 ? unknownThenOk(['2026-05-08'])() : d1.promise))
    const d2 = deferred()
    await mount({ confirmImport, undoImport: () => d2.promise })
    await click('取り込む')
    button('同じ取込IDで再試行').click(); await flush()
    expect(button('再試行中…')).toBeTruthy()
    d1.resolve({ importBatchId: 'imp_test', saved: [], failed: [{ date: '2026-05-08', error: 'x', outcome: OUTCOME_UNKNOWN, retryable: true }], ok: false })
    await flush()
    button('この取込を取り消す').click(); await flush()
    expect(button('取り消し中…')).toBeTruthy()
    d2.resolve({ ok: true, removedOnServer: 1 })
    await flush()
  })

  it('取り込む間は「保存中…」', async () => {
    const d = deferred()
    await mount({ confirmImport: () => d.promise })
    button('取り込む').click(); await flush()
    expect(button('保存中…')).toBeTruthy()
    d.resolve({ importBatchId: 'imp_test', saved: [], failed: [], ok: false })
    await flush()
  })
})

describe('閉じられないときの説明', () => {
  it('再試行・取消を押すと、閉じられない説明を消す', async () => {
    await mount({ confirmImport: unknownThenOk(['2026-05-08']) })
    await click('取り込む')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(text('.blocked-note')).toMatch(/^結果不明が残っているため閉じられません/)
    await click('同じ取込IDで再試行')
    expect(host.querySelector('.blocked-note')).toBeNull()
  })

  it('取消を押しても説明を消す', async () => {
    const d = deferred()
    await mount({ confirmImport: unknownThenOk(['2026-05-08']), undoImport: () => d.promise })
    await click('取り込む')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    button('この取込を取り消す').click(); await flush()
    expect(host.querySelector('.blocked-note')).toBeNull()
    d.resolve({ ok: true, removedOnServer: 1 })
    await flush()
  })
})

describe('取り消したあと', () => {
  it('取消の結果を日数と取込IDつきで出し、再試行・取消・警告を引っ込めて閉じられる', async () => {
    const ev = await mount({ confirmImport: unknownThenOk(['2026-05-08']), undoImport: async () => ({ ok: true, removedOnServer: 2 }) })
    await click('取り込む')
    await click('この取込を取り消す')
    expect(text('.msg')).toBe('[check] 取り消しました。')
    expect(all('.policy-note').map(p => p.textContent.trim())).toContain('この取込（imp_test）のぶんをサーバーから2日分取り消しました。')
    expect(all('.policy-note').some(p => p.textContent.includes('1つのまとまりとして取り消せます'))).toBe(false)
    expect(button('同じ取込IDで再試行')).toBeUndefined()
    expect(button('この取込を取り消す')).toBeUndefined()
    expect(host.querySelector('.warn-inline')).toBeNull()
    expect(ev.imported.at(-1)).toMatchObject({ undone: true, saved: [], failed: [] })
    expect(button('閉じる').disabled).toBe(false)
  })

  it('「先に取消」の日も、取り消したら案内を引っ込める', async () => {
    await mount({
      confirmImport: async () => ({ importBatchId: 'imp_test', saved: [{ date: '2026-05-01', sessionId: 's' }], ok: false,
        failed: [{ date: '2026-05-08', error: '先に取り消して', outcome: OUTCOME_FAILED, retryable: true, mustCancel: true }] }),
      undoImport: async () => ({ ok: true, removedOnServer: 1 }),
    })
    await click('取り込む')
    expect(host.querySelector('.warn-inline[role=alert]')).not.toBeNull()
    await click('この取込を取り消す')
    expect(host.querySelector('.warn-inline[role=alert]')).toBeNull()
  })

  it('取消の失敗は失敗の色で出し、次に押したら前の文面を消す', async () => {
    const d = deferred()
    let n = 0
    const undoImport = vi.fn(() => (n++ === 0 ? Promise.reject(new Error('だめでした')) : d.promise))
    await mount({ confirmImport: unknownThenOk([]), undoImport })
    await click('取り込む')
    await click('この取込を取り消す')
    const note = all('.policy-note').find(p => p.textContent.includes('だめでした'))
    expect(note.textContent.trim()).toBe('だめでした（取込ID imp_test）')
    expect(note.classList.contains('undo-failed')).toBe(true)
    button('この取込を取り消す').click(); await flush()
    expect(all('.policy-note').some(p => p.textContent.includes('だめでした'))).toBe(false)
    d.resolve({ ok: true, removedOnServer: 0 })
    await flush()
  })

  it('取消の例外に文面が無ければ既定の文面', async () => {
    await mount({ confirmImport: unknownThenOk([]), undoImport: () => Promise.reject({}) })
    await click('取り込む')
    await click('この取込を取り消す')
    expect(all('.policy-note').map(p => p.textContent.trim())).toContain('取り消せませんでした。（取込ID imp_test）')
  })
})
