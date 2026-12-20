/**
 * IMPORT-001 — 過去棚卸取込の計画・確定・取消（client側）。
 *
 * 守りたいのは3つ。
 *   ・取り込む前に何が起きるか出る（同じ日に既存があるときの選択を含む）
 *   ・サーバーが sessionId を返した日だけを「取り込めた」とする
 *   ・取消はサーバー結果を確認してから端末を消し、取込ぶんだけを消す
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  buildPastImportPlan, withResolution,
  commitPastImport, cancelPastImport,
  mergeCommitResults, retryableDates, canCancelBatch,
  ON_CONFLICT_ADD, ON_CONFLICT_REPLACE, OUTCOME_FAILED, OUTCOME_UNKNOWN,
} from './pastImportPlan.js'
import { useHistory } from '../composables/useHistory.js'

const snaps = [
  { date: '2026-05-01', items: [{ item: '米', qty: 20, unitPrice: 100 }, { item: '豚', qty: 2, unitPrice: 500 }] },
  { date: '2026-05-08', items: [{ item: '米', qty: 12 }] },
]

describe('buildPastImportPlan', () => {
  it('日数・品目数・金額を計画へ出す', () => {
    const plan = buildPastImportPlan(snaps)
    expect(plan.totals).toMatchObject({ days: 2, items: 3, conflicts: 0 })
    expect(plan.days[0].totalValue).toBe(20 * 100 + 2 * 500)
    expect(plan.days[1].totalValue).toBeNull()      // 単価が無い日は金額なし
    expect(plan.importBatchId).toMatch(/^imp_/)
  })

  it('同じ日の既存セッションを衝突として出す', () => {
    const plan = buildPastImportPlan(snaps, {
      existing: [{ date: '2026-05-01', sessionId: 'sess-1', items: [{}, {}], source: 'stocktake' }],
    })
    expect(plan.totals.conflicts).toBe(1)
    expect(plan.days[0].collisions).toEqual([
      { sessionId: 'sess-1', source: 'stocktake', itemCount: 2, importBatchId: null },
    ])
  })

  it('既定は非破壊（別セッションとして追加）', () => {
    const plan = buildPastImportPlan(snaps, { existing: [{ date: '2026-05-01', sessionId: 's', items: [] }] })
    expect(plan.days[0].resolution).toBe(ON_CONFLICT_ADD)
  })

  it('withResolution は計画を書き換えず、選択済みの複製を返す', () => {
    const plan = buildPastImportPlan(snaps, { existing: [{ date: '2026-05-01', sessionId: 's', items: [] }] })
    const next = withResolution(plan, '2026-05-01', ON_CONFLICT_REPLACE)
    expect(plan.days[0].resolution).toBe(ON_CONFLICT_ADD)     // 元は不変
    expect(next.days[0].resolution).toBe(ON_CONFLICT_REPLACE)
    expect(next.days[1].resolution).toBe(ON_CONFLICT_ADD)
  })

  it('空の入力は計画にしない', () => {
    expect(() => buildPastImportPlan([])).toThrow()
    expect(() => buildPastImportPlan(null)).toThrow()
  })
})

describe('commitPastImport', () => {
  it('サーバーが sessionId を返した日だけを端末へ反映する', async () => {
    const plan = buildPastImportPlan(snaps)
    const saveToServer = vi.fn(async (_b, p) =>
      p.date === '2026-05-08'
        ? { _status: 503, error: '保存できませんでした' }
        : { ok: true, sessionId: `sess-${p.date}`, itemCount: p.items.length })
    const applyLocal = vi.fn()

    const r = await commitPastImport(plan, { saveToServer, applyLocal })

    expect(r.ok).toBe(false)
    expect(r.saved.map(s => s.date)).toEqual(['2026-05-01'])
    expect(r.failed.map(f => f.date)).toEqual(['2026-05-08'])
    expect(applyLocal).toHaveBeenCalledTimes(1)
    expect(applyLocal).toHaveBeenCalledWith(expect.objectContaining({
      date: '2026-05-01', sessionId: 'sess-2026-05-01', importBatchId: plan.importBatchId,
    }))
  })

  it('サーバーが ok でも sessionId を返さなければ「取り込めた」としない', async () => {
    const plan = buildPastImportPlan([snaps[0]])
    const applyLocal = vi.fn()
    const r = await commitPastImport(plan, {
      saveToServer: async () => ({ ok: true }), applyLocal,
    })
    expect(r.saved).toEqual([])
    expect(r.failed).toHaveLength(1)
    expect(applyLocal).not.toHaveBeenCalled()
  })

  it('通信例外でも端末へ反映せず、retryable を伝える', async () => {
    const plan = buildPastImportPlan([snaps[0]])
    const applyLocal = vi.fn()
    const err = Object.assign(new Error('offline'), { body: { retryable: true } })
    const r = await commitPastImport(plan, { saveToServer: async () => { throw err }, applyLocal })

    expect(r.saved).toEqual([])
    expect(r.failed[0]).toMatchObject({ date: '2026-05-01', retryable: true })
    expect(applyLocal).not.toHaveBeenCalled()
  })

  it('全ての日が同じ importBatchId で送られる', async () => {
    const plan = buildPastImportPlan(snaps)
    const seen = []
    await commitPastImport(plan, {
      saveToServer: async (b, p) => { seen.push(b); return { ok: true, sessionId: `s-${p.date}` } },
      applyLocal: () => {},
    })
    expect(new Set(seen)).toEqual(new Set([plan.importBatchId]))
  })

  it('追加を選んだ日は上書き対象を送らない', async () => {
    const plan = buildPastImportPlan([snaps[0]], {
      existing: [{ date: '2026-05-01', sessionId: 'sess-1', items: [] }],
    })
    const payloads = []
    await commitPastImport(plan, {
      saveToServer: async (_b, p) => { payloads.push(p); return { ok: true, sessionId: 'new' } },
      applyLocal: () => {},
    })
    expect(payloads[0].replaceSessionIds).toEqual([])
  })

  it('上書きを選んだ日だけ、既存 sessionId を明示して送る', async () => {
    let plan = buildPastImportPlan([snaps[0]], {
      existing: [{ date: '2026-05-01', sessionId: 'sess-1', items: [] }],
    })
    plan = withResolution(plan, '2026-05-01', ON_CONFLICT_REPLACE)

    const payloads = []
    await commitPastImport(plan, {
      saveToServer: async (_b, p) => { payloads.push(p); return { ok: true, sessionId: 'new' } },
      applyLocal: () => {},
    })
    expect(payloads[0].replaceSessionIds).toEqual(['sess-1'])
  })

  it('sessionId を持たない legacy 行は上書き対象に含めない（サーバーで消せないため）', async () => {
    let plan = buildPastImportPlan([snaps[0]], {
      existing: [{ date: '2026-05-01', sessionId: null, items: [] }],
    })
    plan = withResolution(plan, '2026-05-01', ON_CONFLICT_REPLACE)

    const payloads = []
    await commitPastImport(plan, {
      saveToServer: async (_b, p) => { payloads.push(p); return { ok: true, sessionId: 'new' } },
      applyLocal: () => {},
    })
    expect(payloads[0].replaceSessionIds).toEqual([])
  })
})

describe('cancelPastImport', () => {
  it('サーバーの成功を確認してから端末を消す', async () => {
    const deleteLocal = vi.fn(() => 2)
    const r = await cancelPastImport('imp_x', {
      cancelOnServer: async () => ({ ok: true, removed: 2 }),
      deleteLocal,
    })
    expect(r).toMatchObject({ ok: true, removedOnServer: 2, removedLocally: 2 })
    expect(deleteLocal).toHaveBeenCalledWith('imp_x')
  })

  it('サーバーが失敗したら端末を消さない', async () => {
    const deleteLocal = vi.fn()
    await expect(cancelPastImport('imp_x', {
      cancelOnServer: async () => ({ _status: 503, error: '取り消せませんでした' }),
      deleteLocal,
    })).rejects.toThrow('取り消せませんでした')
    expect(deleteLocal).not.toHaveBeenCalled()
  })
})

describe('端末側の履歴との通し（sessionId モデルへの接続）', () => {
  beforeEach(() => { localStorage.clear() })

  function freshHistory() {
    const h = useHistory()
    for (const s of h.getSnapshots()) h.deleteSnapshot(h.snapshotKey(s))
    return h
  }

  it('取込は sessionId キーで保存され、同じ日の通常棚卸を潰さない', async () => {
    const h = freshHistory()
    // 同じ日に通常の棚卸がある状態を作る
    h.importPastSnapshot({ date: '2026-05-01', items: [{ item: '既存', qty: 1 }], sessionId: 'normal-1' })

    const plan = buildPastImportPlan([snaps[0]], { existing: h.getSnapshots() })
    await commitPastImport(plan, {
      saveToServer: async () => ({ ok: true, sessionId: 'imported-1' }),
      applyLocal: h.importPastSnapshot,
    })

    const all = h.getSnapshots().filter(s => s.date === '2026-05-01')
    expect(all).toHaveLength(2)
    expect(h.getSnapshotBySessionId('normal-1')).not.toBeNull()
    expect(h.getSnapshotBySessionId('imported-1')).not.toBeNull()
  })

  it('カレンダー（一覧）と詳細が同じ sessionId を指す', async () => {
    const h = freshHistory()
    const plan = buildPastImportPlan([snaps[0]])
    await commitPastImport(plan, {
      saveToServer: async () => ({ ok: true, sessionId: 'imported-9' }),
      applyLocal: h.importPastSnapshot,
    })

    const listed = h.getSnapshots()[0]
    expect(h.snapshotKey(listed)).toBe('imported-9')
    expect(h.getSnapshotBySessionId('imported-9').items[0].item).toBe('米')
  })

  it('バッチ取消は取込ぶんだけを消し、通常の棚卸と別バッチを残す', async () => {
    const h = freshHistory()
    h.importPastSnapshot({ date: '2026-04-01', items: [{ item: '通常', qty: 1 }], sessionId: 'normal-1' })
    h.importPastSnapshot({ date: '2026-04-02', items: [{ item: '別', qty: 1 }], sessionId: 'other-1', importBatchId: 'imp_other' })

    const plan = buildPastImportPlan(snaps)
    await commitPastImport(plan, {
      saveToServer: async (_b, p) => ({ ok: true, sessionId: `imp-${p.date}` }),
      applyLocal: h.importPastSnapshot,
    })
    expect(h.getSnapshots()).toHaveLength(4)

    const r = await cancelPastImport(plan.importBatchId, {
      cancelOnServer: async () => ({ ok: true, removed: 2 }),
      deleteLocal: h.deleteImportBatchLocal,
    })

    expect(r.removedLocally).toBe(2)
    const left = h.getSnapshots().map(s => s.sessionId).sort()
    expect(left).toEqual(['normal-1', 'other-1'])
  })

  it('取消後に同じ内容を再取込しても重複しない（sessionId が正本）', async () => {
    const h = freshHistory()
    const plan = buildPastImportPlan(snaps)
    const server = async (_b, p) => ({ ok: true, sessionId: `imp-${p.date}` })

    await commitPastImport(plan, { saveToServer: server, applyLocal: h.importPastSnapshot })
    await cancelPastImport(plan.importBatchId, {
      cancelOnServer: async () => ({ ok: true, removed: 2 }),
      deleteLocal: h.deleteImportBatchLocal,
    })
    await commitPastImport(plan, { saveToServer: server, applyLocal: h.importPastSnapshot })

    expect(h.getSnapshots()).toHaveLength(2)
  })

  it('取込バッチの一覧を取消前に確認できる', async () => {
    const h = freshHistory()
    const plan = buildPastImportPlan(snaps)
    await commitPastImport(plan, {
      saveToServer: async (_b, p) => ({ ok: true, sessionId: `imp-${p.date}` }),
      applyLocal: h.importPastSnapshot,
    })
    expect(h.getImportBatch(plan.importBatchId).map(s => s.date).sort())
      .toEqual(['2026-05-01', '2026-05-08'])
  })
})

describe('応答喪失からの再試行・取消（response loss）', () => {
  const plan3 = () => buildPastImportPlan([
    { date: '2026-05-01', items: [{ item: '米', qty: 1 }] },
    { date: '2026-05-08', items: [{ item: '米', qty: 2 }] },
    { date: '2026-05-15', items: [{ item: '米', qty: 3 }] },
  ])

  it('例外（通信断）は「失敗」ではなく「結果不明」にする', async () => {
    const save = vi.fn()
      .mockResolvedValueOnce({ ok: true, sessionId: 's1' })
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValueOnce({ ok: true, sessionId: 's3' })
    const r = await commitPastImport(plan3(), { saveToServer: save, applyLocal: () => {} })

    expect(r.saved.map(s => s.date)).toEqual(['2026-05-01', '2026-05-15'])
    expect(r.failed).toHaveLength(1)
    expect(r.failed[0]).toMatchObject({ date: '2026-05-08', outcome: OUTCOME_UNKNOWN, retryable: true })
  })

  it('サーバーが理由つきで拒否した日は「保存されず」にする', async () => {
    const save = vi.fn().mockResolvedValue({ ok: false, error: '品目数が多すぎます' })
    const r = await commitPastImport(plan3(), { saveToServer: save, applyLocal: () => {} })
    expect(r.failed.every(f => f.outcome === OUTCOME_FAILED)).toBe(true)
  })

  it('onlyDates で失敗・結果不明の日だけを送り直す（成功済みの日は送らない）', async () => {
    const plan = plan3()
    const save = vi.fn()
      .mockResolvedValueOnce({ ok: true, sessionId: 's1' })
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(new Error('timeout'))
    const first = await commitPastImport(plan, { saveToServer: save, applyLocal: () => {} })
    expect(retryableDates(first)).toEqual(['2026-05-08', '2026-05-15'])

    save.mockReset()
    save.mockResolvedValue({ ok: true, sessionId: 'retry' })
    const second = await commitPastImport(plan, {
      saveToServer: save, applyLocal: () => {}, onlyDates: retryableDates(first),
    })
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls.map(c => c[1].date)).toEqual(['2026-05-08', '2026-05-15'])
  })

  it('再試行で新しい batchId を作らない', async () => {
    const plan = plan3()
    const save = vi.fn().mockRejectedValue(new Error('timeout'))
    const first = await commitPastImport(plan, { saveToServer: save, applyLocal: () => {} })

    save.mockReset(); save.mockResolvedValue({ ok: true, sessionId: 's' })
    const second = await commitPastImport(plan, {
      saveToServer: save, applyLocal: () => {}, onlyDates: retryableDates(first),
    })
    expect(second.importBatchId).toBe(plan.importBatchId)
    expect(new Set(save.mock.calls.map(c => c[0]))).toEqual(new Set([plan.importBatchId]))
  })

  it('mergeCommitResults は成功済みの日を二重に数えない', async () => {
    const first  = { importBatchId: 'imp_1', saved: [{ date: '2026-05-01', sessionId: 's1' }],
                     failed: [{ date: '2026-05-08', outcome: OUTCOME_UNKNOWN }, { date: '2026-05-15', outcome: OUTCOME_UNKNOWN }], ok: false }
    const second = { importBatchId: 'imp_1', saved: [{ date: '2026-05-08', sessionId: 's2' }],
                     failed: [{ date: '2026-05-15', outcome: OUTCOME_UNKNOWN }], ok: false }
    const merged = mergeCommitResults(first, second)

    expect(merged.saved.map(s => s.date)).toEqual(['2026-05-01', '2026-05-08'])
    expect(merged.failed.map(f => f.date)).toEqual(['2026-05-15'])
    expect(merged.importBatchId).toBe('imp_1')
    expect(merged.ok).toBe(false)
  })

  it('全日が成功したら ok になり、失敗リストは空になる', () => {
    const first  = { importBatchId: 'imp_1', saved: [], failed: [{ date: '2026-05-01', outcome: OUTCOME_UNKNOWN }], ok: false }
    const second = { importBatchId: 'imp_1', saved: [{ date: '2026-05-01', sessionId: 's1' }], failed: [], ok: true }
    const merged = mergeCommitResults(first, second)
    expect(merged.ok).toBe(true)
    expect(merged.failed).toEqual([])
  })

  it('同じ日を再送しても、成功済みの日は重複して数えない', async () => {
    const plan = plan3()
    const save = vi.fn().mockResolvedValue({ ok: true, sessionId: 'same-session' })
    const applied = []
    const first  = await commitPastImport(plan, { saveToServer: save, applyLocal: (a) => applied.push(a.date) })
    // サーバーは冪等（同じ batchId + date は同じ session を返す）ので再送しても増えない
    const second = await commitPastImport(plan, { saveToServer: save, applyLocal: (a) => applied.push(a.date) })
    const merged = mergeCommitResults(first, second)
    expect(merged.saved).toHaveLength(3)
    expect(new Set(merged.saved.map(s => s.date)).size).toBe(3)
  })

  it('savedCount=0 でも結果不明があれば取消できる', () => {
    expect(canCancelBatch({
      importBatchId: 'imp_1', saved: [], failed: [{ date: '2026-05-01', outcome: OUTCOME_UNKNOWN }],
    })).toBe(true)
  })

  it('サーバーが明示的に拒否しただけなら取消は出さない', () => {
    expect(canCancelBatch({
      importBatchId: 'imp_1', saved: [], failed: [{ date: '2026-05-01', outcome: OUTCOME_FAILED }],
    })).toBe(false)
  })

  it('1日でも保存できていれば取消できる', () => {
    expect(canCancelBatch({ importBatchId: 'imp_1', saved: [{ date: '2026-05-01' }], failed: [] })).toBe(true)
  })

  it('batchId が無ければ取消できない', () => {
    expect(canCancelBatch({ saved: [], failed: [] })).toBe(false)
    expect(canCancelBatch(null)).toBe(false)
  })
})

describe('HTTP失敗と通信結果不明の分類（api.js が投げる Error を使う）', () => {
  const plan1 = () => buildPastImportPlan([{ date: '2026-05-01', items: [{ item: '米', qty: 1 }] }])

  /** api.js の apiFetch が非2xxで投げるのと同じ形の Error */
  const httpError = (status, body = {}) =>
    Object.assign(new Error(body.error || `HTTP ${status}`), { status, code: body.code, body })

  const commitWith = (err) => commitPastImport(plan1(), {
    saveToServer: async () => { throw err },
    applyLocal: () => {},
  })

  it('数値の status を持つ例外は FAILED（結果不明にしない）', async () => {
    for (const status of [400, 409, 413, 408, 429, 500, 503]) {
      const r = await commitWith(httpError(status, { error: 'ng' }))
      expect(r.failed[0].outcome, String(status)).toBe(OUTCOME_FAILED)
    }
  })

  it('400 / 409 / 413 は retryable にしない（永続的な拒否を再試行しない）', async () => {
    for (const status of [400, 409, 413]) {
      const r = await commitWith(httpError(status, { error: 'ng' }))
      expect(r.failed[0], String(status)).toMatchObject({ outcome: OUTCOME_FAILED, retryable: false })
      expect(retryableDates(r), String(status)).toEqual([])
    }
  })

  it('408 / 429 / 5xx は FAILED だが retryable', async () => {
    for (const status of [408, 429, 500, 502, 503]) {
      const r = await commitWith(httpError(status, { error: 'busy' }))
      expect(r.failed[0], String(status)).toMatchObject({ outcome: OUTCOME_FAILED, retryable: true })
      expect(retryableDates(r), String(status)).toEqual(['2026-05-01'])
    }
  })

  it('status を持たない通信例外（TypeError / 切断）は UNKNOWN', async () => {
    for (const err of [new TypeError('Failed to fetch'), new Error('NetworkError'), Object.assign(new Error('x'), { status: 'oops' })]) {
      const r = await commitWith(err)
      expect(r.failed[0], String(err)).toMatchObject({ outcome: OUTCOME_UNKNOWN, retryable: true })
    }
  })

  it('サーバーの理由（body.error）を失敗メッセージに残す', async () => {
    const r = await commitWith(httpError(413, { error: '1リクエストの上限を超えています' }))
    expect(r.failed[0].error).toContain('上限を超えています')
  })

  it('2xx でも sessionId が欠ければ UNKNOWN（必須応答情報の欠落）', async () => {
    const r = await commitPastImport(plan1(), {
      saveToServer: async () => ({ ok: true }), applyLocal: () => {},
    })
    expect(r.failed[0].outcome).toBe(OUTCOME_UNKNOWN)
  })

  it('HTTP失敗だけなら取消の導線を出さない（結果不明ではない）', async () => {
    const r = await commitWith(httpError(400, { error: 'ng' }))
    expect(canCancelBatch(r)).toBe(false)
  })

  it('retryableDates は retryable:false を含めない', () => {
    const result = {
      importBatchId: 'imp_1', saved: [],
      failed: [
        { date: '2026-05-01', outcome: OUTCOME_FAILED,  retryable: false },
        { date: '2026-05-08', outcome: OUTCOME_FAILED,  retryable: true },
        { date: '2026-05-15', outcome: OUTCOME_UNKNOWN, retryable: true },
      ],
      ok: false,
    }
    expect(retryableDates(result)).toEqual(['2026-05-08', '2026-05-15'])
  })
})

describe('409 legacy_import_unverified 等の「先に取消」系（DATA-002 引継ぎ6）', () => {
  const plan1 = () => buildPastImportPlan([{ date: '2026-05-01', items: [{ item: '米', qty: 1 }] }])
  const httpError = (status, body = {}) =>
    Object.assign(new Error(body.error || `HTTP ${status}`), { status, code: body.code, body })
  const commitWith = (err) => commitPastImport(plan1(), {
    saveToServer: async () => { throw err }, applyLocal: () => {},
  })

  // サーバーが「このバッチの記録が既にあり、内容を保証できない」と答える3コード。
  // いずれも再送では解消せず、復旧は DELETE /imports/:batchId → 再取込だけ。
  const CODES = ['legacy_import_unverified', 'import_record_missing', 'import_intent_conflict']

  it('再試行では解消しないので retryable にしない', async () => {
    for (const code of CODES) {
      const r = await commitWith(httpError(409, { code, error: '取込を取り消してからやり直してください', retryable: false }))
      expect(r.failed[0], code).toMatchObject({ outcome: OUTCOME_FAILED, retryable: false })
      expect(retryableDates(r), code).toEqual([])
    }
  })

  it('サーバーにデータが残っているので取消の導線を消さない', async () => {
    for (const code of CODES) {
      const r = await commitWith(httpError(409, { code, error: 'ng' }))
      expect(r.failed[0].mustCancel, code).toBe(true)
      expect(canCancelBatch(r), code).toBe(true)
    }
  })

  it('同じ409でも replace_not_allowed は取消を促さない（対象が違うだけ）', async () => {
    const r = await commitWith(httpError(409, { code: 'replace_not_allowed', error: 'ng' }))
    expect(r.failed[0].mustCancel).toBe(false)
    expect(canCancelBatch(r)).toBe(false)
  })

  it('サーバーの retryable:false は尊重する（5xxでも再試行しない）', async () => {
    const r = await commitWith(httpError(503, { code: 'x', error: 'ng', retryable: false }))
    expect(r.failed[0].retryable).toBe(false)
  })

  it('サーバーの retryable:true でも恒久的statusを再試行可へ格上げしない', async () => {
    for (const status of [400, 409, 413]) {
      const r = await commitWith(httpError(status, { error: 'ng', retryable: true }))
      expect(r.failed[0].retryable, String(status)).toBe(false)
    }
  })
})

describe('計画と確定の細部（型を付ける前の振る舞いの固定）', () => {
  it('日付の無い既存は衝突にしない・名前の無い行は品目に数えない', () => {
    const plan = buildPastImportPlan(
      [{ date: '2026-05-01', items: [{ item: '米', qty: 1 }, { item: '  ', qty: 2 }, { name: '塩', qty: 3 }, null] }],
      { existing: [{ sessionId: 'x', items: [{}] }, { date: '', sessionId: 'y' }] },
    )
    expect(plan.days[0].items.map(it => it.item ?? it.name)).toEqual(['米', '塩'])
    expect(plan.days[0].collisions).toEqual([])
    expect(plan.totals).toMatchObject({ items: 2, conflicts: 0 })
  })

  it('金額は price も読み、空・数でない単価は数えず、1行ずつ丸める', () => {
    const plan = buildPastImportPlan([
      { date: '2026-05-01', items: [{ item: 'a', qty: 3, price: 0.5 }, { item: 'b', qty: 3, price: 0.5 }] },
      { date: '2026-05-02', items: [{ item: 'a', qty: 1, unitPrice: '' }, { item: 'b', qty: 1, unitPrice: 'x' }] },
      { date: '2026-05-03', items: [{ item: 'a', qty: 2, unitPrice: 10, price: 99 }] },
    ])
    expect(plan.days.map(d => d.totalValue)).toEqual([4, null, 20])
  })

  it('既存の取込は source と importBatchId を保ち、sessionId の無い行は null', () => {
    const plan = buildPastImportPlan([{ date: '2026-05-01', items: [] }], {
      existing: [
        { date: '2026-05-01', source: 'import', importBatchId: 'imp_old', sessionId: 'a' },
        { date: '2026-05-01', source: 'other' },
      ],
    })
    expect(plan.days[0].collisions).toEqual([
      { sessionId: 'a', source: 'import', itemCount: 0, importBatchId: 'imp_old' },
      { sessionId: null, source: 'stocktake', itemCount: 0, importBatchId: null },
    ])
  })

  it('渡した importBatchId をそのまま使う', () => {
    expect(buildPastImportPlan([{ date: '2026-05-01', items: [] }], { importBatchId: 'imp_x' }).importBatchId).toBe('imp_x')
  })

  const plan1 = () => buildPastImportPlan([{ date: '2026-05-01', items: [{ item: '米', qty: 1 }] }])
  const commitWith = (impl) => commitPastImport(plan1(), { saveToServer: impl, applyLocal: () => {} })

  it('通信例外の文面は err.message、無ければ既定の文面', async () => {
    expect((await commitWith(async () => { throw new Error('切断') })).failed[0].error).toBe('切断')
    expect((await commitWith(async () => { throw {} })).failed[0].error).toBe('保存の結果を確認できませんでした')
    expect((await commitWith(async () => { throw {} })).failed[0].mustCancel).toBe(false)
  })

  it('HTTP失敗の文面は body.error → message → status の順', async () => {
    const err = (status, extra) => Object.assign(new Error('msg'), { status }, extra)
    expect((await commitWith(async () => { throw err(500, { body: { error: '本文' } }) })).failed[0].error).toBe('本文')
    expect((await commitWith(async () => { throw err(500, { body: {} }) })).failed[0].error).toBe('msg')
    expect((await commitWith(async () => { throw { status: 500 } })).failed[0].error).toBe('保存できませんでした（HTTP 500）')
  })

  it('code が body にだけあっても「先に取消」と読む', async () => {
    const r = await commitWith(async () => { throw { status: 409, body: { code: 'import_record_missing' } } })
    expect(r.failed[0]).toMatchObject({ mustCancel: true, retryable: false })
    expect(canCancelBatch(r)).toBe(true)
  })

  it('body.retryable:false は 5xx でも再試行しない', async () => {
    const r = await commitWith(async () => { throw { status: 503, body: { retryable: false } } })
    expect(r.failed[0].retryable).toBe(false)
  })

  it('ok:false でも理由が無ければ結果不明・文面は既定', async () => {
    const r = await commitWith(async () => ({ ok: false }))
    expect(r.failed[0]).toMatchObject({ outcome: OUTCOME_UNKNOWN, retryable: true, error: 'サーバーが保存を確認できませんでした' })
  })

  it('保存した件数はサーバーの itemCount、無ければ計画の件数', async () => {
    expect((await commitWith(async () => ({ ok: true, sessionId: 's', itemCount: 7 }))).saved[0]).toEqual({ date: '2026-05-01', sessionId: 's', itemCount: 7 })
    expect((await commitWith(async () => ({ ok: true, sessionId: 's' }))).saved[0].itemCount).toBe(1)
  })

  it('applyLocal へ日付・品目・sessionId・batchId を渡す', async () => {
    const plan = plan1()
    const applyLocal = vi.fn()
    await commitPastImport(plan, { saveToServer: async () => ({ ok: true, sessionId: 's' }), applyLocal })
    expect(applyLocal).toHaveBeenCalledWith({ date: '2026-05-01', items: plan.days[0].items, sessionId: 's', importBatchId: plan.importBatchId })
  })

  it('対象の日が無ければ ok にしない・空の onlyDates は全日', async () => {
    const plan = plan1()
    const save = vi.fn().mockResolvedValue({ ok: true, sessionId: 's' })
    expect((await commitPastImport(plan, { saveToServer: save, onlyDates: ['2099-01-01'] })).ok).toBe(false)
    expect((await commitPastImport(plan, { saveToServer: save, onlyDates: [] })).saved).toHaveLength(1)
  })

  it('mergeCommitResults: 前回が無ければ次をそのまま、batchId は前回を優先、日付順に並べる', () => {
    const next = { importBatchId: 'imp_n', saved: [{ date: '2026-05-01' }], failed: [], ok: true }
    expect(mergeCommitResults(null, next)).toBe(next)
    const merged = mergeCommitResults(
      { importBatchId: 'imp_p', saved: [{ date: '2026-05-09' }], failed: [{ date: '2026-05-03' }, { date: '2026-05-02' }] },
      { importBatchId: 'imp_n', saved: [{ date: '2026-05-01' }], failed: [] },
    )
    expect(merged.importBatchId).toBe('imp_p')
    expect(merged.saved.map(s => s.date)).toEqual(['2026-05-01', '2026-05-09'])
    expect(merged.failed.map(f => f.date)).toEqual(['2026-05-02', '2026-05-03'])
    expect(mergeCommitResults({ importBatchId: undefined, saved: [], failed: [] }, next).importBatchId).toBe('imp_n')
    expect(mergeCommitResults({ importBatchId: 'p', saved: [], failed: [] }, { saved: [], failed: [] }).ok).toBe(false)
  })

  it('retryableDates は日付の無い行と「—」を送らない', () => {
    expect(retryableDates({ failed: [{ date: '—' }, { date: '' }, {}, { date: '2026-05-01' }] })).toEqual(['2026-05-01'])
    expect(retryableDates(null)).toEqual([])
  })

  it('取消の失敗はサーバーの文面、無ければ既定。件数は既定0', async () => {
    await expect(cancelPastImport('imp', { cancelOnServer: async () => ({ ok: false, error: '権限なし' }) })).rejects.toThrow('権限なし')
    await expect(cancelPastImport('imp', { cancelOnServer: async () => null })).rejects.toThrow('取込を取り消せませんでした')
    expect(await cancelPastImport('imp', { cancelOnServer: async () => ({ ok: true }) }))
      .toEqual({ ok: true, removedOnServer: 0, removedLocally: 0 })
    expect(await cancelPastImport('imp', { cancelOnServer: async () => ({ ok: true, removed: 3 }), deleteLocal: () => 2 }))
      .toEqual({ ok: true, removedOnServer: 3, removedLocally: 2 })
  })
})
