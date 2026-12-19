import { describe, it, expect } from 'vitest'
import { readAuthGrant, readPinUpgrade, readMe, readPendingStatus } from './authShape.js'

describe('readAuthGrant', () => {
  it('トークン・店舗コード・店名・スタッフを読む', () => {
    const staff = { id: 's1', name: '花子', role: 'arbeit', grants: [] }
    expect(readAuthGrant({ token: 't', shopCode: 'ABCDEF', storeName: '本店', staff, extra: 1 }))
      .toEqual({ token: 't', shopCode: 'ABCDEF', storeName: '本店', staff })
  })
  it('オーナー（スタッフ無し）と店名の無い応答', () => {
    expect(readAuthGrant({ token: 't', shopCode: 'ABCDEF' })).toEqual({ token: 't', shopCode: 'ABCDEF', storeName: null, staff: null })
    expect(readAuthGrant({ token: 't', shopCode: 'ABCDEF', storeName: 3, staff: 'x' })).toEqual({ token: 't', shopCode: 'ABCDEF', storeName: null, staff: null })
  })
  it('トークンか店舗コードが文字でなければ null', () => {
    for (const d of [null, undefined, 'x', {}, { token: 't' }, { shopCode: 'A' }, { token: '', shopCode: 'A' }, { token: 1, shopCode: 'A' }, { token: 't', shopCode: null }]) {
      expect(readAuthGrant(d)).toBeNull()
    }
  })
})

describe('readPinUpgrade', () => {
  it('載っていれば値（null も）を返す', () => {
    expect(readPinUpgrade({ pinUpgrade: null })).toEqual({ present: true, value: null })
    expect(readPinUpgrade({ pinUpgrade: { due: '2027-01-01', overdue: false } })).toEqual({ present: true, value: { due: '2027-01-01', overdue: false } })
  })
  it('古いサーバー（載せない）・壊れた応答は present: false', () => {
    expect(readPinUpgrade({})).toEqual({ present: false })
    expect(readPinUpgrade({ pinUpgrade: undefined })).toEqual({ present: false })
    expect(readPinUpgrade(null)).toEqual({ present: false })
  })
})

describe('readMe', () => {
  it('スタッフ・オーナーの名前・店名を読む', () => {
    const staff = { id: 's1', role: 'admin' }
    expect(readMe({ staff, storeName: '本店' })).toEqual({ staff, ownerName: undefined, storeName: '本店' })
    expect(readMe({ owner: { name: '太郎' }, storeName: '' })).toEqual({ staff: undefined, ownerName: '太郎', storeName: '' })
  })
  it('オーナーの名前が無ければ空・無い値は undefined（手元を触らない）', () => {
    expect(readMe({ owner: {} })).toEqual({ staff: undefined, ownerName: '', storeName: undefined })
    expect(readMe({ owner: null, staff: null, storeName: 1 })).toEqual({ staff: undefined, ownerName: undefined, storeName: undefined })
    expect(readMe(null)).toEqual({ staff: undefined, ownerName: undefined, storeName: undefined })
  })
})

describe('readPendingStatus', () => {
  it('status をそのまま返す・無ければ undefined', () => {
    expect(readPendingStatus({ status: 'pending' })).toBe('pending')
    expect(readPendingStatus({})).toBeUndefined()
    expect(readPendingStatus('x')).toBeUndefined()
  })
})
