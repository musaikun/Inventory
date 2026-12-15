// 「許可する」画面の読み取り（User 2026-12-15「1と2を直して」の2）: 名乗りと別に、戻り先で見分けた結果を受け取る
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'

const apiFetch = vi.fn()
vi.mock('../utils/api.js', () => ({ apiFetch: (...a) => apiFetch(...a) }))
vi.mock('./storeShopCode.js', () => ({ shopCode: ref('SHOPAA') }))
const { readAiConnect } = await import('./aiConnect.js')
const ID = 'oar_0123456789abcdef0123456789abcdef'
beforeEach(() => apiFetch.mockReset())

describe('readAiConnect', () => {
  it('公式の戻り先なら known と確かめた名前', async () => {
    apiFetch.mockResolvedValue({ clientName: 'Claude', redirectHost: 'claude.ai', scopes: ['read'], trust: 'known', knownAs: 'Claude' })
    expect(await readAiConnect(ID)).toEqual({ clientName: 'Claude', redirectHost: 'claude.ai', scopes: ['read'], trust: 'known', knownAs: 'Claude' })
    expect(apiFetch).toHaveBeenCalledWith(`/store/SHOPAA/ai-connect/${ID}`)
  })
  it('分からない・無い値は unknown（確かめられないものとして注意を出す）', async () => {
    apiFetch.mockResolvedValue({ clientName: 'ChatGPT', redirectHost: 'evil.test', scopes: ['read'], trust: 'trusted' })
    expect(await readAiConnect(ID)).toMatchObject({ clientName: 'ChatGPT', trust: 'unknown', knownAs: '' })
    apiFetch.mockResolvedValue({ clientName: 'X', redirectHost: 'x.test', scopes: ['read'] })
    expect((await readAiConnect(ID)).trust).toBe('unknown')
  })
})
