// ポリシーの大事な変更のお知らせ（RET-001）。端末で一度だけ・施行日から60日まで・ほかの確認と重ねない
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { maybeShowPolicyNotice, NOTICE } from './usePolicyNotice.js'
import { confirmState, answerConfirm } from './askConfirm.js'

beforeEach(() => { localStorage.clear(); confirmState.value = null })

describe('maybeShowPolicyNotice', () => {
  it('一度だけ出す。「詳しく見る」でポリシーを開く', async () => {
    const openPolicy = vi.fn()
    const p = maybeShowPolicyNotice({ today: '2026-12-05', openPolicy })
    expect(confirmState.value.title).toBe(NOTICE.title)
    answerConfirm(false)
    expect(await p).toBe(true)
    expect(openPolicy).toHaveBeenCalled()
    expect(await maybeShowPolicyNotice({ today: '2026-12-06', openPolicy })).toBe(false)
  })
  it('施行日から60日を過ぎたら・ほかの確認を出している間は出さない', async () => {
    expect(await maybeShowPolicyNotice({ today: '2027-04-03' })).toBe(false)
    confirmState.value = { title: '別の確認', resolve: () => {} }
    expect(await maybeShowPolicyNotice({ today: '2026-12-05' })).toBe(false)
    confirmState.value = null
    maybeShowPolicyNotice({ today: '2026-12-05', openPolicy: () => {} })
    expect(confirmState.value?.title).toBe(NOTICE.title)
  })
})
