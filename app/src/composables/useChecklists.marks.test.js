// 続けて✓を付けたとき、先の1件の答え・失敗で、ほかの✓を消さない（UX-001）
import { describe, it, expect, vi, beforeEach } from 'vitest'
const post = vi.hoisted(() => vi.fn())
const pull = vi.hoisted(() => vi.fn())
vi.mock('./useStore.js', async (orig) => ({ ...(await orig()), loadChecklistsFromD1: pull, saveChecklistToD1: vi.fn(), saveClosedToD1: vi.fn(), markChecklistInD1: post }))
import { checklistRuns, resetLocalData, markChecklistItem, pullChecklists, runOf } from './useChecklists.js'
import { forgetSending } from './checklistMarks.js'
import { localDateKey } from '../utils/localDate.js'

const day = localDateKey()
const cl = { id: 'c1', name: '開店', repeat: 'daily', startDate: day, items: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }] }
const run = (at, ...ids) => ({ checklistId: 'c1', date: day, slot: '', items: cl.items, marks: Object.fromEntries(ids.map(i => [i, { s: 'done', by: 'x' }])), updatedAt: at })
const on = () => Object.keys(runOf(cl, day).marks).sort()
let calls
beforeEach(async () => {
  forgetSending()
  pull.mockResolvedValue({ ok: true, checklists: [cl], runs: [run('2026-01-01T00:00:00.000Z')] })
  await pullChecklists()
  calls = []
  post.mockReset().mockImplementation(() => new Promise((ok, ng) => calls.push({ ok, ng })))
})
const tickBoth = () => [markChecklistItem(cl, { date: day, slot: '' }, 'a', 'done'), markChecklistItem(cl, { date: day, slot: '' }, 'b', 'done')]

describe('続けて✓を付ける', () => {
  it('先の答えが来ても、送っている途中の✓は消えない', async () => {
    const [a, b] = tickBoth()
    calls[0].ok({ run: run('2026-01-01T00:00:01.000Z', 'a') }); await a
    expect(on()).toEqual(['a', 'b'])
    calls[1].ok({ run: run('2026-01-01T00:00:02.000Z', 'a', 'b') }); await b
    expect(on()).toEqual(['a', 'b'])
  })
  it('先の1件が失敗しても、保存できた✓は残る', async () => {
    const [a, b] = tickBoth()
    calls[1].ok({ run: run('2026-01-01T00:00:02.000Z', 'b') }); await b
    expect(on()).toEqual(['a', 'b'])
    calls[0].ng(new Error('HTTP 500')); await expect(a).rejects.toThrow()
    expect(on()).toEqual(['b'])
  })
  it('答えの順番が入れ替わっても、新しい方を残す', async () => {
    const [a, b] = tickBoth()
    calls[1].ok({ run: run('2026-01-01T00:00:02.000Z', 'a', 'b') }); await b
    calls[0].ok({ run: run('2026-01-01T00:00:01.000Z', 'a') }); await a
    expect(on()).toEqual(['a', 'b'])
  })
  it('送っている途中に読み直しても消えない。失敗したら元に戻る', async () => {
    const a = markChecklistItem(cl, { date: day, slot: '' }, 'a', 'done')
    await pullChecklists()
    expect(on()).toEqual(['a'])
    calls[0].ng(new Error('x')); await expect(a).rejects.toThrow()
    expect(on()).toEqual([])
  })
  it('途中でログアウトしたら、あとから来た答えを残さない', async () => {
    const a = markChecklistItem(cl, { date: day, slot: '' }, 'a', 'done')
    resetLocalData()
    calls[0].ok({ run: run('2026-01-01T00:00:01.000Z', 'a') }); await a
    expect(checklistRuns.value).toEqual({})
  })
})
