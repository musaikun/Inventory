// 店の経路のうち、店に1本の常時接続・店・設定・在庫・記録・ルーム・発注・入出庫（REF-001）。
// index.js の STORE_ROUTES から移した。並びは今のまま（index.js が先頭に並べる）
import {
  handleStoreGet, handleConfigGet, handleConfigGetVersioned, handleConfigPatch, handleConfigPut,
  handleInventoryGet, handleInventoryPut, handleHistoryGet, handleHistoryGetOne, handleHistoryPost, handleHistoryDelete,
  handleRoomUpdate, handleOrdersGet, handleOrderCreate, handleOrderDelete,
  handleMovementsGet, handleMovementCreate, handleMovementDelete,
} from './storeHandler.js'
import { verifyStoreAccess } from './authHandler.js'
import { readJsonBodyWithLimit } from './bodyLimit.js'
import { authContext, ctxCan } from './staffHandler.js'
import { configChanges, logStatements } from './changeLog.js'
import type { LogActor } from './changeLog.js'
import { configChangePerms } from './configGuard.js'
import { stripConfigMoney, restoreConfigMoney, stripSnapshotMoney, restoreSnapshotMoney } from './moneyGuard.js'
import { jsonResponse, resultResponse } from './httpResponse.js'
import { Pass, storeRoute } from './routeTable.js'
import type { Route, StoreCtx } from './routeTable.js'
import { _requirePerm, _requireAnyPerm, _actor, _canSeeMoney } from './routeGuards.js'
import { getField, spreadOf, setField } from './unknownField.js'

/** 設定の変更の記録（AUDIT-001）を、保存と同じ batch に載せる文にする（DATA-001） */
export function _configLogFor(db: D1Database, code: string, who: LogActor | null) {
  return (prev: unknown, next: unknown, guard: { sql: string, binds: readonly unknown[] }): D1PreparedStatement[] => {
    try {
      const rows = configChanges(prev, next)
      return rows.length ? logStatements(db, code, who, rows.map(r => ({ target: 'config', ...r })), { guard: guard }) : []
    } catch (e) { console.warn('[change_log] config skipped:', getField(e, 'message') ?? e); return [] }
  }
}

export const STORE_DATA_ROUTES: Route<StoreCtx>[] = [
  // 店に1本の常時接続（SYNC-2・StoreFeedDO.ts）。切符はログインしている端末だけ。つなぐのは切符で
  storeRoute('POST', '/feed/ticket', async ({ request, env, origin, allowedOrigin, code }) => {
    if (!env.FEED) return jsonResponse({ code: 'feed_unavailable', error: 'feed unavailable' }, 404, origin, allowedOrigin)
    if (!(await verifyStoreAccess(env.DB, code, request))) {
      return jsonResponse({ error: '認証が必要です' }, 401, origin, allowedOrigin)
    }
    // 在席（SYNC-2 段2）: 誰がつなぐか（スタッフはトークン、オーナーは端末名）。接続が「開いている」の知らせになる
    const parsedT = await readJsonBodyWithLimit(request, 1024)
    const whoT = await _actor(env.DB, request, code, parsedT.error ? {} : (parsedT.body ?? {}))
    const actor = whoT.ctx && whoT.id ? { id: whoT.id, name: whoT.name, staff: !!whoT.staff } : null
    const r = await env.FEED.get(env.FEED.idFromName(`feed:${code}`)).fetch(`https://feed/ticket?code=${code}`, { method: 'POST', body: JSON.stringify({ actor }) })
    return jsonResponse(await r.json().catch(() => ({})), r.status, origin, allowedOrigin)
  }),
  storeRoute('GET', '/feed', async ({ request, env, url, origin, allowedOrigin, code }) => {
    if (!env.FEED) return jsonResponse({ code: 'feed_unavailable', error: 'feed unavailable' }, 404, origin, allowedOrigin)
    return new Pass(env.FEED.get(env.FEED.idFromName(`feed:${code}`)).fetch(new Request(`https://feed/connect?code=${code}&t=${encodeURIComponent(url.searchParams.get('t') || '')}`, request)))
  }),

  // GET /store/:code
  storeRoute('GET', '', async ({ env, origin, allowedOrigin, code }) => {
    const store = await handleStoreGet(env.DB, code)
    if (!store) return jsonResponse({ error: '店舗が見つかりません' }, 404, origin, allowedOrigin)
    return jsonResponse(store, 200, origin, allowedOrigin)
  }),
  // GET/PUT /store/:code/config
  storeRoute('GET', '/config', async ({ request, env, origin, allowedOrigin, code }) => {
    const { config, version, split } = await handleConfigGetVersioned(env.DB, code)
    const cfg = config ?? {}
    const money = await _canSeeMoney(env.DB, request, code)
    // _version: 端末が差分で保存するときの「前に受けた版」（SYNC-1b）
    // _split: 品目ごとの表を行へ分けた店（CAP-001 段2）。端末は上限の測り方を変える
    return jsonResponse({ ...spreadOf(money ? cfg : stripConfigMoney(cfg)), _version: version, _split: !!split }, 200, origin, allowedOrigin)
  }),
  // POST /store/:code/config/patch … 変えたところだけ（SYNC-1b・D-053）。今の設定に重ね、版を進める。
  // その間に他の人が変えていれば（_base が前の版でない）重ねた設定を返す。
  // 別の道（PUT /config ではない）にしたのは、これを知らない古い Worker が差分を設定そのものとして保存しないため（404 になる）
  storeRoute('POST', '/config/patch', async ({ request, env, origin, allowedOrigin, code }) => {
    const body: unknown = await request.json().catch(() => ({}))
    const patch = getField(body, '_patch')
    if (!body || typeof body !== 'object' || !patch || typeof patch !== 'object') {
      return jsonResponse({ code: 'invalid_patch', error: '設定の変更が正しくありません' }, 400, origin, allowedOrigin)
    }
    {
      const ctx = await authContext(env.DB, request)
      const limited = ctx && !ctx.isAdmin && ctx.role !== 'owner'
      const money = !limited || ctxCan(ctx, 'money')
      const whoC = await _actor(env.DB, request, code, {})
      const r = await handleConfigPatch(env.DB, code, patch, async (prev, patched) => {
        if (!limited) return patched
        let next: unknown = patched
        if (!money) next = restoreConfigMoney(prev, next)
        const need = configChangePerms(prev, next)
        if (need.length) {
          const deny = await _requirePerm(env.DB, request, code, need, { origin, allowedOrigin })
          if (deny) return { _deny: deny }
        }
        return next
      }, { logFor: _configLogFor(env.DB, code, whoC) })
      // 断るのは上の check だけで、中身は _requirePerm の Response（それ以外は来ない。来たら外側の catch で 500）
      if ('_deny' in r) {
        if (r._deny instanceof Response) return r._deny
        throw new TypeError('config check denied without a Response')
      }
      if (!('ok' in r)) return resultResponse(r, origin, allowedOrigin)
      const base = Number(getField(body, '_base'))
      const others = !(Number.isFinite(base) && base === r.prevVersion)
      const out = { ok: true, version: r.version,
        ...(others ? { config: { ...spreadOf(money ? r.config : stripConfigMoney(r.config)), _version: r.version } } : {}) }
      return resultResponse(out, origin, allowedOrigin)
    }
  }),
  storeRoute('PUT', '/config', async ({ request, env, origin, allowedOrigin, code }) => {
    let body: unknown = await request.json()
    // 何を変えたかで要る権限を決める（品目の削除・単価・並び替え・発注の設定。足すだけなら誰でも）
    const ctx = await authContext(env.DB, request)
    if (ctx && !ctx.isAdmin && ctx.role !== 'owner') {
      const prev = await handleConfigGet(env.DB, code) ?? {}
      // 金額を見られない人の端末には単価を渡していない。送られてきた単価は採らず、前の値を残す
      if (!ctxCan(ctx, 'money')) body = restoreConfigMoney(prev, body)
      const need = configChangePerms(prev, body)
      if (need.length) {
        const deny = await _requirePerm(env.DB, request, code, need, { origin, allowedOrigin })
        if (deny) return deny
      }
    }
    return resultResponse(await handleConfigPut(env.DB, code, body, { logFor: _configLogFor(env.DB, code, await _actor(env.DB, request, code, {})) }), origin, allowedOrigin)
  }),
  // GET/PUT /store/:code/inventory
  storeRoute('GET', '/inventory', async ({ env, origin, allowedOrigin, code }) => {
    return jsonResponse(await handleInventoryGet(env.DB, code) ?? {}, 200, origin, allowedOrigin)
  }),
  storeRoute('PUT', '/inventory', async ({ request, env, origin, allowedOrigin, code }) => {
    // 進行中の数を書くのは数えられる人だけ（User決定 2026-11-02）
    const deny = await _requirePerm(env.DB, request, code, 'count', { origin, allowedOrigin })
    if (deny) return deny
    return resultResponse(await handleInventoryPut(env.DB, code, await request.json()), origin, allowedOrigin)
  }),
  // GET/POST /store/:code/history
  storeRoute('GET', '/history', async ({ request, env, origin, allowedOrigin, code }) => {
    // 過去の棚卸は「レポート」の人と、在庫ページ・日誌で直近の数を使う「数える」人だけ（User決定 2026-11-02）
    const deny = await _requireAnyPerm(env.DB, request, code, ['report', 'count'], { origin, allowedOrigin })
    if (deny) return deny
    const list = await handleHistoryGet(env.DB, code)
    const money = await _canSeeMoney(env.DB, request, code)
    return jsonResponse(money ? list : list.map(stripSnapshotMoney), 200, origin, allowedOrigin)
  }),
  storeRoute('POST', '/history', async ({ request, env, origin, allowedOrigin, code }) => {
    // 完了済みの棚卸を訂正・ロックするのは、棚卸を完了できる人だけ（User決定 2026-11-02）
    const deny = await _requirePerm(env.DB, request, code, 'stock.finish', { origin, allowedOrigin })
    if (deny) return deny
    let body: unknown = await request.json()
    // 金額を見られない人の端末は金額を落とした版を持っている（訂正・ロックで丸ごと送り直してくる）。
    // そのまま書くと在庫金額が消えるので、サーバーにある版から金額を戻す
    if (!(await _canSeeMoney(env.DB, request, code))) {
      body = restoreSnapshotMoney(await handleHistoryGetOne(env.DB, code, body), body)
    }
    return resultResponse(await handleHistoryPost(env.DB, code, body), origin, allowedOrigin)
  }),
  // DELETE /store/:code/history/:key （key = sessionId または legacy日付）
  // resultResponse を通す＝ハンドラの 400/503 をそのままHTTPステータスへ出す。
  // jsonResponse(…, 200) では失敗が成功として届き、client が再試行できない。
  storeRoute('DELETE', /^\/history\/([\w-]{1,64})$/, async ({ request, env, origin, allowedOrigin, code }, histDateMatch) => {
    const deny = await _requirePerm(env.DB, request, code, 'stock.discard', { origin, allowedOrigin })
    if (deny) return deny
    return resultResponse(await handleHistoryDelete(env.DB, code, histDateMatch[1] ?? ''), origin, allowedOrigin)
  }),
  // PUT /store/:code/room
  storeRoute('PUT', '/room', async ({ request, env, origin, allowedOrigin, code }) => {
    return jsonResponse(await handleRoomUpdate(env.DB, code, await request.json()), 200, origin, allowedOrigin)
  }),

  // GET/POST /store/:code/orders
  storeRoute('GET', '/orders', async ({ env, url, origin, allowedOrigin, code }) => {
    return jsonResponse(await handleOrdersGet(env.DB, code, url.searchParams.get('sinceDays')), 200, origin, allowedOrigin)
  }),
  storeRoute('POST', '/orders', async ({ request, env, origin, allowedOrigin, code }) => {
    // 発注数の入力中から保存するので「発注数を入れる」（User決定 2026-11-02）
    const deny = await _requirePerm(env.DB, request, code, 'order.draft', { origin, allowedOrigin })
    if (deny) return deny
    return resultResponse(await handleOrderCreate(env.DB, code, await request.json()), origin, allowedOrigin)
  }),
  // DELETE /store/:code/orders/:id
  storeRoute('DELETE', /^\/orders\/([\w-]{1,64})$/, async ({ request, env, url, origin, allowedOrigin, code }, orderDelMatch) => {
    const deny = await _requirePerm(env.DB, request, code, 'stock.discard', { origin, allowedOrigin })
    if (deny) return deny
    const whoO = await _actor(env.DB, request, code, { by: url.searchParams.get('by'), byId: url.searchParams.get('byId') })
    return resultResponse(await handleOrderDelete(env.DB, code, orderDelMatch[1] ?? '', { actor: whoO.name || whoO.id ? { id: whoO.id, name: whoO.name } : null }), origin, allowedOrigin)
  }),

  // GET/POST /store/:code/movements
  storeRoute('GET', '/movements', async ({ env, url, origin, allowedOrigin, code }) => {
    return jsonResponse(await handleMovementsGet(env.DB, code, url.searchParams.get('sinceDays')), 200, origin, allowedOrigin)
  }),
  storeRoute('POST', '/movements', async ({ request, env, origin, allowedOrigin, code }) => {
    // 入出庫を入れられる人。納品の取り込み（品目の取り込みの権限）からも入る（User決定 2026-11-02）
    const deny = await _requireAnyPerm(env.DB, request, code, ['move', 'item.admin'], { origin, allowedOrigin })
    if (deny) return deny
    const body: unknown = await request.json()
    const who = await _actor(env.DB, request, code, body)
    if (who.staff) { setField(body, 'by', who.name); setField(body, 'byId', who.id) }
    return resultResponse(await handleMovementCreate(env.DB, code, body, { actor: who.name || who.id ? { id: who.id, name: who.name } : null }), origin, allowedOrigin)
  }),
  // DELETE /store/:code/movements/:id
  // 発注削除と同じく resultResponse を通す。ここだけ 200 固定だったため、
  // 404（他店舗・不存在）も 503（batch 巻き戻し）も本文だけの差になり、
  // client は削除できていないものを削除済みとして扱っていた。
  storeRoute('DELETE', /^\/movements\/([\w-]{1,64})$/, async ({ request, env, url, origin, allowedOrigin, code }, moveDelMatch) => {
    const deny = await _requirePerm(env.DB, request, code, 'stock.discard', { origin, allowedOrigin })
    if (deny) return deny
    const whoD = await _actor(env.DB, request, code, { by: url.searchParams.get('by'), byId: url.searchParams.get('byId') })
    return resultResponse(await handleMovementDelete(env.DB, code, moveDelMatch[1] ?? '', { actor: whoD.name || whoD.id ? { id: whoD.id, name: whoD.name } : null }), origin, allowedOrigin)
  }),

]
