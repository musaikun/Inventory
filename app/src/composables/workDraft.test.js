// 業務の追加の下書き: 同じ店の同じ人だけ・7日
import { it, expect, beforeEach, vi } from 'vitest'

let who = 'a'
vi.mock('./useDeviceId.js', () => ({ actorId: () => who }))
vi.mock('./storeShopCode.js', () => ({ shopCode: { value: 'SHOPAA' } }))
const { saveDraft, readDraft, clearDraft } = await import('./workDraft.js')
beforeEach(() => { localStorage.clear(); who = 'a'; vi.useRealTimers() })

it('一時保存と入力途中を別に持ち、消したら鍵ごと無くなる', () => {
  saveDraft('kept', { name: 'A' })
  saveDraft('auto', { name: 'B' })
  expect(readDraft('kept')).toEqual({ draft: { name: 'A' } })
  expect(readDraft('auto')).toEqual({ draft: { name: 'B' } })
  clearDraft('auto'); clearDraft('kept')
  expect(localStorage).toHaveLength(0)
})
it('ほかの人には出さない', () => {
  saveDraft('auto', { name: 'A' })
  who = 'b'
  expect(readDraft('auto')).toBeNull()
})
it('7日を過ぎたら出さない', () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-01'))
  saveDraft('auto', { name: 'A' })
  vi.setSystemTime(new Date('2026-12-07')); expect(readDraft('auto')).not.toBeNull()
  vi.setSystemTime(new Date('2026-12-09')); expect(readDraft('auto')).toBeNull()
})
