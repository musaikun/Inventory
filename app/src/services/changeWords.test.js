// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
// 変更の記録を画面の言葉に（AUDIT-001）
import { describe, it, expect } from 'vitest'
import { changeLines, changeName, actionWord, targetWord } from './changeWords.js'

describe('変更の記録の言葉', () => {
  it('前 → 後。単価は円、無いは「なし」', () => {
    const r = { action: 'edit', target: 'config', id: 'i_1', changes: { name: ['トマト', 'トマト'], prices: [100, 120], reorderPoints: [null, 3] } }
    expect(changeLines(r)).toEqual(['単価 ¥100 → ¥120', '発注点 なし → 3'])
    expect(changeName(r)).toBe('トマト')
  })
  it('業務は _name で名前、内部の項目は出さない', () => {
    const r = { action: 'done', target: 'task', id: 't1', changes: { _name: 'ゴミ出し' } }
    expect(changeLines(r)).toEqual([])
    expect(changeName(r)).toBe('ゴミ出し')
    expect(actionWord('done')).toBe('済みにした')
  })
  it('スタッフの状態・役割は画面の言葉', () => {
    const r = { action: 'stop', target: 'staff', changes: { name: ['田中', '田中'], status: ['active', 'stopped'] } }
    expect(changeLines(r)).toEqual(['状態 使える → 停止中'])
  })
  it('AI の許可の変更は、許可の名前で前 → 後', () => {
    const r = { action: 'scopes', target: 'ai_key', id: 'aik_1', changes: { _name: 'Claude', scopes: [['read', 'tasks.add'], ['read']] } }
    expect(changeLines(r)).toEqual(['許可 読む、業務を足す → 読む'])
    expect(changeName(r)).toBe('Claude')
    expect(actionWord('scopes')).toBe('許可を変えた')
    expect(targetWord('ai_key')).toBe('AI とつなぐ')
  })
  it('まとめて変えたときは数', () => {
    const r = { action: 'bulk', target: 'config', id: '*', changes: { items: [null, 250], created: [null, 250], removed: [null, 0] } }
    expect(changeLines(r)).toEqual(['項目 250', '足した品目 250', '消した品目 0'])
  })
})

describe('記録帳の出来事（REC-001 段2）', () => {
  it('完了・入出庫・チェック表の✓を言葉に。指紋は一覧に出さない', () => {
    const done = { target: 'session', action: 'complete', changes: { type: [null, 'stock'], date: [null, '2026-12-01'], count: [null, 120], digest: [null, 'ab'] } }
    expect(changeName(done)).toBe('棚卸 2026-12-01')
    expect(changeLines(done)).toEqual(['種別 なし → 棚卸', '日付 なし → 2026-12-01', '品目数 なし → 120'])
    const mark = { target: 'checklist', action: 'mark', changes: { mark: ['done', 'skip'], reason: [null, '故障'], _name: '冷蔵庫', _item: '5℃以下' } }
    expect(changeName(mark)).toBe('冷蔵庫・5℃以下')
    expect(changeLines(mark)).toEqual(['チェック 済み → 飛ばした', '理由 なし → 故障'])
    expect(targetWord('movement')).toBe('入出庫')
    expect(actionWord('purge')).toBe('消した')
    expect(changeName({ target: 'order', action: 'purge', changes: { date: ['2026-12-02', null], lines: [8, null] } })).toBe('発注 2026-12-02')
  })
})

it('お休みの期間は日付で出す。途中で切れた記録は … にする', () => {
  const row = v => ({ target: 'checklist', action: 'edit', changes: { breaks: [null, v] } })
  expect(changeLines(row('[["2026-12-28","2027-01-03"],["2027-01-10","2027-01-10"]]'))).toEqual(['お休み なし → 12/28〜1/3、1/10'])
  expect(changeLines(row('[["2026-12-28","2027-'))).toEqual(['お休み なし → …'])
})

describe('英語の内部名を画面に出さない', () => {
  const edit = (target, changes) => changeLines({ target, action: 'edit', id: '*', changes })
  it('設定の項目は言葉で出す。並びや内部の印は名前だけ・同じ言葉は1行に', () => {
    expect(edit('config', {
      itemAdded: [null, null], axisGroupsA: [['冷蔵'], ['冷蔵', '冷凍']], axisNames: [['', ''], ['場所', '']], axisItemOrderA: ['["a","b…', ['a']],
      orderSchedules: [[{ id: 'x' }], []], hiddenAuto: [[], ['a']], hiddenAt: [null, null], images: [null, 'ABC123/img_1'],
    })).toEqual(['足した品目', '並べ方1の分類 冷蔵 → 冷蔵、冷凍', '並べ方の名前 なし → 場所', '並べ方1の順番', '発注スケジュール', '非表示', '写真 なし → あり'])
  })
  it('業務・繰り返しの値も言葉で出す', () => {
    expect(edit('task', { category: [null, 'event'], visibility: [null, 'admins'], progress: ['doing', 'waiting'], assign: ['anyone', 'person'] }))
      .toEqual(['種類 なし → 予定', '見える人 全員 → 管理者だけ', '進み 進行中 → 待ち', '担当 誰でも → 決まった人'])
    expect(edit('checklist', { repeat: ['daily', 'weekly'] })).toEqual(['繰り返し 毎日 → 毎週'])
  })
  it('知らない名前が来ても英語のまま出さない', () => {
    expect(targetWord('notice')).toBe('お知らせ')
    expect([targetWord('newThing'), actionWord('newAct'), ...edit('task', { newField: [1, 2], progress: [null, 'newVal'] })].join()).not.toMatch(/new/)
  })
})
