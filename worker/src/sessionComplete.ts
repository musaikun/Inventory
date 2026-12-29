// 棚卸・発注のセッションの完了（POST /store/:code/sessions/:id/complete）。storeHandler.js から移した（REF-001）。
// 経路とテストは storeHandler.js から今のまま読む
import { batchWithLog, _ledgerStmts } from './changeLog.js'
import type { LogActor } from './changeLog.js'
import { inventoryLineStatements } from './inventoryLines.js'
import { _canonicalStockSnapshot } from './snapshotCanonical.js'
import { sessionSnapshotStatement, completionClaimGuard, completionClaimExists, historyStampStatement, readStampResult } from './historyStore.js'
import { _orderWrite } from './orderStore.js'
import type { OrderWrite } from './orderStore.js'
import { _now } from './workerUtils.js'
import { MAX_LINES_PER_REQUEST } from './constants.js'
import { parseDate, parseCount, isValidDate, jsonByteLength } from './validate.js'
import { _debugErrors, _errDetail, _probeCompound, _tooLarge } from './storeLimits.js'
import { getField, spreadOf } from './unknownField.js'
import type { SessionRow, SessionCompletionRow } from './d1Rows.js'

// POST /store/:code/sessions/:id/complete
//
// **セッション種別ごとに完了契約が違う**（DATA-002 §1）。旧実装は種別を見ずに
// 「snapshot 必須」を全経路へ課しており、発注セッション（在庫入力を伴わない）は
// 完了できなかった。
//
// ## stock（棚卸）
//   要求: `{ inventory, prices, takenAt?, snapshot }`
//   - `snapshot` は必須。無ければ 400 `snapshot_required`。
//   - 保存する snapshot は **server が検証済み inventory rows から canonical 化**する。
//     `sessionId` / `date` / `type` / `items` / `itemCount` / `totalValue` は client 値を採らない。
//   - 明細と snapshot.items が食い違えば 400 `snapshot_mismatch`（何も書かない）。
//   - `inventory` が 0 件の完了は 400 `empty_inventory`。
//     明細も items も無い「完了」は、一覧に出るのに詳細が空という R-001 そのものになる。
//   - `sessions` / `inventory_lines` / `store_history` を1つの `db.batch` で書く。
//   - 応答: `{ ok, sessionId, type:'stock', itemCount, totalValue, snapshotSaved:true,
//              serverRevision, serverSavedAt }`
//
// ## order（発注確認）
//   要求: `{ itemCount }`
//   - `store_history` を **書かない**。発注の正本は `orders` / `order_lines` で、
//     App の完了一覧も `type==='order'` を除外している。架空の marker snapshot を
//     作ると、履歴・カレンダー・分析に発注が棚卸として現れる。
//   - `snapshot` や `inventory` を送ってきたら 400 `snapshot_not_allowed`。
//     「発注なのに棚卸の snapshot を作ってしまう」経路を API として塞ぐ。
//   - 一覧の `itemCount` は client 値（検証済み）。発注明細は `POST /orders` が
//     別経路・別タイミングで冪等に書くため、完了を order_lines の到着に依存させると
//     未送信キューが残っている間だけ完了できなくなる。詳細の正本は `orders` 側。
//   - 応答: `{ ok, sessionId, type:'order', itemCount, snapshotSaved:false }`
//
// ## 確定は1回だけ（DATA-002 再レビュー §3）
//   最初の1要求だけが completed を確定できる。確定内容は `session_completions`
//   （migration 0016）の claim 行に fingerprint として残る。
//   - まったく同じ intent の再送 → 保存済みの結果をそのまま返す
//   - 数量・単価・日付・明細・件数・合計が違う再送 → 409 `completion_intent_conflict`
//   fingerprint は **server が検証済みの値からだけ**作る。client 送信値は信用しない。
//
// 冪等性: どちらも同じ要求の再送で最終状態が変わらない。
// completed になった後の active 更新は `handleSessionUpdate` が 409 で拒否する。

export async function handleSessionComplete(
  db: D1Database, code: string, sessionId: string, body: unknown, { actor = null }: { actor?: LogActor | null } = {},
) {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }

  // 分割代入の既定値と同じく、無い（undefined）ときだけ {}。null は null のまま下の検証へ
  const rawInventory = getField(body, 'inventory')
  const rawPrices    = getField(body, 'prices')
  const inventory = rawInventory === undefined ? {} : rawInventory
  const prices    = rawPrices === undefined ? {} : rawPrices
  const takenAt   = getField(body, 'takenAt')
  const snapshot  = getField(body, 'snapshot')
  if (inventory == null || typeof inventory !== 'object' || Array.isArray(inventory)) {
    return { _status: 400, error: '在庫データの形式が不正です' }
  }
  const lines = spreadOf(inventory)
  if (Object.keys(lines).length > MAX_LINES_PER_REQUEST) {
    return { _status: 413, error: '品目数が多すぎます' }
  }

  const now   = _now()
  const today = now.slice(0, 10)

  // 棚卸日は **takenAt ひとつ**で決まる（DATA-002 再レビュー §2）。
  // `inventory_lines.taken_at` になり、分析・カレンダーの日付そのもの。
  const taken = parseDate(takenAt, today)
  if (taken === null) return { _status: 400, code: 'invalid_date', error: '棚卸日の形式が不正です' }

  const session = await db.prepare(
    'SELECT id, type, status FROM sessions WHERE id = ? AND shop_code = ? AND deleted_at IS NULL'
  ).bind(sessionId, code).first<Pick<SessionRow, 'id' | 'type' | 'status'>>()
  if (!session) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }

  const type = session.type === 'order' ? 'order' : 'stock'
  if (type === 'order') return _completeOrderSession(db, { code: code, sessionId: sessionId }, body, now, actor)

  // ── 以降 stock ──────────────────────────────────────────────────────────────
  if (snapshot == null) {
    return { _status: 400, code: 'snapshot_required', error: '棚卸の明細（スナップショット）がありません' }
  }
  if (typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return { _status: 400, code: 'invalid_snapshot', error: 'スナップショットの形式が不正です' }
  }

  // snapshot.date は canonical 日付（takenAt）と一致していなければならない。
  // 旧実装は両方を別々に受理していたため、`inventory_lines.taken_at = 08-09` と
  // `store_history.snapshot_date = 08-10` という分裂した記録を作れた。
  const snapDate = getField(snapshot, 'date')
  if (snapDate != null && snapDate !== '') {
    if (!isValidDate(snapDate)) {
      return { _status: 400, code: 'invalid_date', error: 'スナップショットの日付が不正です' }
    }
    if (snapDate !== taken) {
      return {
        _status: 400, code: 'snapshot_date_mismatch',
        error: '棚卸日とスナップショットの日付が一致しません',
      }
    }
  }

  const built = inventoryLineStatements(db, { sessionId, shopCode: code, takenAt: taken, inventory: lines, prices })
  // 数量・単価が業務契約に合わない場合は、何も書かずに 400 を返す（0 へ丸めない・DATA-001）。
  if (built.error) return built.error
  const { rows, itemCount, totalValue } = built

  // 明細が1件も無い完了は成立させない。sessions だけ completed になり、
  // inventory_lines も items も空の履歴が残る＝詳細が開けない棚卸そのもの。
  if (itemCount === 0) {
    return { _status: 400, code: 'empty_inventory', error: '棚卸の明細がありません' }
  }

  const canonical = _canonicalStockSnapshot({
    sessionId, date: taken, rows, totalValue, snapshot, now,
  })
  if (canonical.error) return canonical.error

  // server が検証・正規化した値だけから作る canonical intent の指紋。
  // **保存する canonical snapshot 全体**（volatile な鍵を除く）を含めるので、
  // `category` / `code` / `auditLog` など「明細以外だが保存される項目」を変えた再送も
  // 別 intent として 409 になる（server 旧内容・端末新内容の食い違いを作らない）。
  const fingerprint = await _completionFingerprint({
    type: 'stock', date: taken, itemCount, totalValue, rows, snapshot: canonical.snapshot,
  })

  // 既に確定済みなら、同じ intent の再送だけを冪等成功にする。
  const settled = await _settledCompletion(db, code, sessionId, fingerprint, {
    type: 'stock', requireHistory: true,
  })
  if (settled) return settled

  const claim = completionClaimGuard(fingerprint)

  // batch の先頭で claim を取る。PRIMARY KEY(shop_code, session_id) と
  // `status <> 'completed'` により、**この batch で確定できるのは1要求だけ**。
  // 以降の全文はこの claim 行の存在に従属するので、claim を取れなかった側は
  // 1行も書き込めない（時刻 marker と違い、同一ミリ秒でも区別できる）。
  const claimStatement = db.prepare(`
    INSERT INTO session_completions
      (shop_code, session_id, fingerprint, type, taken_at, item_count, total_value, completed_at)
    SELECT ?, ?, ?, 'stock', ?, ?, ?, ?
    WHERE EXISTS (
      SELECT 1 FROM sessions s
      WHERE s.id = ? AND s.shop_code = ? AND s.deleted_at IS NULL AND s.status <> 'completed'
    )
  `).bind(code, sessionId, fingerprint, taken, itemCount, totalValue, now, sessionId, code)

  const sessionUpdate = db.prepare(`
    UPDATE sessions
    SET status = 'completed', ended_at = ?, item_count = ?, total_value = ?, reopened_at = NULL
    WHERE id = ? AND shop_code = ? AND deleted_at IS NULL
      AND ${completionClaimExists(code, sessionId, fingerprint).sql}
  `).bind(now, itemCount, totalValue, sessionId, code,
          ...completionClaimExists(code, sessionId, fingerprint).binds)

  // 明細も claim に従属させる（JOIN 元の sessions 経由で相関）。
  const lineStatements = inventoryLineStatements(db, {
    sessionId, shopCode: code, takenAt: taken, inventory: lines, prices, claim,
  }).statements ?? []

  // 表示・分析用スナップショットも同じ batch に載せる（DATA-001 / 第2セッション）。
  // sessions を参照する INSERT ... SELECT なので snapshot だけが残ることはない。
  const snapStatement = sessionSnapshotStatement(db, { code: code, sessionId: sessionId }, canonical.snapshot, now, { claim })
  // revision の読み戻しも同じ batch。別要求の revision を自分の応答にしない。
  const stampStatement = historyStampStatement(db, code, { sessionId })

  let results: D1Result[]
  try {
    // 記録帳: 棚卸の完了と結果の指紋（REC-001 段2）。claim が取れたときだけ
    const ex = completionClaimExists(code, sessionId, fingerprint)
    const ledger = _ledgerStmts(db, code, actor, [{ target: 'session', targetId: sessionId, action: 'complete',
      changes: { type: [null, 'stock'], date: [null, taken], count: [null, itemCount], digest: [null, fingerprint] } }],
    { sql: `SELECT 1 WHERE ${ex.sql}`, binds: ex.binds })
    results = await batchWithLog(db, [claimStatement, sessionUpdate, ...lineStatements, snapStatement, stampStatement], ledger)
  } catch (e) {
    // 途中で落ちた場合、batch はトランザクションごと巻き戻る。
    // 完了扱いにせず、クライアントが再送できる形で返す。
    console.error('[storeHandler] session complete batch failed:', code, sessionId, getField(e, 'message') ?? e)
    // 検証環境では batch の構成も添える。エラー文面だけでは、どの文が大きすぎるのか
    // （明細のまとめ方なのか、別の文なのか）が切り分けられない。
    // **文を実行し直さない** — 再実行すると一部だけ適用される危険がある。
    const shape = _debugErrors
      ? ` | stmts=${1 + 1 + lineStatements.length + 2} lines=${lineStatements.length}`
        + ` items=${itemCount} inv=${Object.keys(lines).length}`
        + ` snapKB=${Math.round(jsonByteLength(canonical.snapshot) / 1024)}`
      : ''
    // compound SELECT の上限に当たった場合だけ、実D1の数え方を測って添える。
    // 明細は 19 項ずつに切ってあるので、これが出る時点で前提が違っている。
    const probe = _debugErrors && /compound/i.test(String(getField(e, 'message') ?? ''))
      ? ` | ${await _probeCompound(db)}`
      : ''
    return {
      _status: 503, code: 'complete_failed', retryable: true,
      error: '完了を保存できませんでした',
      detail: _debugErrors ? `${_errDetail(e)}${shape}${probe}` : undefined,
    }
  }

  // claim を取れなかった = 直前に別要求が確定した / 既に completed だった /
  // セッションが消えた（他店舗のものになった）。
  // 明細も snapshot も claim 条件で 0 行なので、部分的に書かれた状態にはならない。
  if (results?.[0]?.meta?.changes !== 1) {
    const raced = await _settledCompletion(db, code, sessionId, fingerprint, {
      type: 'stock', requireHistory: true,
    })
    if (raced) return raced
    return await _claimFailureReason(db, code, sessionId)
  }

  // UPDATE が 0 行 = claim 直後にセッションが消えた/他店舗のものになった。
  if (results?.[1]?.meta?.changes !== 1) {
    return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  }

  // 読み戻しは本体の最後の文（記録帳の文は後ろに付く）
  const stamp = readStampResult(results[3 + lineStatements.length])
  if (!stamp) {
    console.error('[storeHandler] complete revision missing after write:', code, sessionId)
    return {
      _status: 503, code: 'complete_failed', retryable: true,
      error: '完了を確認できませんでした',
      // batch は通ったのに履歴の revision が読めない = snapshot 行が書かれていない
      detail: _debugErrors ? 'snapshot row missing after batch' : undefined,
    }
  }

  return {
    ok: true, sessionId, type: 'stock', date: taken, itemCount, totalValue,
    snapshotSaved: true, ...stamp,
  }
}

/**
 * fingerprint から**意図的に除外する** canonical snapshot の鍵。
 *
 * ここに挙げた項目だけは「違っていても同じ intent」とみなす。理由が無いものは足さない。
 *
 * - `savedAt`: server 時刻。要求のたびに必ず変わるため、含めると再送が常に別 intent になる。
 * - `activeMs`: 端末の計測時間。完了に失敗して同じ画面から再試行すると増えるため、
 *   含めると正当な再送が 409 になる。表示用の参考値で、棚卸の記録内容そのものではない。
 *
 * これ以外（`items` の全列 = 数量・単位・単価・小計に加え `code` / `flagged` / `category` /
 * `lotSize` / `prevMonth` / `tagA` / `tagB`、および `entryLog` / `auditLog` / `participants` /
 * `flaggedItems` / `axisNames` / `locked` / `itemCount` / `totalValue` / `date` / `sessionId` /
 * `type`）は**すべて fingerprint に含める**。保存対象なのに指紋から漏れていると、
 * その項目だけを変えた再送が「同じ intent」として replay 成功になり、
 * **サーバーは旧内容・端末は新内容**という食い違いを作る。
 */
const FINGERPRINT_EXCLUDED_SNAPSHOT_KEYS: readonly string[] = ['savedAt', 'activeMs']

/** 指紋に入れる明細の1行（発注は単価・小計を持たない） */
interface FingerprintRow { item: string, qty: number, unit: string | null, price: number | null, value: number | null }

/**
 * canonical intent の指紋。**server が検証・正規化した値だけ**から作る。
 *
 * client が送る fingerprint は受け取らない（改ざんで別内容の上書きが通ってしまう）。
 * stock では「保存する canonical snapshot そのもの」から上記の除外鍵を落としたものを使うため、
 * 保存対象が増えても指紋の対象が自動的に追随する。
 */
async function _completionFingerprint(
  { type, date, itemCount, totalValue, rows = [], snapshot = null }:
  { type: 'stock' | 'order', date: string | null, itemCount: number, totalValue: number | null,
    rows?: readonly FingerprintRow[], snapshot?: Record<string, unknown> | null },
): Promise<string> {
  // canonical snapshot は server が固定の鍵順で組み立てるので、JSON 化は決定的。
  const stable = snapshot == null ? null : Object.fromEntries(
    Object.entries(snapshot).filter(([k]) => !FINGERPRINT_EXCLUDED_SNAPSHOT_KEYS.includes(k)),
  )
  const canonical = JSON.stringify({
    type, date, itemCount, totalValue: totalValue ?? null,
    rows: rows.map(r => [r.item, r.qty, r.unit ?? '', r.price, r.value]),
    snapshot: stable,
  })
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/**
 * claim を取れなかった原因を、実際の状態から確定させる。
 * セッションが消えていれば 404、それ以外は別内容での確定済みとして 409。
 */
async function _claimFailureReason(db: D1Database, code: string, sessionId: string) {
  const row = await db.prepare(
    'SELECT status FROM sessions WHERE id = ? AND shop_code = ? AND deleted_at IS NULL'
  ).bind(sessionId, code).first<Pick<SessionRow, 'status'>>()
  if (!row) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  return _completionConflict(sessionId)
}

function _completionConflict(sessionId: string, reason = 'different_payload') {
  return {
    _status: 409, code: 'completion_intent_conflict', reason, sessionId, retryable: false,
    error: 'この棚卸は別の内容で完了済みです',
  }
}

/**
 * 確定済み completion があるかを見て、再送の扱いを決める。
 *
 * @returns 応答オブジェクト（返すべき場合）／ null（新規確定へ進んでよい場合）
 */
async function _settledCompletion(
  db: D1Database, code: string, sessionId: string, fingerprint: string,
  { type, requireHistory }: { type: 'stock' | 'order', requireHistory: boolean },
) {
  const claim = await db.prepare(`
    SELECT fingerprint, type, taken_at, item_count, total_value
    FROM session_completions WHERE shop_code = ? AND session_id = ?
  `).bind(code, sessionId).first<Pick<SessionCompletionRow, 'fingerprint' | 'type' | 'taken_at' | 'item_count' | 'total_value'>>()

  if (!claim) {
    // claim が無いのに completed = **0016 適用前に完了したセッション**。
    // 当時の要求と同一かを判定する材料が無いため、推測で fingerprint を作らず
    // fail-closed にする（保存済みデータは無傷。詳細APIで内容を確認できる）。
    const row = await db.prepare('SELECT status FROM sessions WHERE id = ? AND shop_code = ?')
      .bind(sessionId, code).first<Pick<SessionRow, 'status'>>()
    if (row?.status === 'completed') return _completionConflict(sessionId, 'already_completed')
    return null
  }

  if (claim.fingerprint !== fingerprint) return _completionConflict(sessionId)

  if (type === 'order') {
    return {
      ok: true, sessionId, type: 'order', itemCount: claim.item_count,
      snapshotSaved: false, replay: true,
    }
  }

  // stale claim を「保存済み」と答えない（DATA-002 再レビュー §5）。
  // session が消えている / snapshot が消えている場合、replay を成功にすると
  // client は存在しない記録を保存済みとして扱う。
  const stamp = requireHistory
    ? readStampResult(await historyStampStatement(db, code, { sessionId }).all())
    : null
  if (requireHistory && !stamp) {
    console.error('[storeHandler] stale completion claim (history missing):', code, sessionId)
    return {
      _status: 409, code: 'completion_record_missing', sessionId, retryable: false,
      error: 'この棚卸の記録が見つかりません。セッションを削除してからやり直してください',
    }
  }

  return {
    ok: true, sessionId, type: 'stock', date: claim.taken_at,
    itemCount: claim.item_count, totalValue: claim.total_value ?? null,
    snapshotSaved: true, replay: true, ...(stamp ?? {}),
  }
}

/**
 * 発注セッションの完了。`store_history` も `inventory_lines` も書かない。
 * 確定は claim（migration 0016）が持ち、同じ `itemCount` の再送だけを冪等成功にする。
 */
async function _completeOrderSession(
  db: D1Database, { code, sessionId }: { code: string, sessionId: string }, body: unknown, now: string, actor: LogActor | null = null,
) {
  const inventory = getField(body, 'inventory')
  const snapshot  = getField(body, 'snapshot')
  const rawCount  = getField(body, 'itemCount')
  if (snapshot != null) {
    return {
      _status: 400, code: 'snapshot_not_allowed',
      error: '発注セッションに棚卸のスナップショットは保存できません',
    }
  }
  if (inventory != null && typeof inventory === 'object' && Object.keys(inventory).length > 0) {
    return {
      _status: 400, code: 'snapshot_not_allowed',
      error: '発注セッションに棚卸の明細は保存できません',
    }
  }

  const parsed = parseCount(rawCount, MAX_LINES_PER_REQUEST)
  if (parsed === undefined) return { _status: 400, code: 'invalid_count', error: '品目数が不正です' }
  const itemCount = parsed ?? 0

  // 発注の記録（orders / order_lines）を**完了と同じトランザクション**で確定する（User報告 2026-09-30）。
  // 以前は入力のたびの保存（POST /orders）だけに頼り、完了はセッションの状態しか書かなかった。
  // 保存が届かないまま完了すると「完了した発注」なのに記録が無い（本番で9件中8件）状態が残った。
  // order を持たない要求（旧版の端末）はこれまでどおりセッションだけを完了する。
  let orderWrite: Extract<OrderWrite, { orderId: string }> | null = null
  const order = getField(body, 'order')
  if (order != null) {
    if (typeof order !== 'object' || Array.isArray(order)) {
      return { _status: 400, code: 'invalid_order', error: '発注の記録の形式が不正です' }
    }
    const orderLines = getField(order, 'lines')
    if (Array.isArray(orderLines) && orderLines.length > 0) {
      const written = await _orderWrite(db, code, { ...spreadOf(order), sessionId }, now)
      if ('error' in written) return written.error
      orderWrite = written
    }
  }

  const fingerprint = await _completionFingerprint({
    type: 'order', date: null, itemCount, totalValue: null,
    rows: orderWrite ? orderWrite.lines.map(l => ({ item: l.item, qty: l.qty, unit: l.unit, price: null, value: null })) : [],
  })

  const settled = await _settledCompletion(db, code, sessionId, fingerprint, {
    type: 'order', requireHistory: false,
  })
  if (settled) return settled

  const claimExists = completionClaimExists(code, sessionId, fingerprint)

  let results: D1Result[]
  try {
    results = await batchWithLog(db, [
      db.prepare(`
        INSERT INTO session_completions
          (shop_code, session_id, fingerprint, type, taken_at, item_count, total_value, completed_at)
        SELECT ?, ?, ?, 'order', NULL, ?, NULL, ?
        WHERE EXISTS (
          SELECT 1 FROM sessions s
          WHERE s.id = ? AND s.shop_code = ? AND s.deleted_at IS NULL AND s.status <> 'completed'
        )
      `).bind(code, sessionId, fingerprint, itemCount, now, sessionId, code),
      db.prepare(`
        UPDATE sessions SET status = 'completed', ended_at = ?, item_count = ?
        WHERE id = ? AND shop_code = ? AND deleted_at IS NULL AND ${claimExists.sql}
      `).bind(now, itemCount, sessionId, code, ...claimExists.binds),
      // 失敗すれば batch ごと巻き戻る＝「完了したのに記録が無い」を作らない
      ...(orderWrite ? orderWrite.statements : []),
    ],
    // 記録帳: 発注の完了と中身の指紋（REC-001 段2）。claim が取れたときだけ
    _ledgerStmts(db, code, actor, [{ target: 'session', targetId: sessionId, action: 'complete',
      changes: { type: [null, 'order'], count: [null, itemCount], digest: [null, fingerprint] } }],
    { sql: `SELECT 1 WHERE ${claimExists.sql}`, binds: claimExists.binds }))
  } catch (e) {
    console.error('[storeHandler] order session complete failed:', code, sessionId, getField(e, 'message') ?? e)
    return { _status: 503, code: 'complete_failed', retryable: true, error: '完了を保存できませんでした' }
  }

  if (results?.[0]?.meta?.changes !== 1) {
    const raced = await _settledCompletion(db, code, sessionId, fingerprint, {
      type: 'order', requireHistory: false,
    })
    if (raced) return raced
    return await _claimFailureReason(db, code, sessionId)
  }
  if (results?.[1]?.meta?.changes !== 1) {
    return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  }

  return {
    ok: true, sessionId, type: 'order', itemCount, snapshotSaved: false,
    orderSaved: !!orderWrite && results?.[2]?.meta?.changes === 1,
    orderId: orderWrite?.orderId ?? null,
  }
}
