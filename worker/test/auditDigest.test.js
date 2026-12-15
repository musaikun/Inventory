// 操作ログの指紋（shared/auditDigest.js・REC-004）の決まった形。端末とサーバーで同じ指紋にならないと、記録の封の照合が割れる。
// 空・欠けた値の扱いと並べ方を固定する（書き換え・消去・並べ替えで指紋が変わること）
import { describe, it, expect } from 'vitest'
import { auditLine, auditDigest } from '../../shared/auditDigest.js'

const row = { id: 'a1', item: 'トマト', action: 'update', delta: 2, totalQty: 5, unit: '個', enteredBy: '山田', enteredById: 'g1', at: 1000 }

describe('操作ログの1行', () => {
  it('決まった順の配列にする。数は数、空は null、欠けた文字は空文字、時刻が読めなければ 0', () => {
    expect(auditLine(row)).toBe('["a1","トマト","update",2,5,"個","山田","g1",1000]')
    expect(auditLine({ id: 7, delta: '', totalQty: '3', at: 'x' })).toBe('["7","","",null,3,"","","",0]')
    expect(auditLine({ id: 'b', delta: null, totalQty: undefined, at: '12' })).toBe('["b","","",null,null,"","","",12]')
  })
})

describe('指紋', () => {
  it('並び順によらず id の順で同じ指紋。小文字の16進64文字', async () => {
    const b = { ...row, id: 'b2', delta: -1, totalQty: 4 }
    const d1 = await auditDigest([row, b])
    expect(d1).toMatch(/^[0-9a-f]{64}$/)
    expect(await auditDigest([b, row])).toBe(d1)
  })

  it('数を書き換える・1行消すと指紋が変わる', async () => {
    const b = { ...row, id: 'b2' }
    const d = await auditDigest([row, b])
    expect(await auditDigest([{ ...row, totalQty: 6 }, b])).not.toBe(d)
    expect(await auditDigest([row])).not.toBe(d)
  })
})
