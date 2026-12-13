import { describe, it, expect } from 'vitest'
import { readStoreInfo, readExportPage, readLatestSeal, readConfigSaveResult } from './storeShape.js'

describe('readStoreInfo', () => {
  it('店舗コードと使っている部屋を読む', () => {
    expect(readStoreInfo({ shopCode: 'ABCDEF', activeRoom: 'R1', storeName: 'x' })).toEqual({ shopCode: 'ABCDEF', activeRoom: 'R1' })
    expect(readStoreInfo({ shopCode: 'ABCDEF' })).toEqual({ shopCode: 'ABCDEF', activeRoom: undefined })
  })
  it('object でない（途中のエラーページなど）は両方 undefined', () => {
    for (const b of [null, undefined, '<html>', 3]) expect(readStoreInfo(b)).toEqual({ shopCode: undefined, activeRoom: undefined })
  })
})

describe('readExportPage', () => {
  it('行と続きを読む。続きが無ければ空', () => {
    expect(readExportPage({ rows: [{ a: 1 }], next: 'n2' })).toEqual({ rows: [{ a: 1 }], next: 'n2' })
    expect(readExportPage({ rows: [] })).toEqual({ rows: [], next: '' })
    expect(readExportPage({ rows: [], next: null })).toEqual({ rows: [], next: '' })
  })
  it('行が配列でなければ null', () => {
    for (const b of [null, {}, { rows: 'x' }, { rows: { 0: 1 } }]) expect(readExportPage(b)).toBeNull()
  })
})

describe('readLatestSeal', () => {
  it('先頭の封・無ければ null', () => {
    expect(readLatestSeal({ seals: [{ hash: 'h1' }, { hash: 'h0' }] })).toEqual({ hash: 'h1' })
    expect(readLatestSeal({ seals: [] })).toBeNull()
    expect(readLatestSeal({})).toBeNull()
    expect(readLatestSeal(null)).toBeNull()
  })
})

describe('readConfigSaveResult', () => {
  it('重ねた設定（_version を除く）と版', () => {
    expect(readConfigSaveResult({ config: { items: [1], _version: 7 }, version: 7 })).toEqual({ config: { items: [1] }, version: 7 })
  })
  it('版だけの古い形・壊れた応答', () => {
    expect(readConfigSaveResult({ version: 3 })).toEqual({ config: null, version: 3 })
    expect(readConfigSaveResult({ ok: true })).toEqual({ config: null, version: undefined })
    expect(readConfigSaveResult(null)).toEqual({ config: null, version: undefined })
  })
})
