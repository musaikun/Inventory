// 棚卸の記録（store_history）の読み書き。過去取込・訂正の保存と削除、完了・取込が同じ batch に載せる文と claim の条件。
// storeHandler.js から移した（REF-001）。経路・pastImport・テストは storeHandler.js から今のまま読む
import { _now } from './workerUtils.js'
import { securityEvent } from './securityLog.js'
import { _tooLarge } from './storeLimits.js'
import { parseClientId, parseDate, isValidDate } from './validate.js'
import { getField, dotField, spreadOf } from './unknownField.js'
import type { StoreHistoryRow } from './d1Rows.js'

/** 文の WHERE へ足す条件（SQL 断片と、その ? へ入れる値） */
export interface SqlGuard { sql: string, binds: readonly unknown[] }
/** 保存した行の版と保存時刻 */
export interface HistoryStamp { serverRevision: unknown, serverSavedAt: unknown }

// GET /store/:code/history
//
// serverRevision / serverSavedAt はサーバーが採番・記録した値。
// client の updatedAt / savedAt は端末時計に依存し、時計がずれた端末が古い版を
// 「新しい」と主張できるため、新旧判定には使わない（第2セッション §2）。
export async function handleHistoryGet(db: D1Database, code: string) {
  const rows = await db.prepare(`
    SELECT session_id, snapshot_json, created_at, updated_at, revision FROM store_history
    WHERE shop_code = ? ORDER BY snapshot_date DESC, id DESC LIMIT 50
  `).bind(code).all<Pick<StoreHistoryRow, 'session_id' | 'snapshot_json' | 'created_at' | 'updated_at' | 'revision'>>()
  return rows.results.map(r => {
    const snap: unknown = JSON.parse(r.snapshot_json)
    return {
      ...spreadOf(snap),
      // 今の動きのまま: 行に session_id が無く記録が null なら読めずに落ちる（dotField）
      sessionId:      r.session_id ?? dotField(snap, 'sessionId') ?? null,
      serverRevision: r.revision ?? 0,
      serverSavedAt:  r.updated_at ?? r.created_at,
    }
  })
}

// POST /history で上書きされる1件（同じ鍵の行）を読む。無ければ null。
// 鍵は historySnapshotStatement と同じ（sessionId があれば session_id、無ければ日付の legacy 行）。
export async function handleHistoryGetOne(db: D1Database, code: string, snapshot: unknown): Promise<unknown> {
  const sessionId = parseClientId(getField(snapshot, 'sessionId')) ?? null
  const row = sessionId
    ? await db.prepare('SELECT snapshot_json FROM store_history WHERE shop_code = ? AND session_id = ?').bind(code, sessionId).first<Pick<StoreHistoryRow, 'snapshot_json'>>()
    : await db.prepare('SELECT snapshot_json FROM store_history WHERE shop_code = ? AND snapshot_date = ? AND session_id IS NULL')
      .bind(code, getField(snapshot, 'date') || _now().slice(0, 10)).first<Pick<StoreHistoryRow, 'snapshot_json'>>()
  if (!row?.snapshot_json) return null
  try { const v: unknown = JSON.parse(row.snapshot_json); return v } catch { return null }
}

// store_history の revision は「同じ店舗の最大値 + 1」。
// upsert のたびに採番し直すので、同じ行を上書きしても必ず増える。
// D1 の書き込みは1データベース1直列なので、この式で採番の衝突は起きない。
const _NEXT_REVISION = `COALESCE((SELECT MAX(h2.revision) FROM store_history h2 WHERE h2.shop_code = ?), 0) + 1`

/**
 * スナップショットを1件書き込む文を返す（実行しない）。
 *
 * sessionId を持つ行は (shop_code, session_id) で一意。同じ日に2回棚卸しても
 * 別セッションなら共存する（migration 0012 / F-001）。
 * sessionId を持たない過去取込・旧データは従来どおり日付で一意。
 *
 * こちらは **セッション行の存在を確認しない**。PIN 未設定のレガシー店舗は
 * `/sessions`（strict Bearer）を使えず sessions 行を持たないため、ここで
 * 存在を要求すると履歴保存そのものができなくなる。
 * 棚卸完了・過去取込は sessionSnapshotStatement（存在確認つき）を使う。
 */
export function historySnapshotStatement(db: D1Database, code: string, snapshot: unknown, now: string): D1PreparedStatement {
  const date      = getField(snapshot, 'date') || now.slice(0, 10)
  const sessionId = parseClientId(getField(snapshot, 'sessionId')) ?? null
  const json      = JSON.stringify(snapshot)

  if (sessionId) {
    return db.prepare(`
      INSERT INTO store_history (shop_code, session_id, snapshot_date, snapshot_json, created_at, updated_at, revision)
      VALUES (?, ?, ?, ?, ?, ?, ${_NEXT_REVISION})
      ON CONFLICT(shop_code, session_id) WHERE session_id IS NOT NULL DO UPDATE
        SET snapshot_json = excluded.snapshot_json, snapshot_date = excluded.snapshot_date,
            updated_at = excluded.updated_at, revision = excluded.revision
        WHERE json_extract(store_history.snapshot_json, '$.locked') IS NOT 1
    `).bind(code, sessionId, date, json, now, now, code)
  }
  return db.prepare(`
    INSERT INTO store_history (shop_code, session_id, snapshot_date, snapshot_json, created_at, updated_at, revision)
    VALUES (?, NULL, ?, ?, ?, ?, ${_NEXT_REVISION})
    ON CONFLICT(shop_code, snapshot_date) WHERE session_id IS NULL DO UPDATE
      SET snapshot_json = excluded.snapshot_json,
          updated_at = excluded.updated_at, revision = excluded.revision
      WHERE json_extract(store_history.snapshot_json, '$.locked') IS NOT 1
  `).bind(code, date, json, now, now, code)
}

/**
 * 棚卸完了・過去取込用のスナップショット文（実行しない）。
 *
 * `INSERT ... SELECT ... FROM sessions WHERE id = ? AND shop_code = ?` にすることで、
 * **セッション行が同じトランザクション内に存在する場合しか行を作らない**。
 * VALUES 形式では、事前の存在確認と batch の間にセッションが消えても
 * snapshot だけが書き込まれ、一覧に出ない孤児スナップショットが残っていた
 * （本番D1で両方向の孤児を確認済み・DATA-002 / F-004）。
 * batch は途中で中断できないので、文ごとに存在条件を閉じておく必要がある。
 */
export function sessionSnapshotStatement(
  db: D1Database, { code, sessionId }: { code: string, sessionId: string }, snapshot: unknown, now: string, { claim = null }: { claim?: SqlGuard | null } = {},
): D1PreparedStatement {
  const date = getField(snapshot, 'date') || now.slice(0, 10)
  const json = JSON.stringify({ ...spreadOf(snapshot), sessionId, date })
  // claim を渡すと「**この要求が勝者である**ことを示す claim 行が存在する場合だけ」という
  // 条件が加わる（DATA-002 §3 / §4）。claim は同じ batch の先頭で、server が作った
  // fingerprint とともに排他的に INSERT される。
  //
  // 旧実装は `s.ended_at = <この要求の時刻>` を所有権 marker にしていたが、
  // ミリ秒精度の時刻は排他的 token にならない。同じミリ秒の別要求が同じ marker を
  // 満たしてしまい、409 を返した側の snapshot だけが残りうる。
  const claimSql   = claim ? ` AND ${claim.sql}` : ''
  const claimBinds: readonly unknown[] = claim ? claim.binds : []
  return db.prepare(`
    INSERT INTO store_history (shop_code, session_id, snapshot_date, snapshot_json, created_at, updated_at, revision)
    SELECT s.shop_code, s.id, ?, ?, ?, ?, ${_NEXT_REVISION}
    FROM sessions s
    WHERE s.id = ? AND s.shop_code = ? AND s.deleted_at IS NULL${claimSql}
    ON CONFLICT(shop_code, session_id) WHERE session_id IS NOT NULL DO UPDATE
      SET snapshot_json = excluded.snapshot_json, snapshot_date = excluded.snapshot_date,
          updated_at = excluded.updated_at, revision = excluded.revision
  `).bind(date, json, now, now, code, sessionId, code, ...claimBinds)
}

/**
 * 「この要求が勝者である」ことを表す claim 条件（SQL 断片）。
 *
 * 完了は `session_completions`（migration 0016）、過去取込は `import_batch_requests`
 * （migration 0015）を claim table として使う。どちらも
 * **PRIMARY KEY で排他的**、かつ **server が作った fingerprint を持つ**。
 * 相関副問い合わせにして、shop_code / session_id は外側の `sessions s` から取る
 * （bound parameter を fingerprint の1個だけに抑えるため）。
 */
export function completionClaimGuard(fingerprint: string): SqlGuard {
  return {
    sql: `EXISTS (SELECT 1 FROM session_completions c
                   WHERE c.shop_code = s.shop_code AND c.session_id = s.id AND c.fingerprint = ?)`,
    binds: [fingerprint],
  }
}

/** 同上（非相関版）。`sessions s` を持たない文の WHERE へ埋める。 */
export function completionClaimExists(code: string, sessionId: string, fingerprint: string): SqlGuard {
  return {
    sql: `EXISTS (SELECT 1 FROM session_completions c
                   WHERE c.shop_code = ? AND c.session_id = ? AND c.fingerprint = ?)`,
    binds: [code, sessionId, fingerprint],
  }
}

/**
 * 保存した行の revision / 保存時刻を読み戻す **文** を返す（実行しない）。
 *
 * この SELECT は必ず **書き込みと同じ `db.batch()`** に載せる（DATA-002 §5）。
 * 以前は batch の後に独立した SELECT を撃っていたため、その隙間に別リクエストが
 * 同じ店舗の履歴を保存すると、**別要求が確定させた revision を自分の応答として返して**
 * いた。client はそれを「自分の版はサーバーに載った」と解釈し、実際には載っていない
 * 版を未送信キューから捨てる。
 *
 * D1 の batch は1トランザクションで、statement は順に実行・commit される
 * （2026-08-16 に公式資料で確認）。同じ batch の後方に置いた SELECT は、
 * 直前の自分の write を必ず見る。batch が落ちれば読み戻しごと巻き戻る。
 */
export function historyStampStatement(
  db: D1Database, code: string, { sessionId = null, date = null }: { sessionId?: string | null, date?: string | null } = {},
): D1PreparedStatement {
  return sessionId
    ? db.prepare(
        'SELECT revision, updated_at, created_at FROM store_history WHERE shop_code = ? AND session_id = ?'
      ).bind(code, sessionId)
    : db.prepare(
        'SELECT revision, updated_at, created_at FROM store_history WHERE shop_code = ? AND snapshot_date = ? AND session_id IS NULL'
      ).bind(code, date)
}

/**
 * `historyStampStatement` の結果（D1Result）から revision / 保存時刻を取り出す。
 * 行が無い＝書き込みが成立していないので、`serverRevision: null` で成功させず
 * 呼び出し側が retryable なエラーへ倒す。
 */
export function readStampResult(result: unknown): HistoryStamp | null {
  const row = getField(getField(result, 'results'), '0')
  if (!row) return null
  return { serverRevision: getField(row, 'revision') ?? 0, serverSavedAt: getField(row, 'updated_at') ?? getField(row, 'created_at') ?? null }
}

// 記録の中身（日付と、品目・数量・単位の並び）が同じか。金額は比べない
// （金額を見られない人の端末は金額を持たず、保存時にサーバーの値から戻している）。
function _sameRecord(a: unknown, b: unknown): boolean {
  const core = (s: unknown): string => {
    const items = getField(s, 'items')
    return JSON.stringify([
      getField(s, 'date') ?? null,
      (Array.isArray(items) ? items : []).map((it: unknown) => [getField(it, 'item') ?? null, getField(it, 'qty') ?? null, getField(it, 'unit') ?? '']),
    ])
  }
  return core(a) === core(b)
}

// POST /store/:code/history
// 過去取込・訂正など、棚卸完了以外の経路から1件保存する。
// 棚卸完了は handleSessionComplete が同じ batch で書くので、こちらを使わない。
export async function handleHistoryPost(db: D1Database, code: string, body: unknown) {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }
  const now   = _now()
  const today = now.slice(0, 10)

  const date = parseDate(getField(body, 'date'), today)
  if (date === null) return { _status: 400, code: 'invalid_date', error: '日付の形式が不正です' }

  const sessionId = parseClientId(getField(body, 'sessionId'))
  if (sessionId === undefined) return { _status: 400, code: 'invalid_id', error: 'セッションIDの形式が不正です' }

  // 恒久ロック済み（新しい棚卸の完了で確定した）記録は書き換えさせない。画面では止めているが、
  // API を直接呼べば数量も在庫金額も書き換えられた。正当に届くのは、ロックの送り直し（中身が同じ）だけ。
  // 中身が同じなら書かずに今の版を返す（参加者・変更履歴などを差し替えさせない）。
  // 下の upsert にも同じ条件を入れてあり、この確認と書き込みの間にロックされても上書きしない。
  const existing = await handleHistoryGetOne(db, code, { sessionId, date })
  if (getField(existing, 'locked') === true) {
    if (!_sameRecord(existing, body)) {
      securityEvent('snapshot_locked', { shop: code })
      return { _status: 409, code: 'snapshot_locked', retryable: false, error: 'この棚卸は確定済みのため訂正できません' }
    }
    const stamp = readStampResult({ results: [await historyStampStatement(db, code, { sessionId, date }).first()].filter(Boolean) })
    if (stamp) return { ok: true, sessionId, date, ...stamp, unchanged: true }
  }

  // 保存と revision の読み戻しを同じ batch（=1トランザクション）へ入れる（§5）。
  let results: D1Result[] | undefined
  try {
    results = await db.batch([
      historySnapshotStatement(db, code, body, now),
      historyStampStatement(db, code, { sessionId, date }),
    ])
  } catch (e) {
    console.error('[storeHandler] history save batch failed:', code, getField(e, 'message') ?? e)
    return { _status: 503, code: 'history_save_failed', retryable: true, error: '保存できませんでした' }
  }

  const stamp = readStampResult(results?.[1])
  if (!stamp) {
    // 書けていれば必ず読める。読めない＝保存が成立していないので成功にしない。
    console.error('[storeHandler] history revision missing after write:', code, sessionId ?? date)
    return { _status: 503, code: 'history_save_failed', retryable: true, error: '保存を確認できませんでした' }
  }
  return { ok: true, sessionId, date, ...stamp }
}

// DELETE /store/:code/history/:key
// key は sessionId（現行）または日付（legacy行）。
// sessionId 形式なら session_id で消す。日付形式なら session_id を持たない行だけを消す。
// 日付で消したときに同日の別セッションまで巻き込まないため、条件を分ける（F-001）。
export async function handleHistoryDelete(db: D1Database, code: string, key: string) {
  const isDate    = isValidDate(key)
  const sessionId = isDate ? null : parseClientId(key)
  if (!isDate && !sessionId) return { _status: 400, code: 'invalid_id', error: '削除対象が不正です' }

  try {
    if (isDate) {
      const res = await db.prepare(
        'DELETE FROM store_history WHERE shop_code = ? AND snapshot_date = ? AND session_id IS NULL'
      ).bind(code, key).run()
      return { ok: true, removed: res?.meta?.changes ?? 0 }
    }
    // sessionId 指定のときは取込台帳（0015）も同じトランザクションで消す
    // （DATA-002 再レビュー §5）。残すと、snapshot が無いのに replay が
    // `snapshotSaved: true` を返す「保存済みだと嘘をつく」状態になる。
    // 台帳が消えることで、同じ batchId + 日付での取り込み直しもできる。
    // 完了したセッションの記録（中身）は消さない（User指示 2026-09-30）。
    // 一覧に完了が残ったまま中身だけ消えると、詳細が開けない棚卸になる。
    // 消せるのはセッション行を持たない記録（孤児）だけ。判定と削除は同じ文で行う（原子的）。
    const done = await db.prepare("SELECT 1 AS x FROM sessions WHERE id = ? AND shop_code = ? AND (status = 'completed' OR reopened_at IS NOT NULL)")
      .bind(sessionId, code).first<{ x: number }>()
    if (done) {
      console.warn('[storeHandler] refused to delete history of completed session:', code, sessionId)
      return { _status: 409, code: 'session_completed', retryable: false, error: '完了した記録は削除できません' }
    }
    // 再開中（migration 0039）も完了の記録を持っているので同じ扱い
    const notCompleted = "AND NOT EXISTS (SELECT 1 FROM sessions c WHERE c.id = ? AND c.shop_code = ? AND (c.status = 'completed' OR c.reopened_at IS NOT NULL))"
    const results = await db.batch([
      db.prepare(`DELETE FROM store_history          WHERE shop_code = ? AND session_id = ? ${notCompleted}`).bind(code, sessionId, sessionId, code),
      db.prepare(`DELETE FROM import_batch_requests  WHERE shop_code = ? AND session_id = ? ${notCompleted}`).bind(code, sessionId, sessionId, code),
      db.prepare(`DELETE FROM session_audit          WHERE shop_code = ? AND session_id = ? ${notCompleted}`).bind(code, sessionId, sessionId, code),
    ])
    return { ok: true, removed: results?.[0]?.meta?.changes ?? 0 }
  } catch (e) {
    // 失敗を 200 で返すと、client は「消えた」と表示したまま再試行しない。
    console.error('[storeHandler] history delete failed:', code, key, getField(e, 'message') ?? e)
    return { _status: 503, code: 'history_delete_failed', retryable: true, error: '削除できませんでした' }
  }
}
