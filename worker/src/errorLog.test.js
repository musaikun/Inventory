// エラーの記録（OBS-001）
import { describe, it, expect } from 'vitest'
import { scrub, normalizeErrors, fingerprint, recordErrors } from './errorLog.js'

describe('伏せる', () => {
  it('トークン・メール・長い数字・問い合わせ・店舗コード', () => {
    expect(scrub('Bearer abcdef0123456789abcdef0123456789abcd failed')).toBe('<token> failed')
    expect(scrub('mail a.b@example.com')).toBe('mail <email>')
    expect(scrub('pin 583920')).toBe('pin <num>')
    expect(scrub('GET /store/ABC123/tasks?sinceDays=30')).toBe('GET /store/:code/tasks')
  })
})

describe('形にする', () => {
  it('文面の無いものは落とし、10件まで。種類は決まったものだけ', () => {
    const list = [{ message: '' }, { message: 'x', kind: 'weird' }, ...Array.from({ length: 20 }, (_, i) => ({ message: `e${i}` }))]
    const out = normalizeErrors(list)
    expect(out.length).toBe(9)
    expect(out[0]).toMatchObject({ source: 'app', kind: 'error', message: 'x' })
  })
  it('同じ場所の同じエラーは数字が違っても同じ印', async () => {
    const a = { source: 'app', kind: 'error', message: 'item 12 missing', stack: 'Error\n at f (app.js:1:2)' }
    const b = { ...a, message: 'item 99 missing', stack: 'Error\n at f (app.js:1:9)' }
    expect(await fingerprint(a)).toBe(await fingerprint(b))
  })
})

describe('残す', () => {
  it('1日1行にまとめる（ON CONFLICT で回数を進める）。時刻はサーバー', async () => {
    const stmts = []
    const db = { prepare: sql => ({ bind: (...b) => { stmts.push({ sql, b }); return {} } }), batch: async s => s }
    await recordErrors(db, normalizeErrors([{ message: 'boom', version: '0.252.0' }]), { shopCode: 'S1', ua: 'UA' }, '2026-12-03T12:00:00.000Z')
    expect(stmts[0].sql).toContain('ON CONFLICT(day, fingerprint) DO UPDATE SET count = client_errors.count + 1')
    expect(stmts[0].b[0]).toBe('2026-12-03')
    expect(stmts[0].b.slice(4, 10)).toEqual(['boom', null, null, '0.252.0', 'UA', 'S1'])
  })
})
