/**
 * 過去棚卸の取込（IMPORT-001）。
 *
 * 設計の要点:
 *   - 取込で作るのは**通常と同じ session**。日付キーの別世界を作らない（0012 の identity を使う）。
 *     カレンダー・一覧・詳細は取込ぶんも同じ sessionId で引ける。
 *   - 1リクエスト = 1日ぶん。複数日は client が同じ importBatchId で繰り返し呼ぶ。
 *     こうしないと statement 数が日数×品目数で膨らみ、D1 の 1 invocation 上限を超える。
 *   - session / inventory_lines / store_history を1つの db.batch（=1トランザクション）で書く。
 *     途中まで入った状態を作らない（DATA-001 と同じ契約）。
 *   - 冪等: sessionId は (shop_code, importBatchId, date) から決まる決定的UUID。
 *     応答を取りこぼした client が同じ要求を送り直しても、同じ行を貼り直すだけで増えない。
 *     並行に2本届いても同じ id へ収束し、DB側の一意インデックス（0014）が最後の砦になる。
 *   - snapshot は **server 側で検証済み行から組み立てる**。client の不完全な snapshot を
 *     そのまま保存すると、items の無い履歴（＝詳細が開けない記録）を作れてしまう。
 *   - 取消は import_batch_id でだけ対象を絞る。通常の棚卸（import_batch_id IS NULL）と
 *     別バッチには触れない。
 *   - 同じ日に既存 session があっても勝手に消さない。client が明示指定し、かつ
 *     「同じ店舗・同じ日付・completed・stock」を満たす session だけを削除する。
 */

import { itemIdMapJson, itemIdFromMapSql } from './itemId.js'
import { MAX_LINES_PER_REQUEST, MAX_REPLACE_SESSIONS, INVENTORY_ROWS_PER_STATEMENT } from './constants.js'
import { isValidDate, parseClientId, chunk, valueRows } from './validate.js'
import { sessionSnapshotStatement, historyStampStatement, readStampResult } from './storeHandler.js'
import { logStatements } from './changeLog.js'
import type { LogActor } from './changeLog.js'
import { getField } from './unknownField.js'
import type { SessionRow } from './d1Rows.js'
import { _now, parseBatchId, _tooLarge, importSessionId, _buildRows, _canonicalSnapshot, type ImportRow } from './pastImportRows.js'
import type { SqlGuard } from './historyStore.js'
import {
  _validateReplaceTargets, _replaceDenied, _replaceGuardSql, _fingerprint, _readLedger, _ledgerExists, _ledgerClaimGuard,
  _ledgerTargetsAlive, _ledgerStale, _resolveRacedLedger, _replayResponse,
} from './pastImportLedger.js'
export { parseBatchId, importSessionId } from './pastImportRows.js'

/**
 * POST /store/:code/imports/:batchId/sessions
 * body: { date, items[], replaceSessionIds?[] }
 *
 * @returns { ok, sessionId, date, itemCount, totalValue, importBatchId, replaced,
 *            snapshotSaved, serverRevision, serverSavedAt }
 */
type Fail = { _status: number, code?: string, error: string }

/** 日付・明細・上書き対象・snapshot の形。合えば上書き対象の ID（重なりを除く） */
function _checkRequest(date: unknown, items: unknown, replaceSessionIds: unknown, snapshot: unknown): Fail | { date: string, items: unknown[], replaceIds: string[] } {
  if (!isValidDate(date)) {
    return { _status: 400, code: 'invalid_date', error: '日付の形式が不正です' }
  }
  if (!Array.isArray(items)) {
    return { _status: 400, code: 'invalid_items', error: '明細の形式が不正です' }
  }
  if (items.length > MAX_LINES_PER_REQUEST) {
    return { _status: 413, code: 'too_many_lines', error: '品目数が多すぎます' }
  }
  if (!Array.isArray(replaceSessionIds) || replaceSessionIds.length > MAX_REPLACE_SESSIONS) {
    return { _status: 400, code: 'invalid_replace', error: '上書き対象の指定が不正です' }
  }
  const replaceList: readonly unknown[] = replaceSessionIds
  const replaceIds: string[] = []
  for (const id of replaceList) {
    const parsed = parseClientId(id)
    if (!parsed) return { _status: 400, code: 'invalid_replace', error: '上書き対象の指定が不正です' }
    if (!replaceIds.includes(parsed)) replaceIds.push(parsed)
  }
  // snapshot は受け取っても保存しない（server 側で組み立てる）。
  // 形だけは従来どおり検証して、client の思い違いを黙って通さない。
  if (snapshot != null && (typeof snapshot !== 'object' || Array.isArray(snapshot))) {
    return { _status: 400, code: 'invalid_snapshot', error: 'スナップショットの形式が不正です' }
  }

  return { date, items, replaceIds }
}

/** 取込の要求を読む。合えば日付・検証済みの行・合計・上書き対象 */
function _parseImport(body: unknown): Fail | { date: string, rows: ImportRow[], totalValue: number | null, replaceIds: string[] } {
  // 分割代入の既定値と同じく、無い（undefined）ときだけ []
  const rawReplace = getField(body, 'replaceSessionIds')
  const req = _checkRequest(getField(body, 'date'), getField(body, 'items'), rawReplace === undefined ? [] : rawReplace, getField(body, 'snapshot'))
  if ('error' in req) return req
  const built = _buildRows(req.items)
  if (built.error) return built.error
  const { rows, totalValue } = built
  if (rows.length === 0) {
    return { _status: 400, code: 'no_lines', error: '取り込める明細がありません' }
  }
  return { date: req.date, rows, totalValue, replaceIds: req.replaceIds }
}

interface ImportCtx { code: string, batch: string, date: string, now: string, fingerprint: string }

/** 台帳にある要求なら、前回と同じ結果か断る応答。無ければ null */
async function _replayKnown(db: D1Database, { code, batch, date, fingerprint }: ImportCtx) {
  // ── 応答喪失からの再送を、内容の違う要求と区別する（§2 / migration 0015）────
  // 同じ (店舗, バッチ, 対象日) の要求が台帳にあるなら、
  //   指紋一致 → 前回と同じ結果をそのまま返す（置換対象が既に消えていても 409 にしない）
  //   指紋相違 → 別の意図なので 409。既存の取込を黙って書き換えない
  const ledger = await _readLedger(db, code, batch, date)
  if (!ledger) return null
  if (ledger.fingerprint !== fingerprint) {
    return {
      _status: 409, code: 'import_intent_conflict', importBatchId: batch, date,
      error: '同じ取込IDで内容の異なる要求が届きました',
    }
  }
  // 台帳が指す session / store_history が実在する場合だけ replay 成功にする（§5）。
  if (!(await _ledgerTargetsAlive(db, code, batch, ledger))) return _ledgerStale(batch, date)
  const stamp = readStampResult(
    await historyStampStatement(db, code, { sessionId: ledger.session_id }).all(),
  )
  if (!stamp) return _ledgerStale(batch, date)
  return _replayResponse(ledger, { batch, date, stamp })
}

/** 同じバッチ・同じ日付の取込が台帳なしで既にあるか（あれば断る応答） */
async function _legacyExisting(db: D1Database, { code, batch, date, fingerprint }: ImportCtx) {
  // 冪等: 同じバッチ・同じ日付のセッションが既にあれば、それを貼り直す（増やさない）。
  // 見つからない場合は決定的IDを使うので、SELECT と INSERT の間に別リクエストが
  // 割り込んでも同じ行へ収束する。
  const existing = await db.prepare(`
    SELECT id FROM sessions
    WHERE shop_code = ? AND import_batch_id = ? AND date(started_at) = ?
    ORDER BY started_at LIMIT 1
  `).bind(code, batch, date).first<Pick<SessionRow, 'id'>>()

  // 台帳を持たない既存取込（0015 適用前に旧Workerが書いたもの、または台帳だけを
  // 消したもの）は、**別内容で黙って上書きさせない**。
  //
  // 台帳が無いと「前回と同じ要求か」を判定する材料が無く、明細から fingerprint を
  // 再計算しても当時の要求と同一である保証がない。推測で replay 成功にすると
  // 取り込み済みの内容を黙って差し替えることになるため、fail-closed にする。
  // 取り込み直したい場合は `DELETE /imports/:batchId` で明示的に取り消してもらう。
  if (existing) {
    // 並行して届いた同一要求が、この SELECT の直前に台帳を確定させた可能性がある。
    // その場合は legacy ではなく通常の replay / conflict として扱う。
    const raced = await _resolveRacedLedger(db, code, batch, date, fingerprint)
    if (raced) return raced
    return {
      _status: 409, code: 'legacy_import_unverified', importBatchId: batch, date, retryable: false,
      sessionId: existing.id,
      error: 'この取込は記録が無いため上書きできません。取込を取り消してからやり直してください',
    }
  }

  return null
}

interface ImportWrite extends ImportCtx { sessionId: string, rows: ImportRow[], totalValue: number | null, replaceIds: string[] }

/** 2)〜4) セッション本体・明細・スナップショット。すべて claim に従属する */
function _bodyStatements(db: D1Database, w: ImportWrite, claim: SqlGuard, sClaim: SqlGuard): D1PreparedStatement[] {
  const { code, batch, date, now, sessionId, rows, totalValue } = w
  const startedAt = `${date}T00:00:00.000Z`
  const statements: D1PreparedStatement[] = []
  // 2) セッション本体（完了済みとして作る）。再送では同じ行を上書きする。
  //    upsert に WHERE を付けて、万一 id が別店舗のものと衝突した場合に
  //    他店の session を書き換えないようにする（orders / movements と同じ形）。
  statements.push(db.prepare(`
    INSERT INTO sessions (id, shop_code, started_at, ended_at, status, item_count, total_value, type, import_batch_id)
    SELECT ?, ?, ?, ?, 'completed', ?, ?, 'stock', ?
    WHERE ${claim.sql}
    ON CONFLICT(id) DO UPDATE SET
      ended_at = excluded.ended_at, status = 'completed',
      item_count = excluded.item_count, total_value = excluded.total_value,
      import_batch_id = excluded.import_batch_id
    WHERE sessions.shop_code = excluded.shop_code
  `).bind(sessionId, code, startedAt, now, rows.length, totalValue, batch, ...claim.binds))

  // 3) 明細。再取込で品目が減った場合に前回ぶんを残さないよう、先に消してから入れ直す。
  statements.push(db.prepare(`
    DELETE FROM inventory_lines WHERE session_id = ? AND shop_code = ? AND ${claim.sql}
  `).bind(sessionId, code, ...claim.binds))

  for (const group of chunk(rows, INVENTORY_ROWS_PER_STATEMENT)) {
    const { sql: values, col } = valueRows(group.length, ['item', 'qty', 'unit', 'price', 'value'])
    const binds: unknown[] = [date, itemIdMapJson(group, code)]
    for (const r of group) binds.push(r.item, r.qty, r.unit, r.price, r.value)
    binds.push(sessionId, code, ...sClaim.binds)

    statements.push(db.prepare(`
      INSERT INTO inventory_lines
        (session_id, shop_code, taken_at, item_id, item_name, category, qty, unit, unit_price, line_value)
      SELECT s.id, s.shop_code, ?, ${itemIdFromMapSql(col.item)}, ${col.item}, NULL, ${col.qty}, ${col.unit}, ${col.price}, ${col.value}
      FROM sessions s, (VALUES ${values}) v
      WHERE s.id = ? AND s.shop_code = ? AND ${sClaim.sql}
    `).bind(...binds))
  }

  // 4) 表示・分析用スナップショット。server が組み立てた canonical 版だけを保存する。
  //    sessions を参照する INSERT ... SELECT なので、2) が行を作れなかった場合に
  //    snapshot だけが残ることはない。claim にも従属させる。
  statements.push(sessionSnapshotStatement(db, { code: code, sessionId: sessionId }, _canonicalSnapshot({ sessionId, date, rows, totalValue, batch, now }), now, { claim: sClaim }))

  return statements
}

/** 5) 上書きを選んだセッションを消す文と、その記録 */
function _replaceStatements(db: D1Database, w: ImportWrite, claim: SqlGuard, actor: LogActor | null): D1PreparedStatement[] {
  const { code, batch, date, now, sessionId, replaceIds } = w
  const statements: D1PreparedStatement[] = []
  // 5) ユーザーが明示的に「上書き」を選んだセッションだけを消す。
  //    件数によらず**5文**へ集約する。1件5文だと50件で250文になり、D1 の
  //    「Queries per Worker invocation」（Free 50）を1リクエストで超える。
  //    shop_code で必ず絞るので、他店舗のIDを渡されても何も消えない。
  //
  //    消すのは「そのセッションに属するもの全部」。旧実装は
  //    inventory_lines / store_history / sessions の3種類しか消しておらず、
  //      - 通常棚卸を置換 → 旧 session_completions が孤児として残る
  //      - 取込済みを別batchで置換 → 旧 import_batch_requests が残り、
  //        旧バッチの再送が `import_record_missing` になる
  //    という stale 状態を**通常操作で**作っていた（DATA-002 再レビュー HIGH）。
  //
  //    順序: session 本体より**先に**関連 claim・台帳を消す。
  //    新しい取込の台帳行は `session_id` が新セッション（= replaceIds に含まれない。
  //    self_replace を上で弾いている）なので、この DELETE の対象にならない。
  //
  //    claim に従属させるので、削除も**勝者のトランザクションだけ**で起きる。
  //    preflight の後・batch の直前に対象が active へ戻った場合は 1) の件数 guard が
  //    false になり、台帳も含めて全文が 0 行になる（一部だけ削除された状態を作らない）。
  if (replaceIds.length > 0) {
    const ph = replaceIds.map(() => '?').join(',')
    statements.push(
      db.prepare(`DELETE FROM inventory_lines       WHERE shop_code = ? AND session_id IN (${ph}) AND ${claim.sql}`)
        .bind(code, ...replaceIds, ...claim.binds),
      db.prepare(`DELETE FROM store_history         WHERE shop_code = ? AND session_id IN (${ph}) AND ${claim.sql}`)
        .bind(code, ...replaceIds, ...claim.binds),
      db.prepare(`DELETE FROM session_completions   WHERE shop_code = ? AND session_id IN (${ph}) AND ${claim.sql}`)
        .bind(code, ...replaceIds, ...claim.binds),
      // 操作ログ（誰が・いつ・いくつ入れたか）は消さない（REC-003）。上書きは結果の差し替えで、入力の記録は残す。
      // 完了した棚卸の操作ログの削除は migration 0052 のトリガーでも止まる
      db.prepare(`DELETE FROM import_batch_requests WHERE shop_code = ? AND session_id IN (${ph}) AND ${claim.sql}`)
        .bind(code, ...replaceIds, ...claim.binds),
      db.prepare(`DELETE FROM sessions              WHERE shop_code = ? AND id IN (${ph}) AND ${claim.sql}`)
        .bind(code, ...replaceIds, ...claim.binds),
    )
    // 記録帳: 取込で上書きした棚卸（REC-003）。この要求が勝ったときだけ（claim に従う）
    if (actor) {
      statements.push(...logStatements(db, code, actor, replaceIds.map(id => ({
        target: 'session', targetId: id, action: 'replace',
        changes: { type: [null, 'stock'], date: [null, date], _by: sessionId, _batch: batch },
      })), { nowIso: now, guard: { sql: `SELECT 1 WHERE ${claim.sql}`, binds: claim.binds } }))
    }
  }

  return statements
}

/** batch の結果を読む。claim が取れていない・session が書けていないなら断る応答 */
async function _checkResults(db: D1Database, ctx: ImportCtx, results: D1Result[], idx: { ledger: number, session: number }) {
  const { code, batch, date, fingerprint } = ctx
  const ledgerStmtIndex = idx.ledger, sessionStmtIndex = idx.session
  // 台帳の claim を取れていなければ、session も明細も snapshot も削除も 0 行。
  if (results?.[ledgerStmtIndex]?.meta?.changes !== 1) {
    // claim を取れない正当な理由がもう1つある: **並行して届いた同一要求が先に確定した**場合。
    // 相手の台帳が残っているので、指紋が一致すれば同じ成功を返す（重複を作らない）。
    const raced = await _resolveRacedLedger(db, code, batch, date, fingerprint)
    if (raced) return raced
    // それ以外は、preflight の後に上書き対象が変わった（active へ戻った・別日になった等）。
    // 何も書いていないので、client が状況を出せる形で返す。
    return {
      _status: 409, code: 'replace_not_allowed', reason: 'target_changed',
      error: '上書き対象の棚卸が変更されたため、取込を中止しました',
    }
  }

  // claim は取れたのに session が書けていない = id が別店舗のものと衝突している。
  if (results?.[sessionStmtIndex]?.meta?.changes !== 1) {
    return { _status: 409, code: 'import_conflict', error: '取込を保存できませんでした' }
  }

  return null
}

/**
 * POST /store/:code/imports/:batchId/sessions
 * body: { date, items[], replaceSessionIds?[] }
 *
 * @returns { ok, sessionId, date, itemCount, totalValue, importBatchId, replaced,
 *            snapshotSaved, serverRevision, serverSavedAt }
 */
export async function handlePastImportCreate(
  db: D1Database, code: string, batchId: unknown, body: unknown, { actor = null }: { actor?: LogActor | null } = {},
) {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }

  const batch = parseBatchId(batchId)
  if (!batch) return { _status: 400, code: 'invalid_batch', error: '取込IDが不正です' }
  const req = _parseImport(body)
  if ('error' in req) return req
  const { date, rows, totalValue, replaceIds } = req

  const now = _now()
  const fingerprint = await _fingerprint({ date, rows, replaceIds })
  const ctx: ImportCtx = { code, batch, date, now, fingerprint }
  const replay = await _replayKnown(db, ctx)
  if (replay) return replay

  // preflight。理由つきの 409 を返すためのもので、削除権限の根拠にはしない（§3）。
  const replaceCheck = await _validateReplaceTargets(db, code, replaceIds, date)
  if (replaceCheck.error) return replaceCheck.error
  const legacy = await _legacyExisting(db, ctx)
  if (legacy) return legacy

  const sessionId = await importSessionId(code, batch, date)

  // 取込先そのものを上書き対象に指定させない。指定を許すと、下の 1) で作った
  // セッションを 2) の DELETE が消し、明細と snapshot だけが宙に浮く。
  // 同じバッチ・同じ日付への再取込は upsert が担うので、指定する必要も無い。
  if (replaceIds.includes(sessionId)) {
    return _replaceDenied(sessionId, 'self_replace', '取込先のセッションは上書き対象に指定できません')
  }

  // 上書きを許可する唯一の条件（件数 guard）。**台帳 INSERT の1文だけ**が評価する。
  const guard  = _replaceGuardSql(code, replaceIds, date)
  // 「この要求が勝者である」claim 条件。台帳 INSERT 以降の全文がこれに従属する。
  const claim  = _ledgerExists(code, batch, date, fingerprint)
  const sClaim = _ledgerClaimGuard(fingerprint)
  const w: ImportWrite = { ...ctx, sessionId, rows, totalValue, replaceIds }

  const statements: D1PreparedStatement[] = []

  // ── batch 内の順序と従属関係が契約の本体 ────────────────────────────────────
  // 1) 台帳へ claim を立てる。件数 guard を評価するのはここだけ。
  //    PRIMARY KEY(shop_code, batch_id, import_date) により、**1トランザクションで
  //    claim を取れるのは1要求だけ**。時刻ではなく server 生成 fingerprint を持つので、
  //    同一ミリ秒の別要求とも区別できる（DATA-002 再レビュー §4）。
  // 2)〜6) はすべて「自分の fingerprint の台帳行が存在すること」に従属する。
  //    claim を取れなかった側は1行も書けない。
  //
  // 件数 guard は上書き対象を数えるため、対象を先に DELETE すると自分が false になる。
  // よって台帳 INSERT は削除より前に置く（順序は入れ替えられない）。
  const ledgerStmtIndex = statements.length
  statements.push(db.prepare(`
    INSERT INTO import_batch_requests
      (shop_code, batch_id, import_date, fingerprint, session_id, item_count, total_value, replaced, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
    WHERE ${guard.sql}
  `).bind(code, batch, date, fingerprint, sessionId, rows.length, totalValue, replaceIds.length, now,
          ...guard.binds))

  const sessionStmtIndex = statements.length
  statements.push(..._bodyStatements(db, w, claim, sClaim))
  statements.push(..._replaceStatements(db, w, claim, actor))

  // 6) revision の読み戻し。write と同じ batch に入れて、別要求の revision を
  //    自分の応答として返さない（§5）。
  const stampStmtIndex = statements.length
  statements.push(historyStampStatement(db, code, { sessionId }))

  let results: D1Result[]
  try {
    results = await db.batch(statements)
  } catch (e) {
    console.error('[pastImport] create batch failed:', code, batch, date, getField(e, 'message') ?? e)
    // 並行した同一要求に台帳を先取りされた場合はここへ来る。相手が確定させた
    // 結果を読み直し、同じ要求なら同じ成功を返す（重複は作らない）。
    const raced = await _resolveRacedLedger(db, code, batch, date, fingerprint)
    if (raced) return raced
    return { _status: 503, code: 'import_failed', retryable: true, error: '取込を保存できませんでした' }
  }
  const bad = await _checkResults(db, ctx, results, { ledger: ledgerStmtIndex, session: sessionStmtIndex })
  if (bad) return bad

  const stamp = readStampResult(results[stampStmtIndex])
  if (!stamp) {
    console.error('[pastImport] revision missing after write:', code, batch, date)
    return { _status: 503, code: 'import_failed', retryable: true, error: '取込を確認できませんでした' }
  }

  return {
    ok: true, sessionId, date,
    itemCount: rows.length, totalValue,
    importBatchId: batch,
    replaced: replaceIds.length,
    snapshotSaved: true,
    ...stamp,
  }
}

/**
 * DELETE /store/:code/imports/:batchId
 *
 * バッチで作ったセッション・明細・スナップショット・要求台帳だけを消す。
 * 通常の棚卸（import_batch_id IS NULL）と別バッチには触れない。
 * 2回目以降は removed:0 で成功する（冪等）。
 *
 * 台帳（migration 0015）も同じトランザクションで消す。残したままだと、
 * 取り消したバッチを同じ内容で取り込み直したときに「前回と同じ要求」と判定され、
 * 何も書かずに成功を返してしまう。
 */
export async function handlePastImportCancel(db: D1Database, code: string, batchId: unknown, { actor = null }: { actor?: LogActor | null } = {}) {
  const batch = parseBatchId(batchId)
  if (!batch) return { _status: 400, code: 'invalid_batch', error: '取込IDが不正です' }

  const target = 'SELECT id FROM sessions WHERE shop_code = ? AND import_batch_id = ?'

  // 対象の取得を**削除と同じ batch（=1トランザクション）の先頭**へ入れる
  // （DATA-002 再レビュー MEDIUM）。旧実装は batch の外で SELECT していたため、
  // SELECT と削除の間に同じバッチの取込が確定すると、実際には消したのに
  // `removed: 0` / `sessionIds: []` という誤った応答を返した。
  // 事前 SELECT が失敗した場合も `cancel_failed` の catch 対象外だった。
  //
  // D1 の batch は statement を順に実行し、結果配列も statement 順に返す（公式）。
  // 先頭の SELECT はこのトランザクション内の削除前の状態を見るので、
  // 応答の件数とIDは「実際に消した対象」と必ず一致する。
  let results: D1Result[]
  try {
    // 記録帳: 取込の取り消し（REC-003）。消す前に、消すものがあるときだけ足す
    const ledger = actor ? logStatements(db, code, actor, [{ target: 'import', targetId: batch, action: 'cancel', changes: {} }], { nowIso: _now(), guard: { sql: `${target} LIMIT 1`, binds: [code, batch] } }) : []
    results = await db.batch([
      db.prepare(target).bind(code, batch),
      ...ledger,
      db.prepare(`DELETE FROM inventory_lines       WHERE shop_code = ? AND session_id IN (${target})`)
        .bind(code, code, batch),
      db.prepare(`DELETE FROM store_history         WHERE shop_code = ? AND session_id IN (${target})`)
        .bind(code, code, batch),
      db.prepare(`DELETE FROM session_completions   WHERE shop_code = ? AND session_id IN (${target})`)
        .bind(code, code, batch),
      db.prepare(`DELETE FROM session_audit         WHERE shop_code = ? AND session_id IN (${target})`)
        .bind(code, code, batch),
      db.prepare('DELETE FROM sessions              WHERE shop_code = ? AND import_batch_id = ?').bind(code, batch),
      db.prepare('DELETE FROM import_batch_requests WHERE shop_code = ? AND batch_id = ?').bind(code, batch),
    ])
  } catch (e) {
    console.error('[pastImport] cancel batch failed:', code, batch, getField(e, 'message') ?? e)
    return { _status: 503, code: 'cancel_failed', retryable: true, error: '取込を取り消せませんでした' }
  }

  const ids = (results?.[0]?.results ?? []).map(r => getField(r, 'id'))
  return { ok: true, removed: ids.length, sessionIds: ids, importBatchId: batch }
}
