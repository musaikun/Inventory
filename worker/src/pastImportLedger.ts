// 過去棚卸の取込（IMPORT-001）の上書きの確かめと要求台帳（migration 0015）。pastImport.js から移した（REF-001）
import { historyStampStatement, readStampResult } from './historyStore.js'
import type { HistoryStamp, SqlGuard } from './historyStore.js'
import type { ImportRow } from './pastImportRows.js'
import type { SessionRow, ImportBatchRequestRow } from './d1Rows.js'

/** 台帳の行（前回の要求） */
export type ImportLedgerRow = Pick<ImportBatchRequestRow, 'fingerprint' | 'session_id' | 'item_count' | 'total_value' | 'replaced'>
/** 上書きが断られたときの応答 */
export interface ReplaceDenied { _status: 409, code: 'replace_not_allowed', reason: string, sessionId: string, error: string }

/**
 * 上書き指定を **事前に** 検証する。1件でも条件を外れたら全体を拒否し、何も消さない。
 *
 * 許可するのは「同じ店舗・同じ日付・completed・stock」だけ。
 * 進行中（active）を消すと入力中の棚卸が消え、order セッションを消すと発注記録が消え、
 * 別日を消すと画面に出ていない日の棚卸が黙って消える。
 *
 * **この SELECT は削除権限の根拠ではない**（DATA-002 §3）。理由を持った 409 を返して
 * client に何が悪いかを伝えるための preflight であり、SELECT と DELETE の間に
 * 対象が active へ戻る隙間がある。実際の許可判定は `_replaceGuardSql` が持つ
 * 文中の guard で、batch と同じトランザクション内で評価される。
 */
export async function _validateReplaceTargets(
  db: D1Database, code: string, ids: string[], date: string,
): Promise<{ ids: string[], error?: undefined } | { error: ReplaceDenied }> {
  if (ids.length === 0) return { ids: [] }

  const placeholders = ids.map(() => '?').join(',')
  const found = await db.prepare(`
    SELECT id, status, type, started_at FROM sessions
    WHERE shop_code = ? AND id IN (${placeholders})
  `).bind(code, ...ids).all<Pick<SessionRow, 'id' | 'status' | 'type' | 'started_at'>>()

  const byId = new Map((found.results ?? []).map(r => [r.id, r]))
  for (const id of ids) {
    const row = byId.get(id)
    // 他店舗のIDと存在しないIDは同じ扱い。実在するかを別店舗へ漏らさない。
    if (!row) {
      return { error: _replaceDenied(id, 'not_found', '上書き対象の棚卸が見つかりません') }
    }
    if ((row.started_at ?? '').slice(0, 10) !== date) {
      return { error: _replaceDenied(id, 'date_mismatch', '別の日付の棚卸は上書きできません') }
    }
    if (row.status !== 'completed') {
      return { error: _replaceDenied(id, 'not_completed', '進行中の棚卸は上書きできません') }
    }
    if ((row.type ?? 'stock') !== 'stock') {
      return { error: _replaceDenied(id, 'not_stock', '棚卸以外の記録は上書きできません') }
    }
  }
  return { ids }
}

export function _replaceDenied(sessionId: string, reason: string, message: string): ReplaceDenied {
  return { _status: 409, code: 'replace_not_allowed', reason, sessionId, error: message }
}

/**
 * 上書きを許可する唯一の条件を SQL の真偽式として返す（DATA-002 §3 / TOCTOU）。
 *
 * 「指定された ID のうち、同じ店舗・同じ日付・completed・stock を満たすものの件数が、
 * 指定件数とちょうど同じ」。1件でも欠けたら false になる。
 *
 * これを **削除・作成のすべての文の WHERE へ埋める**。batch は1トランザクションなので、
 * guard は全文で同じ結果になり、次のいずれかにしかならない。
 *   - guard true  : 旧セッション削除・新セッション作成・明細・snapshot・台帳がすべて成立
 *   - guard false : すべての文が 0 行。旧セッションも消えず、新セッションもできない
 *
 * 「conditional DELETE を commit してから changes を見る」方式は採らない。
 * それだと DELETE 自体は成立してしまい、後続の判定で戻せない（batch は途中で中断できない）。
 *
 * 上書き指定が無い場合は常に true の定数式にして、文の形を変えずに済ませる。
 */
export function _replaceGuardSql(code: string, ids: readonly string[], date: string): SqlGuard {
  if (ids.length === 0) return { sql: '1', binds: [] }
  const ph = ids.map(() => '?').join(',')
  return {
    sql: `(SELECT COUNT(*) FROM sessions
            WHERE shop_code = ? AND id IN (${ph})
              AND status = 'completed'
              AND COALESCE(type, 'stock') = 'stock'
              AND substr(started_at, 1, 10) = ?) = ?`,
    binds: [code, ...ids, date, ids.length],
  }
}

/**
 * 要求の指紋。日付・明細（正規化済み）・上書き対象集合から決まる。
 *
 * 上書き対象は集合として扱う（並び順の違いは同じ要求）。明細は検証後の行を使うので、
 * 空白の差や単価の文字列/数値表現の違いでは指紋が変わらない。
 */
export async function _fingerprint(
  { date, rows, replaceIds }: { date: string, rows: readonly ImportRow[], replaceIds: readonly string[] },
): Promise<string> {
  const canonical = JSON.stringify({
    date,
    replace: [...replaceIds].sort(),
    rows: rows.map(r => [r.item, r.qty, r.unit ?? '', r.price, r.value]),
  })
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** 台帳（migration 0015）から前回の要求を読む。 */
export async function _readLedger(db: D1Database, code: string, batch: string, date: string): Promise<ImportLedgerRow | null> {
  return db.prepare(`
    SELECT fingerprint, session_id, item_count, total_value, replaced
    FROM import_batch_requests
    WHERE shop_code = ? AND batch_id = ? AND import_date = ?
  `).bind(code, batch, date).first<ImportLedgerRow>()
}

/**
 * 「この要求が勝者である」ことを表す claim 条件（DATA-002 再レビュー §4）。
 *
 * 旧実装は `sessions.ended_at = <この要求の時刻>` を所有権 marker にしていた。
 * ミリ秒精度の時刻は排他的 token にならず、同じミリ秒に届いた別内容の要求が
 * 同じ marker を満たす。409 を返した側の明細・snapshot だけが残りうる。
 *
 * 代わりに、**台帳（PRIMARY KEY で排他的）へ server 生成 fingerprint 付きで
 * claim を立て、以降の全文をその存在に従属させる**。台帳 INSERT は1トランザクション内で
 * 1要求しか成功しないので、同一ミリ秒でも勝者は一意に決まる。
 */
export function _ledgerExists(code: string, batch: string, date: string, fingerprint: string): SqlGuard {
  return {
    sql: `EXISTS (SELECT 1 FROM import_batch_requests r
                   WHERE r.shop_code = ? AND r.batch_id = ? AND r.import_date = ? AND r.fingerprint = ?)`,
    binds: [code, batch, date, fingerprint],
  }
}

/** 同上の相関版。`sessions s` を持つ文で使い、bound parameter を fingerprint の1個に抑える。 */
export function _ledgerClaimGuard(fingerprint: string): SqlGuard {
  return {
    sql: `EXISTS (SELECT 1 FROM import_batch_requests r
                   WHERE r.shop_code = s.shop_code AND r.session_id = s.id AND r.fingerprint = ?)`,
    binds: [fingerprint],
  }
}

/**
 * 台帳が指す実体（session と store_history）が今も存在するかを確認する。
 *
 * 台帳だけを見て replay 成功を返すと、その後に session や履歴が削除された取込を
 * 「保存済み」と誤回答する（DATA-002 再レビュー §5）。
 */
export async function _ledgerTargetsAlive(db: D1Database, code: string, batch: string, row: ImportLedgerRow): Promise<boolean> {
  const session = await db.prepare(`
    SELECT id FROM sessions
    WHERE id = ? AND shop_code = ? AND import_batch_id = ? AND deleted_at IS NULL
  `).bind(row.session_id, code, batch).first<Pick<SessionRow, 'id'>>()
  if (!session) return false
  const hist = await db.prepare(
    'SELECT 1 AS ok FROM store_history WHERE shop_code = ? AND session_id = ?'
  ).bind(code, row.session_id).first<{ ok: number }>()
  return !!hist
}

export function _ledgerStale(batch: string, date: string) {
  return {
    _status: 409, code: 'import_record_missing', importBatchId: batch, date, retryable: false,
    error: 'この取込の記録が見つかりません。取込を取り消してからやり直してください',
  }
}

/**
 * claim を取れなかったときに、確定済みの台帳を読み直して応答を決める。
 *
 * @returns 応答（返すべき場合）／ null（台帳が無い＝claim 失敗の原因が別にある）
 */
export async function _resolveRacedLedger(db: D1Database, code: string, batch: string, date: string, fingerprint: string) {
  const row = await _readLedger(db, code, batch, date).catch(() => null)
  if (!row) return null
  if (row.fingerprint !== fingerprint) {
    return {
      _status: 409, code: 'import_intent_conflict', importBatchId: batch, date,
      error: '同じ取込IDで内容の異なる要求が届きました',
    }
  }
  if (!(await _ledgerTargetsAlive(db, code, batch, row))) return _ledgerStale(batch, date)
  const stamp = readStampResult(
    await historyStampStatement(db, code, { sessionId: row.session_id }).all(),
  )
  if (!stamp) return _ledgerStale(batch, date)
  return _replayResponse(row, { batch, date, stamp })
}

/** 台帳の行を、初回成功時と同じ応答へ戻す。 */
export function _replayResponse(
  row: ImportLedgerRow, { batch, date, stamp }: { batch: string, date: string, stamp: HistoryStamp | null },
) {
  return {
    ok: true,
    sessionId:  row.session_id,
    date,
    itemCount:  row.item_count,
    totalValue: row.total_value ?? null,
    importBatchId: batch,
    replaced:   row.replaced ?? 0,
    snapshotSaved: true,
    replay:     true,
    ...(stamp ?? { serverRevision: null, serverSavedAt: null }),
  }
}
