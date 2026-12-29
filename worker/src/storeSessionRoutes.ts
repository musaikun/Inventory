// 店の経路のうち、セッション（棚卸・発注）・変更の記録・記録の封・書き出し・過去取込・完了・再開・操作ログ（REF-001）。
// index.js の STORE_ROUTES から移した。並びは今のまま（STORE_SESSION_ROUTES はスタッフの経路の後、
// STORE_SESSION_OP_ROUTES はやることの経路の後に index.js が並べる）
import {
  handleConfigGet, handleSessionsGet, handleSessionCreate, handleSessionUpdate, handleSessionDelete,
  handleDiscardedList, handlePurgeUnfinished, handleSessionRestore, handleSessionComplete, handleSessionLinesGet,
  handleAuditAppend, handleAuditGet,
} from './storeHandler.js'
import { handlePastImportCreate, handlePastImportCancel } from './pastImport.js'
import { sealCompletedSession } from './auditSeal.js'
import { handleSessionReopen } from './sessionReopen.js'
import { authContext } from './staffHandler.js'
import { handleChangeLogGet } from './changeLog.js'
import { handleExportGet } from './exportHandler.js'
import { handleLedgerGet, handleLedgerRows } from './ledgerSeal.js'
import { stripLinesMoney } from './moneyGuard.js'
import { jsonResponse, resultResponse } from './httpResponse.js'
import { storeRoute } from './routeTable.js'
import type { Route, StoreCtx } from './routeTable.js'
import { _requireAuth, _requirePerm, _actor, _canSeeMoney } from './routeGuards.js'
import { getField, dotField, setField, spreadOf } from './unknownField.js'
import type { SessionRow } from './d1Rows.js'

async function _sessionType(db: D1Database, code: string, id: string): Promise<'order' | 'stock'> {
  const row = await db.prepare('SELECT type FROM sessions WHERE id = ? AND shop_code = ?').bind(id, code).first<Pick<SessionRow, 'type'>>()
  return row?.type === 'order' ? 'order' : 'stock'
}

/** 完了した後: 完了した人を残し、操作ログの指紋を記録帳へ */
async function _afterComplete(db: D1Database, ctx: ExecutionContext | undefined, code: string, sessionId: string, who: { name: string | null, id: string | null }): Promise<void> {
  // 完了した人（最初に完了させた人だけ。同じ完了の再送では書き換えない）
  if (who.name || who.id) {
    await db.prepare(`UPDATE sessions SET completed_by = ?, completed_by_id = ?
      WHERE id = ? AND shop_code = ? AND status = 'completed' AND completed_by IS NULL AND completed_by_id IS NULL`)
      .bind(who.name, who.id, sessionId, code).run()
  }
  // 操作ログの指紋を記録帳へ（REC-004）。完了の応答は待たせない。足し損ねは毎時の処理が拾う
  const sealJob = sealCompletedSession(db, code, sessionId)
    .catch(e => console.warn('[audit] seal on complete failed:', getField(e, 'message') ?? e))
  if (ctx?.waitUntil) ctx.waitUntil(sealJob)
}

export const STORE_SESSION_ROUTES: Route<StoreCtx>[] = [
  // GET/POST /store/:code/sessions （要認証）
  storeRoute('GET', '/sessions', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    return jsonResponse(await handleSessionsGet(env.DB, code), 200, origin, allowedOrigin)
  }),
  storeRoute('POST', '/sessions', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const body: unknown = await request.json().catch(() => ({}))
    const denyP = await _requirePerm(env.DB, request, code, getField(body, 'type') === 'order' ? 'order.start' : 'stock.start', { origin, allowedOrigin })
    if (denyP) return denyP
    // resultResponse を通す。jsonResponse(…, 200) だと handler の
    // `{ _status: 400, code:'invalid_type' }` が HTTP 200 で届き、client は
    // 作成できていないセッションを作成済みとして扱う（DATA-002 §4）。
    // `_status` は resultResponse が本文から取り除く。
    const created = await handleSessionCreate(env.DB, code, body)
    if (!created?._status) {
      const who = await _actor(env.DB, request, code, body)
      if (who.name || who.id) {
        await env.DB.prepare('UPDATE sessions SET started_by = ?, started_by_id = ? WHERE id = ? AND shop_code = ?')
          .bind(who.name, who.id, dotField(created, 'id'), code).run()
        setField(created, 'startedBy', who.name)
        setField(created, 'startedById', who.id || null)
      }
    }
    return resultResponse(created, origin, allowedOrigin)
  }),

  // GET /store/:code/changes?target=&id=&before=&limit= … 変更の記録（AUDIT-001・新しい順）。
  // 読むのは店の人（単価の前後は金額を見られる人だけ、スタッフの記録は管理者だけ）
  storeRoute('GET', '/changes', async ({ request, env, url, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const ctxC = await authContext(env.DB, request)
    const q = Object.fromEntries(url.searchParams)
    return resultResponse(await handleChangeLogGet(env.DB, code, q, {
      money: await _canSeeMoney(env.DB, request, code), admin: !ctxC || !!ctxC.isAdmin || ctxC.role === 'owner' }), origin, allowedOrigin)
  }),

  // GET /store/:code/ledger?from=n … 記録の封（REC-001）。端末が覚えた封から今の封までのつながりを確かめる。店の人なら誰でも
  storeRoute('GET', '/ledger', async ({ request, env, url, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    return resultResponse(await handleLedgerGet(env.DB, code, Object.fromEntries(url.searchParams)), origin, allowedOrigin)
  }),
  // GET /store/:code/ledger/:n/rows … その封に入った記録の行（端末で封と合うかを計算する）。管理者とオーナーだけ
  storeRoute('GET', /^\/ledger\/(\d{1,9})\/rows$/, async ({ request, env, origin, allowedOrigin, code }, ledgerRows) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const ctxL = await authContext(env.DB, request)
    if (ctxL && !(ctxL.isAdmin || ctxL.role === 'owner')) return jsonResponse({ code: 'forbidden', error: '管理者だけが読めます' }, 403, origin, allowedOrigin)
    return resultResponse(await handleLedgerRows(env.DB, code, Number(ledgerRows[1])), origin, allowedOrigin)
  }),

  // GET /store/:code/export?kind=tasks|checklists|changes&from=&to=&next= … 記録を書き出す（RET-001・復元）。
  // 端末の手元に無い記録をサーバーから期間で読む。書き出せるのは「レポート・過去の履歴」の権限がある人
  storeRoute('GET', '/export', async ({ request, env, url, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
      ?? await _requirePerm(env.DB, request, code, 'report', { origin, allowedOrigin })
    if (deny) return deny
    const ctxE = await authContext(env.DB, request)
    const q = Object.fromEntries(url.searchParams)
    return resultResponse(await handleExportGet(env.DB, code, q, {
      money: await _canSeeMoney(env.DB, request, code), admin: !ctxE || !!ctxE.isAdmin || ctxE.role === 'owner' }), origin, allowedOrigin)
  }),
]

export const STORE_SESSION_OP_ROUTES: Route<StoreCtx>[] = [
  // GET /store/:code/sessions/discarded … 24時間以内に破棄した（取り戻せる）セッション（要認証）
  storeRoute('GET', '/sessions/discarded', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    return resultResponse(await handleDiscardedList(env.DB, code), origin, allowedOrigin)
  }),
  // POST /store/:code/sessions/purge-unfinished … 品目マスタの一括削除に合わせて、
  // 完了していない棚卸・発注（中断中・取り戻せる破棄）を完全に消す（要認証）
  storeRoute('POST', '/sessions/purge-unfinished', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    // 全品目の削除と一緒に呼ばれる。全品目の削除は管理者だけ（User決定 2026-10-15）
    const denyP = await _requirePerm(env.DB, request, code, 'item.purge', { origin, allowedOrigin })
    if (denyP) return denyP
    return resultResponse(await handlePurgeUnfinished(env.DB, code), origin, allowedOrigin)
  }),
  // POST /store/:code/sessions/:id/restore … 破棄を取り消す（要認証）
  storeRoute('POST', /^\/sessions\/([0-9a-f-]{36})\/restore$/, async ({ request, env, origin, allowedOrigin, code }, restoreMatch) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const denyP = await _requirePerm(env.DB, request, code, 'stock.discard', { origin, allowedOrigin })
    if (denyP) return denyP
    return resultResponse(await handleSessionRestore(env.DB, code, restoreMatch[1] ?? ''), origin, allowedOrigin)
  }),

  // PUT/DELETE /store/:code/sessions/:id （要認証）
  storeRoute('PUT', /^\/sessions\/([0-9a-f-]{36})$/, async ({ request, env, origin, allowedOrigin, code }, sessMatch) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const denyP = await _requirePerm(env.DB, request, code, (await _sessionType(env.DB, code, sessMatch[1] ?? '')) === 'order' ? 'order.start' : 'stock.start', { origin, allowedOrigin })
    if (denyP) return denyP
    return resultResponse(await handleSessionUpdate(env.DB, code, sessMatch[1] ?? '', await request.json()), origin, allowedOrigin)
  }),
  storeRoute('DELETE', /^\/sessions\/([0-9a-f-]{36})$/, async ({ request, env, origin, allowedOrigin, code }, sessMatch) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const denyP = await _requirePerm(env.DB, request, code, 'stock.discard', { origin, allowedOrigin })
    if (denyP) return denyP
    // 破棄できるのは、始めた人と管理者以上（User 2026-12-08）。始めた人が分からない古い行は管理者以上だけ
    const whoD = await _actor(env.DB, request, code, {})
    if (whoD.ctx && !whoD.admin) {
      const row = await env.DB.prepare('SELECT started_by_id FROM sessions WHERE id = ? AND shop_code = ?').bind(sessMatch[1], code).first<Pick<SessionRow, 'started_by_id'>>()
      if (row && row.started_by_id !== whoD.id) {
        return jsonResponse({ code: 'discard_forbidden', error: '破棄できるのは、始めた人と管理者だけです' }, 403, origin, allowedOrigin)
      }
    }
    // 本文（取り戻すための下書き）は任意。無い・読めないときは空として扱う
    let body: unknown
    try { const t = await request.text(); body = t ? JSON.parse(t) : {} } catch { body = {} }
    return resultResponse(await handleSessionDelete(env.DB, code, sessMatch[1] ?? '', body), origin, allowedOrigin)
  }),

  // GET /store/:code/sessions/:id/lines （要認証）
  // 端末に snapshot が無くても完了済み棚卸の詳細を開けるようにする（DATA-002 Phase 1）。
  // 単価・在庫金額を含むためゲストには出さない。ここは店舗トークン必須の側に置く。
  storeRoute('GET', /^\/sessions\/([0-9a-f-]{36})\/lines$/, async ({ request, env, origin, allowedOrigin, code }, sessLinesMatch) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const lines = await handleSessionLinesGet(env.DB, code, sessLinesMatch[1] ?? '')
    const money = await _canSeeMoney(env.DB, request, code)
    return resultResponse(money ? lines : stripLinesMoney(lines), origin, allowedOrigin)
  }),

  // ── 過去棚卸の取込（IMPORT-001）─────────────────────────────────────
  // 単価・在庫を書き換えるので、後方互換ソフト認証ではなく店舗トークン必須の側に置く。
  // 対象は必ず shop_code の内側（handler が全 SQL に shop_code を入れている）。
  //
  // POST /store/:code/imports/:batchId/sessions … 1日ぶんを原子的・冪等に取り込む
  storeRoute('POST', /^\/imports\/([\w-]{1,64})\/sessions$/, async ({ request, env, origin, allowedOrigin, code }, importCreateMatch) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const denyP = await _requirePerm(env.DB, request, code, 'item.admin', { origin, allowedOrigin })
    if (denyP) return denyP
    const body = await request.json().catch(() => null)
    if (body == null) {
      return jsonResponse({ error: 'リクエストの形式が不正です' }, 400, origin, allowedOrigin)
    }
    // 上書きした人（記録帳・REC-003）
    const who = await _actor(env.DB, request, code, {})
    return resultResponse(
      await handlePastImportCreate(env.DB, code, importCreateMatch[1], body,
        { actor: who.name || who.id ? { id: who.id, name: who.name } : null }),
      origin, allowedOrigin,
    )
  }),
  // DELETE /store/:code/imports/:batchId … バッチ単位の取消（冪等）
  storeRoute('DELETE', /^\/imports\/([\w-]{1,64})$/, async ({ request, env, origin, allowedOrigin, code }, importCancelMatch) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const denyP = await _requirePerm(env.DB, request, code, 'item.admin', { origin, allowedOrigin })
    if (denyP) return denyP
    const who = await _actor(env.DB, request, code, {})
    return resultResponse(
      await handlePastImportCancel(env.DB, code, importCancelMatch[1],
        { actor: who.name || who.id ? { id: who.id, name: who.name } : null }),
      origin, allowedOrigin,
    )
  }),

  // POST /store/:code/sessions/:id/complete （要認証）
  storeRoute('POST', /^\/sessions\/([0-9a-f-]{36})\/complete$/, async ({ request, env, ctx, url, origin, allowedOrigin, code }, sessCompleteMatch) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const denyP = await _requirePerm(env.DB, request, code, (await _sessionType(env.DB, code, sessCompleteMatch[1] ?? '')) === 'order' ? 'order.finish' : 'stock.finish', { origin, allowedOrigin })
    if (denyP) return denyP
    const body: unknown = await request.json()
    // 金額を見られない人の端末は単価を持っていない。完了の単価は店の品目リスト（サーバー）から取る。
    // 端末の値（空）で完了すると、その棚卸の在庫金額が記録されない
    const money = await _canSeeMoney(env.DB, request, code)
    if (!money && body && typeof body === 'object') {
      setField(body, 'prices', spreadOf(getField(await handleConfigGet(env.DB, code), 'prices')))
    }
    // 完了した人（記録帳にも残す・REC-001 段2）
    const who = await _actor(env.DB, request, code, { by: url.searchParams.get('by'), byId: url.searchParams.get('byId') })
    const done = await handleSessionComplete(env.DB, code, sessCompleteMatch[1] ?? '', body,
      { actor: who.name || who.id ? { id: who.id, name: who.name } : null })
    if (!money && done && !getField(done, '_status') && 'totalValue' in done) setField(done, 'totalValue', null)
    if (!getField(done, '_status')) await _afterComplete(env.DB, ctx, code, sessCompleteMatch[1] ?? '', who)
    return resultResponse(done, origin, allowedOrigin)
  }),

  // POST /store/:code/sessions/:id/reopen … 完了した棚卸を続きから再開（User決定 2026-11-30・migration 0039）
  //   オーナー・管理者と、その棚卸を完了した人（ルームのホスト）。条件は sessionReopen.js
  storeRoute('POST', /^\/sessions\/([0-9a-f-]{36})\/reopen$/, async ({ request, env, url, origin, allowedOrigin, code }, sessReopenMatch) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const who = await _actor(env.DB, request, code, { by: url.searchParams.get('by'), byId: url.searchParams.get('byId') })
    return resultResponse(
      await handleSessionReopen(env.DB, code, sessReopenMatch[1] ?? '', { name: who.name, id: who.id, admin: !!who.admin || !who.ctx }),
      origin, allowedOrigin,
    )
  }),

  // /store/:code/sessions/:id/audit … 操作ログ（変更履歴・migration 0017、要認証）
  //   POST … まとめて追記（同じ id の再送は無視＝冪等）
  //   GET  … 別端末から読む
  storeRoute('POST|GET', /^\/sessions\/([0-9a-f-]{36})\/audit$/, async ({ request, env, origin, allowedOrigin, code }, sessAuditMatch) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    if (request.method === 'GET') {
      return resultResponse(await handleAuditGet(env.DB, code, sessAuditMatch[1] ?? ''), origin, allowedOrigin)
    }
    return resultResponse(
      await handleAuditAppend(env.DB, code, sessAuditMatch[1] ?? '', await request.json()),
      origin, allowedOrigin,
    )
  }),
]
