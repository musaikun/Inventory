// メモの中の URL・メール・電話番号を押して開ける（UX-001・User 2027-01-01）
import { describe, it, expect } from 'vitest'
import { textParts } from './textLinks.js'

const links = t => textParts(t).filter(p => p.href).map(p => [p.text, p.href])

describe('textParts', () => {
  it('文はそのまま残り、URL・メール・電話だけが開ける部分になる', () => {
    const t = '手順は https://youtu.be/abc?t=10 を見て。\n業者 03-1234-5678、a.b+c@example.co.jp'
    expect(textParts(t).map(p => p.text).join('')).toBe(t)
    expect(links(t)).toEqual([['https://youtu.be/abc?t=10', 'https://youtu.be/abc?t=10'], ['03-1234-5678', 'tel:0312345678'], ['a.b+c@example.co.jp', 'mailto:a.b+c@example.co.jp']])
  })
  it('日本語が続いても、かっこや句点に挟まれても、URL だけを切り出す', () => {
    expect(links('https://example.com/aを見て').map(x => x[0])).toEqual(['https://example.com/a'])
    expect(links('(https://example.com/a). [https://example.com/b]').map(x => x[0])).toEqual(['https://example.com/a', 'https://example.com/b'])
    expect(links('https://ja.wikipedia.org/wiki/A_(B)').map(x => x[0])).toEqual(['https://ja.wikipedia.org/wiki/A_(B)'])
  })
  it('電話: 携帯・フリーダイヤル・+81 は拾い、日付・商品コード・数量は拾わない', () => {
    expect(links('090-1234-5678 / 0120-123-456 / 09012345678 / +81-90-1234-5678').map(x => x[1])).toEqual(['tel:09012345678', 'tel:0120123456', 'tel:09012345678', 'tel:+819012345678'])
    expect(links('2027-01-01 4901234567894 No.A0312345678 0312345678901 1000000000')).toEqual([])
  })
  it('決めた形のほかは開けない', () => {
    expect(links('javascript:alert(1) data:text/html,x file:///etc app://open intent://x http:// https://[')).toEqual([])
  })
  it('空・何も無い文', () => { expect([textParts(''), textParts('掃除')]).toEqual([[], [{ text: '掃除' }]]) })
})
