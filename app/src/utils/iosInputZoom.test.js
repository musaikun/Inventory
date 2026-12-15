import { describe, it, expect } from 'vitest'
import { isIos, iosViewport, installIosInputZoom } from './iosInputZoom'

describe('iOS だけ入力欄の自動の拡大を止める（指の拡大は許したまま）', () => {
  it('iPhone・iPad（Mac と名乗る）を iOS と見る。Android・PC は見ない', () => {
    expect(isIos({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 })).toBe(true)
    expect(isIos({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true)
    expect(isIos({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false)
    expect(isIos({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7)', platform: 'Linux armv8l', maxTouchPoints: 5 })).toBe(false)
  })
  it('maximum-scale=1 を1回だけ足す（user-scalable=no は足さない）', () => {
    expect(iosViewport('width=device-width, initial-scale=1.0')).toBe('width=device-width, initial-scale=1.0, maximum-scale=1')
    expect(iosViewport('width=device-width, maximum-scale=1')).toBe('width=device-width, maximum-scale=1')
  })
  it('iOS でなければ viewport を変えない', () => {
    document.head.innerHTML = '<meta name="viewport" content="width=device-width, initial-scale=1.0">'
    installIosInputZoom(document, { userAgent: 'Android', platform: 'Linux', maxTouchPoints: 5 })
    expect(document.querySelector('meta[name="viewport"]').getAttribute('content')).toBe('width=device-width, initial-scale=1.0')
    installIosInputZoom(document, { userAgent: 'iPhone', platform: 'iPhone', maxTouchPoints: 5 })
    expect(document.querySelector('meta[name="viewport"]').getAttribute('content')).toBe('width=device-width, initial-scale=1.0, maximum-scale=1')
  })
})
