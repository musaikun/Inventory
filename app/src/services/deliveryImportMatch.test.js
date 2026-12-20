// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
import { describe, it, expect } from 'vitest'
import { matchRow } from './deliveryImportMatch.js'

const ctx = {
  order: ['玉ねぎ', '鶏もも', 'コーヒー豆 ブラジル'],
  dictionary: { 'たまねぎ': '玉ねぎ', 'オニオン': '玉ねぎ' },
  masterDict: { '豆': ['コーヒー豆 ブラジル'] },
  categories: {},
}

describe('matchRow', () => {
  it('正式品目名と完全一致 → matched', () => {
    expect(matchRow('玉ねぎ', ctx)).toEqual({ status: 'matched', item: '玉ねぎ', candidates: ['玉ねぎ'] })
  })

  it('完全なエイリアス一致 → matched（正規化で表記ゆれ吸収）', () => {
    expect(matchRow('たまねぎ', ctx)).toMatchObject({ status: 'matched', item: '玉ねぎ' })
    expect(matchRow('オニオン', ctx)).toMatchObject({ status: 'matched', item: '玉ねぎ' })
  })

  it('マスター辞書キーワードと完全一致 → matched', () => {
    expect(matchRow('豆', ctx)).toMatchObject({ status: 'matched', item: 'コーヒー豆 ブラジル' })
  })

  it('部分一致のみ → candidate（先頭を既定サジェスト）', () => {
    const r = matchRow('コーヒー豆', ctx)
    expect(r.status).toBe('candidate')
    expect(r.candidates).toContain('コーヒー豆 ブラジル')
    expect(r.item).toBe('コーヒー豆 ブラジル')
  })

  it('候補なし → unmatched', () => {
    expect(matchRow('謎の食材ZZ', ctx)).toEqual({ status: 'unmatched', item: null, candidates: [] })
  })

  it('空名は unmatched', () => {
    expect(matchRow('', ctx)).toEqual({ status: 'unmatched', item: null, candidates: [] })
  })

  it('表記ゆれ（カタカナ・ひらがな・空白）をそろえて正式名と比べる', () => {
    expect(matchRow('こーひー豆ぶらじる', ctx)).toMatchObject({ status: 'matched', item: 'コーヒー豆 ブラジル' })
  })

  it('別名の指す品目が order に無ければ matched にしない', () => {
    const r = matchRow('オニオン', { order: ['鶏もも'], dictionary: { 'オニオン': '玉ねぎ' } })
    expect(r.status).not.toBe('matched')
  })

  it('マスター辞書の語も表記ゆれをそろえて比べる', () => {
    expect(matchRow('まめ', { order: ['コーヒー豆 ブラジル'], masterDict: { 'マメ': ['コーヒー豆 ブラジル'] } }))
      .toMatchObject({ status: 'matched', item: 'コーヒー豆 ブラジル' })
  })

  it('空白だけの名前は unmatched（全品目を候補にしない）', () => {
    expect(matchRow('   ', ctx)).toEqual({ status: 'unmatched', item: null, candidates: [] })
  })

  it('マスター辞書の指す品目が order に無ければ matched にしない', () => {
    const r = matchRow('豆', { order: ['玉ねぎ'], masterDict: { '豆': ['存在しない品目'] } })
    expect(r.status).toBe('unmatched')
  })
})

