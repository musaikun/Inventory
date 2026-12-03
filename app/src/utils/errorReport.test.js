// エラーの報告（OBS-001）
import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('./api.js', () => ({ HTTP_BASE: 'https://w.example', setApiErrorReporter: () => {} }))
import { reportError, flushErrors, scrubText, _resetErrorReport } from './errorReport.js'

let sent
beforeEach(() => {
  _resetErrorReport()
  sent = []
  globalThis.fetch = vi.fn(async (url, opt) => { sent.push({ url, body: JSON.parse(opt.body), opt }); return { ok: true } })
})

describe('エラーの報告', () => {
  it('自前の Worker の /errors へ、まとめて送る。同じエラーは1回', () => {
    const e = new Error('boom')
    reportError('error', e); reportError('error', e); reportError('vue', new TypeError('x is undefined'), 'render')
    flushErrors()
    expect(sent.length).toBe(1)
    expect(sent[0].url).toBe('https://w.example/errors')
    expect(sent[0].opt.keepalive).toBe(true)
    expect(sent[0].body.errors.map(x => [x.kind, x.message])).toEqual([['error', 'boom'], ['vue', 'TypeError: x is undefined [render]']])
  })
  it('送る前に伏せる・無害な知らせは送らない・1回の起動で20件まで', () => {
    expect(scrubText('token abcdefabcdefabcdefabcdefabcdefabcd pin 583920 a@b.jp ?q=1')).toBe('token <token> pin <num> <email> ')
    reportError('error', { message: 'ResizeObserver loop completed with undelivered notifications.' })
    for (let i = 0; i < 30; i++) reportError('error', new Error(`e${i}`))
    flushErrors(); flushErrors(); flushErrors()
    expect(sent.flatMap(s => s.body.errors).length).toBe(20)
  })
})
