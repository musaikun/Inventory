/**
 * 過去棚卸取込の計画と確定（IMPORT-001）。
 *
 * 以前の実装は window.confirm 1枚で、そのあと localStorage を日付キーで直接書き、
 * D1 へは投げっぱなしだった。そのため
 *   ・同じ日に通常の棚卸があると黙って上書きした
 *   ・サーバー保存の成否を見ずに「取り込みました」と表示した
 *   ・取り込んだものだけを取り消す手段が無かった
 *
 * ここでは「計画（何が起きるか）→ サーバー確定 → 端末反映」の順に分ける。
 * 計画は純粋関数で、確定は1日ずつサーバーの結果を確認しながら進める。
 */

import { newImportBatchId } from '../utils/importBatch.js'

/** 外から来た1行（解析結果・端末の履歴・サーバーの応答）。中身は読むときに絞る */
type Row = Record<string, unknown>
const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null
const field = (o: unknown, key: string): unknown => (isRow(o) ? o[key] : undefined)
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

// 同じ日に既存セッションがあるときの選択肢。既定は「別セッションとして追加」（非破壊）。
export const ON_CONFLICT_ADD     = 'add'      // 既存を残し、別セッションとして足す
export const ON_CONFLICT_REPLACE = 'replace'  // 既存を消して置き換える
export type ConflictResolution = typeof ON_CONFLICT_ADD | typeof ON_CONFLICT_REPLACE

/** parseResultSnapshots の1日ぶん */
export interface PastSnapshot {
  date: string
  items?: readonly unknown[] | null
}

/** 同じ日にもうある棚卸 */
export interface PlanCollision {
  sessionId: string | null
  source: 'import' | 'stocktake'
  itemCount: number
  importBatchId: string | null
}

export interface PlanDay {
  date: string
  items: Row[]
  itemCount: number
  totalValue: number | null
  collisions: PlanCollision[]
  resolution: ConflictResolution
}

export interface PastImportPlan {
  importBatchId: string
  days: PlanDay[]
  totals: { days: number; items: number; conflicts: number }
}

/**
 * 解析済みスナップショットと既存履歴から取込計画を組み立てる。
 *
 * @param snapshots          parseResultSnapshots の返り値 [{ date, items }]
 * @param opts.existing      既存スナップショット（useHistory.getSnapshots()）
 */
export function buildPastImportPlan(
  snapshots: readonly PastSnapshot[] | null | undefined,
  { existing = [], importBatchId }: { existing?: readonly unknown[]; importBatchId?: string } = {},
): PastImportPlan {
  if (!Array.isArray(snapshots) || snapshots.length === 0) {
    throw new Error('取り込める棚卸データがありません')
  }

  const byDate = new Map<unknown, Row[]>()
  for (const s of existing) {
    if (!isRow(s) || !s.date) continue
    const list = byDate.get(s.date) ?? []
    list.push(s)
    byDate.set(s.date, list)
  }

  const days = snapshots.map((snap): PlanDay => {
    const raw: readonly unknown[] = snap.items ?? []
    const items = raw.filter(isRow).filter(it => String(it.item ?? it.name ?? '').trim())
    let totalValue = 0
    let hasPrices  = false
    for (const it of items) {
      const qty   = Number(it.qty)
      const price = it.unitPrice ?? it.price
      if (Number.isFinite(qty) && price != null && price !== '' && Number.isFinite(Number(price))) {
        totalValue += Math.round(qty * Number(price))
        hasPrices = true
      }
    }

    const collisions = (byDate.get(snap.date) ?? []).map((s): PlanCollision => ({
      sessionId: str(s.sessionId) ?? null,
      source:    s.source === 'import' ? 'import' : 'stocktake',
      itemCount: Array.isArray(s.items) ? s.items.length : 0,
      importBatchId: str(s.importBatchId) ?? null,
    }))

    return {
      date:       snap.date,
      items,
      itemCount:  items.length,
      totalValue: hasPrices ? totalValue : null,
      collisions,
      // 既定は非破壊。上書きはユーザーが日付ごとに選んだときだけ。
      resolution: ON_CONFLICT_ADD,
    }
  })

  return {
    importBatchId: importBatchId ?? newImportBatchId(),
    days,
    totals: {
      days:       days.length,
      items:      days.reduce((n, d) => n + d.itemCount, 0),
      conflicts:  days.filter(d => d.collisions.length > 0).length,
    },
  }
}

/** 日付ごとの上書き／追加の選択を差し替えた計画を返す（計画は書き換えない） */
export function withResolution<P extends PastImportPlan>(plan: P, date: string, resolution: ConflictResolution): P {
  return {
    ...plan,
    days: plan.days.map(d => (d.date === date ? { ...d, resolution } : d)),
  }
}

// 失敗の種類。**応答が届かなかった日は「失敗」ではなく「結果不明」**として扱う。
// サーバー側では保存できている可能性があり、端末側から見て区別できないため。
export const OUTCOME_FAILED  = 'failed'   // サーバーが「保存しなかった」と答えた
export const OUTCOME_UNKNOWN = 'unknown'  // 応答が届かなかった（保存済みかもしれない）
export type CommitOutcome = typeof OUTCOME_FAILED | typeof OUTCOME_UNKNOWN

/** 確定できなかった1日 */
export interface CommitFailure {
  date: string
  outcome: CommitOutcome
  retryable: boolean
  mustCancel?: boolean
  error: string
}

/** 確定できた1日 */
export interface CommitSaved {
  date: string
  sessionId: string
  itemCount: number
}

export interface CommitResult {
  importBatchId: string
  saved: CommitSaved[]
  failed: CommitFailure[]
  ok: boolean
}

// 再試行しても直らない HTTP status（送り直すだけ無駄で、ユーザーを待たせる）。
// 400 = payload不正 / 409 = 競合 / 413 = 上限超過。いずれもファイルか計画を直す必要がある。
const PERMANENT_STATUSES = new Set([400, 401, 403, 404, 409, 413, 422])

/**
 * サーバーが「このバッチの記録が既にあり、内容を保証できない」と答えるコード
 * （DATA-002 引継ぎ6 / migration 0015 の replay台帳）。
 *
 * いずれも**サーバー側にデータが残っている**状態で、再送では解消しない。
 * 復旧手段は `DELETE /imports/:batchId` で取り消してから取り込み直すことだけ。
 * したがって retry は出さず、**取消の導線は必ず残す**。
 * ここを普通の失敗と同じ扱いにすると、サーバーが「取り消してください」と言っているのに
 * 画面から取消ボタンが消える。
 */
const CANCEL_FIRST_CODES = new Set<string>([
  'legacy_import_unverified',  // 0015適用前の取込。当時の要求と同一か照合できない
  'import_record_missing',     // 台帳はあるが対象セッションが消えている
  'import_intent_conflict',    // 同じ取込IDで内容の違う要求が来た
])

/**
 * 確定要求が投げた例外を「HTTP失敗」と「結果不明」へ分類する。
 *
 * `utils/api.js` は**非2xxのときだけ** `status` と `body` を持つ Error を投げる。
 * つまり status が数値なら、サーバーは要求を受け取って**保存しないと答えた**＝ FAILED。
 * status が無い例外（`TypeError: Failed to fetch`、接続断、タイムアウト）は応答自体が
 * 届いていないので、保存済みかどうか端末から判断できない ＝ UNKNOWN。
 *
 * ここを分けないと、明確な 400 まで「結果不明」になって画面を閉じられなくなる
 * （逆に、本当の通信断を「失敗」と言い切ると、サーバーに残ったデータを消せなくなる）。
 */
export function classifyCommitError(err: unknown): Omit<CommitFailure, 'date'> & { mustCancel: boolean } {
  const status = field(err, 'status')
  if (typeof status !== 'number' || !Number.isInteger(status)) {
    return {
      outcome:   OUTCOME_UNKNOWN,
      retryable: true,
      mustCancel: false,
      error:     str(field(err, 'message')) ?? '保存の結果を確認できませんでした',
    }
  }
  const body = field(err, 'body')

  // 「先に取り消してください」系は、サーバーにデータが残っているので取消を残す。
  const code = field(err, 'code') ?? field(body, 'code')
  const mustCancel = typeof code === 'string' && CANCEL_FIRST_CODES.has(code)

  // 408 / 429 / 5xx は時間をおけば通る可能性がある。恒久的な4xxは送り直さない。
  const byStatus = !PERMANENT_STATUSES.has(status) && (status === 408 || status === 429 || status >= 500)
  // サーバーが `retryable` を明示したら、それは**再試行不可へ下げる方向にだけ**効かせる。
  // 恒久的な status を server の申告で再試行可へ格上げしない（送っても同じ理由で拒否される）。
  const declined = field(body, 'retryable') === false

  return {
    outcome:    OUTCOME_FAILED,
    retryable:  byStatus && !declined && !mustCancel,
    mustCancel,
    error:      str(field(body, 'error')) ?? str(field(err, 'message')) ?? `保存できませんでした（HTTP ${status}）`,
  }
}

/** 確定の出入口。saveToServer の応答は外からの入力なので unknown で受けて絞る */
export interface CommitIo {
  saveToServer: (importBatchId: string, payload: {
    date: string
    items: Row[]
    replaceSessionIds: string[]
    snapshot: { date: string; source: 'import' }
  }) => Promise<unknown>
  applyLocal?: (applied: { date: string; items: Row[]; sessionId: string; importBatchId: string }) => unknown
  onlyDates?: readonly string[] | null
}

/**
 * 計画をサーバーへ確定する。**1日ずつ、サーバーの応答を確認してから**端末へ反映する。
 *
 * 同じ `importBatchId` の再送はサーバー側で冪等（同じ (shop_code, batchId, date) は
 * 同じ session を貼り直す）なので、**再試行しても成功済みの日が重複しない**。
 * そのため再試行は必ず同じ batchId で行い、ここで新しい ID を作らない。
 * io.onlyDates … この日付だけを送る（部分再試行）。未指定なら全日
 */
export async function commitPastImport(
  plan: PastImportPlan,
  { saveToServer, applyLocal, onlyDates }: CommitIo,
): Promise<CommitResult> {
  const saved: CommitSaved[]  = []
  const failed: CommitFailure[] = []

  const target = Array.isArray(onlyDates) && onlyDates.length
    ? plan.days.filter(d => onlyDates.includes(d.date))
    : plan.days

  for (const day of target) {
    // 上書きを選んだ日だけ、既存 sessionId を明示して渡す。
    // sessionId を持たない legacy 行はサーバーで消せないため対象にしない。
    const replaceSessionIds = day.resolution === ON_CONFLICT_REPLACE
      ? day.collisions.flatMap(c => (c.sessionId ? [c.sessionId] : []))
      : []

    let res: unknown
    try {
      res = await saveToServer(plan.importBatchId, {
        date:  day.date,
        items: day.items,
        replaceSessionIds,
        snapshot: { date: day.date, source: 'import' },
      })
    } catch (err) {
      // HTTP status を持つ例外＝サーバーが答えた「保存しなかった」。
      // status の無い例外＝応答が届かなかった＝サーバーには入っているかもしれない。
      failed.push({ date: day.date, ...classifyCommitError(err) })
      continue
    }

    // サーバーが sessionId を返して初めて「取り込めた」とみなす。
    const sessionId = str(field(res, 'sessionId'))
    if (!field(res, 'ok') || !sessionId) {
      // 明示的な拒否（ok:false + 理由）は失敗。2xx なのに必須の応答情報（sessionId）が
      // 欠けている場合は、保存されたかどうか判断できないので結果不明として扱う。
      const reason = field(res, 'error')
      const explicit = field(res, 'ok') === false && !!reason
      failed.push({
        date:      day.date,
        error:     str(reason) ?? 'サーバーが保存を確認できませんでした',
        outcome:   explicit ? OUTCOME_FAILED : OUTCOME_UNKNOWN,
        retryable: true,
      })
      continue
    }

    applyLocal?.({
      date:          day.date,
      items:         day.items,
      sessionId,
      importBatchId: plan.importBatchId,
    })
    const itemCount = field(res, 'itemCount')
    saved.push({ date: day.date, sessionId, itemCount: typeof itemCount === 'number' ? itemCount : day.itemCount })
  }

  return { importBatchId: plan.importBatchId, saved, failed, ok: failed.length === 0 && saved.length > 0 }
}

/**
 * 再試行の結果を前回の結果へ畳み込む。
 *
 * 再試行では**まだ確定していない日だけ**を送るので、成功した日を saved へ移し、
 * 失敗・結果不明のまま残った日だけを failed に残す。saved を作り直さないので、
 * 1回目に成功した日を二重にカウントしない。
 */
export function mergeCommitResults(
  prev: Pick<CommitResult, 'importBatchId' | 'saved' | 'failed'> | null | undefined,
  next: CommitResult,
): CommitResult {
  if (!prev) return next
  const retriedDates = new Set([
    ...next.saved.map(s => s.date),
    ...next.failed.map(f => f.date),
  ])
  const saved = [
    ...prev.saved.filter(s => !next.saved.some(n => n.date === s.date)),
    ...next.saved,
  ].sort((a, b) => a.date.localeCompare(b.date))
  const failed = [
    ...prev.failed.filter(f => !retriedDates.has(f.date)),
    ...next.failed,
  ].sort((a, b) => a.date.localeCompare(b.date))

  return {
    importBatchId: prev.importBatchId ?? next.importBatchId,
    saved,
    failed,
    ok: failed.length === 0 && saved.length > 0,
  }
}

/**
 * 再試行の対象日。成功済みの日は送り直さず、**恒久的な失敗（`retryable === false`）も送らない**。
 * 400 / 409 / 413 を再送しても同じ理由で拒否されるだけで、ユーザーを待たせるだけになる。
 */
export function retryableDates(result: Pick<CommitResult, 'failed'> | null | undefined): string[] {
  return (result?.failed ?? [])
    .filter(f => f.retryable !== false)
    .map(f => f.date)
    .filter(d => d && d !== '—')
}

/**
 * 取消の導線を出すべきか。
 *
 * `saved` が0件でも、応答が届かなかった日があればサーバーには入っている可能性がある。
 * このときに取消を隠すと、ユーザーは「取り込めていない」と思ったまま、実際には
 * 残っているデータを消せない。**結果不明が1つでもあれば取消できるようにする。**
 */
export function canCancelBatch(result: Partial<CommitResult> | null | undefined): boolean {
  if (!result?.importBatchId) return false
  if ((result.saved ?? []).length > 0) return true
  // 結果不明に加えて、サーバーが「先に取り消してください」と答えた日も対象。
  // どちらもサーバー側にデータが残っている可能性／事実がある。
  return (result.failed ?? []).some(f => f.outcome !== OUTCOME_FAILED || f.mustCancel === true)
}

/**
 * 取込バッチを取り消す。**サーバーの結果を確認してから**端末を消す。
 * サーバーで消せていないのに端末から消すと、次の同期で復活して「消えない」ように見える。
 *
 * 取消は `import_batch_id` の一致だけを条件にするので冪等で、
 * 「端末には1件も入っていないが、サーバーには入ったかもしれない」状態でも実行できる。
 */
export async function cancelPastImport(
  importBatchId: string,
  { cancelOnServer, deleteLocal }: {
    cancelOnServer: (importBatchId: string) => Promise<unknown>
    deleteLocal?: (importBatchId: string) => number | null | undefined
  },
): Promise<{ ok: true; removedOnServer: number; removedLocally: number }> {
  const res = await cancelOnServer(importBatchId)
  if (!field(res, 'ok')) {
    throw new Error(str(field(res, 'error')) ?? '取込を取り消せませんでした')
  }
  const removedLocally = deleteLocal?.(importBatchId) ?? 0
  const removed = field(res, 'removed')
  return { ok: true, removedOnServer: typeof removed === 'number' ? removed : 0, removedLocally }
}
