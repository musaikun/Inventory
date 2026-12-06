// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
import { describe, it, expect } from 'vitest'
import { parsePackSpec } from './packSpec.js'

describe('規格から入数を読む（D-050④）', () => {
  it('間の単位があるもの', () => {
    const v = { caseSize: 500, inner: { name: '袋', size: 50 } }
    for (const t of ['50入×10袋', '50個×10袋', '50×10', '５０ｘ１０', '50*10', '10袋×50入', '500(50×10)', '50入10袋']) expect(parsePackSpec(t), t).toEqual(v)
    expect(parsePackSpec('12本×2箱')).toEqual({ caseSize: 24, inner: { name: '箱', size: 12 } })
    expect(parsePackSpec('6×4P')).toEqual({ caseSize: 24, inner: { name: 'パック', size: 6 } })
  })
  it('入数だけ', () => {
    for (const t of ['24入', '24本入', '入数24', '24']) expect(parsePackSpec(t), t).toEqual({ caseSize: 24, inner: null })
    expect(parsePackSpec('24×1')).toEqual({ caseSize: 24, inner: null })
  })
  it('入数でないものは読まない', () => {
    for (const t of ['業務用', '1kg', '500ml', '', null, '1', '500g×10']) expect(parsePackSpec(t), String(t)).toBeNull()
  })
})
