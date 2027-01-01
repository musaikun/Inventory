// 棚卸・発注のセッションの完了（POST /store/:code/sessions/:id/complete）。storeHandler.js から移した（REF-001）。
// 経路とテストは storeHandler.js から今のまま読む
import { batchWithLog, _ledgerStmts } from './changeLog.js'
import type { LogActor } from './changeLog.js'
import { inventoryLineStatements } from './inventoryLines.js'
import { _canonicalStockSnapshot } from './snapshotCanonical.js'
import { sessionSnapshotStatement, completionClaimGuard, completionClaimExists, historyStampStatement, readStampResult } from './historyStore.js'
import { _now } from './workerUtils.js'
import { _completionFingerprint, _claimFailureReason, _settledCompletion } from './completionClaim.js'
import { _completeOrderSession } from './sessionCompleteOrder.js'
import { MAX_LINES_PER_REQUEST } from './constants.js'
import { parseDate, isValidDate, jsonByteLength } from './validate.js'
import { _debugErrors, _errDetail, _probeCompound, _tooLarge } from './storeLimits.js'
import { getField, spreadOf } from './unknownField.js'
import type { SessionRow } from './d1Rows.js'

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

type Fail = { _status: number, code?: string, error: string }

/** 在庫（無ければ {}）と品目数の上限 */
function _stockLines(body: unknown): Fail | { lines: Record<string, unknown>, prices: unknown } {
  // 分割代入の既定値と同じく、無い（undefined）ときだけ {}。null は null のまま下の検証へ
  const rawInventory = getField(body, 'inventory')
  const rawPrices    = getField(body, 'prices')
  const inventory = rawInventory === undefined ? {} : rawInventory
  const prices    = rawPrices === undefined ? {} : rawPrices
  if (inventory == null || typeof inventory !== 'object' || Array.isArray(inventory)) {
    return { _status: 400, error: '在庫データの形式が不正です' }
  }
  const lines = spreadOf(inventory)
  if (Object.keys(lines).length > MAX_LINES_PER_REQUEST) {
    return { _status: 413, error: '品目数が多すぎます' }
  }
  return { lines, prices }
}

/** 棚卸の snapshot は必ず要り、その日付は棚卸日と同じ */
function _snapshotCheck(snapshot: unknown, taken: string): Fail | { snapshot: object } {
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

  return { snapshot }
}

interface StockWrite { code: string, sessionId: string, taken: string, now: string, fingerprint: string, itemCount: number, totalValue: number | null }

/** claim・セッションの更新（どちらも claim に従属する） */
function _claimStatements(db: D1Database, w: StockWrite): D1PreparedStatement[] {
  const { code, sessionId, taken, now, fingerprint, itemCount, totalValue } = w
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

  return [claimStatement, sessionUpdate]
}

/** batch が落ちたときの応答。検証環境では batch の構成を添える */
async function _batchFailed(db: D1Database, w: StockWrite, e: unknown, shapeOf: { lineStatements: number, inv: number, snapshot: unknown }) {
  const { code, sessionId, itemCount } = w
  // 途中で落ちた場合、batch はトランザクションごと巻き戻る。
  // 完了扱いにせず、クライアントが再送できる形で返す。
  console.error('[storeHandler] session complete batch failed:', code, sessionId, getField(e, 'message') ?? e)
  // 検証環境では batch の構成も添える。エラー文面だけでは、どの文が大きすぎるのか
  // （明細のまとめ方なのか、別の文なのか）が切り分けられない。
  // **文を実行し直さない** — 再実行すると一部だけ適用される危険がある。
  const shape = _debugErrors
    ? ` | stmts=${1 + 1 + shapeOf.lineStatements + 2} lines=${shapeOf.lineStatements}`
      + ` items=${itemCount} inv=${shapeOf.inv}`
      + ` snapKB=${Math.round(jsonByteLength(shapeOf.snapshot) / 1024)}`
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

/** batch の結果を読む。claim が取れていない・更新できていない・読み戻せないなら断る応答、通せば版（_written） */
async function _stockResult(db: D1Database, w: StockWrite, results: D1Result[], lineCount: number) {
  const { code, sessionId, fingerprint } = w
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
  const stamp = readStampResult(results[3 + lineCount])
  if (!stamp) {
    console.error('[storeHandler] complete revision missing after write:', code, sessionId)
    return {
      _status: 503, code: 'complete_failed', retryable: true,
      error: '完了を確認できませんでした',
      // batch は通ったのに履歴の revision が読めない = snapshot 行が書かれていない
      detail: _debugErrors ? 'snapshot row missing after batch' : undefined,
    }
  }

  return { _written: stamp }
}

export async function handleSessionComplete(
  db: D1Database, code: string, sessionId: string, body: unknown, { actor = null }: { actor?: LogActor | null } = {},
) {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }
  const parsed = _stockLines(body)
  if ('error' in parsed) return parsed
  const { lines, prices } = parsed

  const now   = _now()
  const today = now.slice(0, 10)

  // 棚卸日は **takenAt ひとつ**で決まる（DATA-002 再レビュー §2）。
  // `inventory_lines.taken_at` になり、分析・カレンダーの日付そのもの。
  const taken = parseDate(getField(body, 'takenAt'), today)
  if (taken === null) return { _status: 400, code: 'invalid_date', error: '棚卸日の形式が不正です' }

  const session = await db.prepare(
    'SELECT id, type, status FROM sessions WHERE id = ? AND shop_code = ? AND deleted_at IS NULL'
  ).bind(sessionId, code).first<Pick<SessionRow, 'id' | 'type' | 'status'>>()
  if (!session) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  if (session.type === 'order') return _completeOrderSession(db, { code: code, sessionId: sessionId }, body, now, actor)

  // ── 以降 stock ──────────────────────────────────────────────────────────────
  const snap = _snapshotCheck(getField(body, 'snapshot'), taken)
  if ('error' in snap) return snap
  const { snapshot } = snap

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
  const w: StockWrite = { code, sessionId, taken, now, fingerprint, itemCount, totalValue }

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
    results = await batchWithLog(db, [..._claimStatements(db, w), ...lineStatements, snapStatement, stampStatement], ledger)
  } catch (e) {
    return _batchFailed(db, w, e, { lineStatements: lineStatements.length, inv: Object.keys(lines).length, snapshot: canonical.snapshot })
  }
  const done = await _stockResult(db, w, results, lineStatements.length)
  if (!('_written' in done)) return done
  const stamp = done._written

  return {
    ok: true, sessionId, type: 'stock', date: taken, itemCount, totalValue,
    snapshotSaved: true, ...stamp,
  }
}
