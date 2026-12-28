// 完了後ゲスト閲覧（GET /room/:code/result）。storeHandler.js から移した（REF-001）。経路は storeHandler.js から今のまま読める
import { readConfig } from './configStore.js'
import { RESULT_WINDOW_DAYS, MAX_SNAPSHOT_LABELS } from './constants.js'
import { dotField, getField, listOrThrow } from './unknownField.js'
import type { SessionRow, StoreHistoryRow } from './d1Rows.js'

// ── 完了後ゲスト閲覧（result）─────────────────────────────────────────────────
// 共有URLの閲覧画面に出すものだけを取り出す。
// 金額（単価・小計・在庫金額）も含める（User指示 2026-09-30：閲覧用のレポートを履歴のレポートと同等に）。
// 以前は金額を除いていた。リンクを受け取った人は店の在庫金額まで見られる。
function _sanitizeForGuest(snap: unknown) {
  const s = (k: string): unknown => dotField(snap, k)
  const items = listOrThrow(s('items')).map(it => ({
    item:     dotField(it, 'item'),
    qty:      dotField(it, 'qty') ?? null,
    unit:     dotField(it, 'unit') ?? '',
    code:     dotField(it, 'code') ?? '',
    flagged:  !!dotField(it, 'flagged'),
    category: dotField(it, 'category') ?? null,
    unitPrice: dotField(it, 'unitPrice') ?? null,
    subtotal:  dotField(it, 'subtotal') ?? null,
    // 振り分け（保管場所など）
    tagA:     dotField(it, 'tagA') ?? '',
    tagB:     dotField(it, 'tagB') ?? '',
  }))
  const participants = listOrThrow(s('participants')).map(p => ({
    name:  dotField(p, 'name'),
    // at = その品目を入力した時刻。金額ではないのでゲストにも出す（「誰が何をいつ」の“いつ”）
    items: listOrThrow(dotField(p, 'items')).map(it => ({
      item: dotField(it, 'item'), qty: dotField(it, 'qty') ?? null, unit: dotField(it, 'unit') ?? '',
      subtotal: dotField(it, 'subtotal') ?? null, at: dotField(it, 'at') ?? null,
    })),
    totalValue: dotField(p, 'totalValue') ?? null,
  }))
  const auditLog = listOrThrow(s('auditLog')).map(e => ({
    id:        dotField(e, 'id'),
    ingredient: dotField(e, 'ingredient'),
    action:    dotField(e, 'action'),
    delta:     dotField(e, 'delta') ?? null,
    totalQty:  dotField(e, 'totalQty') ?? null,
    unit:      dotField(e, 'unit') ?? '',
    enteredBy: dotField(e, 'enteredBy') ?? '',
    timestamp: dotField(e, 'timestamp') ?? null,
  }))
  return {
    date: s('date'), sessionId: s('sessionId') ?? null, items, participants, auditLog,
    // レポート（在庫金額・要再確認・所要時間）に使う
    savedAt:      s('savedAt') ?? null,
    totalValue:   s('totalValue') ?? null,
    flaggedItems: _arrayOr(s('flaggedItems'), []),
    activeMs:     s('activeMs') ?? null,
    source:       s('source') ?? null,
    importBatchId: s('importBatchId') ?? null,
    // 並びと振り分けの名前（ホームと同じ順・同じ分け方で見せる）
    axisNames:     _arrayOr(s('axisNames'), ['', '']),
    categoryOrder: _arrayOr(s('categoryOrder'), []),
    axisGroupsA:   _arrayOr(s('axisGroupsA'), []),
    axisGroupsB:   _arrayOr(s('axisGroupsB'), []),
  }
}

/** 配列ならそのまま、そうでなければ既定の値 */
const _arrayOr = (v: unknown, dflt: unknown[]): unknown[] => (Array.isArray(v) ? v : dflt)
/** new Date(v) の時刻（ms）。JS の new Date は数・真偽はそのまま数に、それ以外は文字にして読む */
const _dateMs = (v: unknown): number => new Date(typeof v === 'number' ? v : typeof v === 'boolean' ? Number(v) : String(v)).getTime()

/** 閲覧の結果（スナップショットから取り出したもの＋並び・時刻・前回の候補） */
type GuestResult = ReturnType<typeof _sanitizeForGuest> & {
  homeLayout?: HomeLayout
  startedAt?: string | null
  endedAt?: string | null
  prevCandidates?: PrevCandidate[]
}
interface PrevCandidate {
  sessionId: unknown, date: unknown, savedAt: unknown, source: unknown, importBatchId: unknown, totalValue: unknown
  items: { item: unknown, qty: unknown, unit: unknown, subtotal: unknown }[]
}

// スナップショットの完了時刻（ms）。savedAt 優先、無ければ snapshot_date を 0時として扱う。
function _snapTs(s: unknown): number {
  const savedAt = dotField(s, 'savedAt'), date = dotField(s, 'date')
  const raw = savedAt ? _dateMs(savedAt)
            : date    ? new Date(String(date) + 'T00:00:00').getTime()
            : 0
  return Number.isFinite(raw) ? raw : 0
}

// GET /room/:code/result?s=<sessionId>
// 無認証・URL（店舗コード + セッションID）が鍵。
// データ源は store_history スナップショット（完了時のみ保存される＝存在＝完了済み）。
// sessions テーブルには依存しない（未ログイン店舗ではセッション行が無いため）。
export async function handleRoomResult(db: D1Database, code: string, sessionId: string | null | undefined) {
  if (!sessionId) return { _status: 400, error: 'リンクが無効です' }

  // **該当の1件だけを引く**。以前は直近50件を読んで全部 JSON.parse し、その中から
  // sessionId で探していた。500品目のスナップショットは 200KB 前後あるので、
  // 1リクエストで最大10MB を parse することになる。ここは**無認証**で、成功した要求は
  // レート制限に数えない（recordIpFail は 400/404 のときだけ）ため、有効なリンクを1本
  // 持っているだけで Worker のCPUを好きなだけ使わせられた。
  // (shop_code, session_id) には UNIQUE index がある（migration 0012）ので直接引ける。
  const row = await db.prepare(
    'SELECT snapshot_json FROM store_history WHERE shop_code = ? AND session_id = ?'
  ).bind(code, sessionId).first<Pick<StoreHistoryRow, 'snapshot_json'>>()
  if (!row) return { _status: 404, error: 'この棚卸は閲覧できません' }

  let target: unknown
  try { target = JSON.parse(row.snapshot_json) } catch { target = null }
  if (!target) return { _status: 404, error: 'この棚卸は閲覧できません' }

  const targetTs = _snapTs(target)

  // 期間チェックは **完了からの経過時間だけ**（RESULT_WINDOW_DAYS 日以内）。
  //
  // 以前は「より新しい完了スナップショットがあれば失効」も見ていたが、これを外した。
  // 同じ日に**やり直し**（棚卸を取り直す・複数回完了する）ことは普通にあり、その場合
  // 配ったばかりのリンクが即座に死ぬ。共有した側からは理由が分からず、
  // 「リンクが壊れている」としか見えない。閲覧の範囲は時間だけで決める。
  //
  // 個々のリンクは sessionId（UUID）を知っている相手にしか開けないので、
  // 古いリンクが生き続けても、その1回ぶんの結果が見えるだけで範囲は広がらない。
  if (!targetTs || Date.now() - targetTs > RESULT_WINDOW_DAYS * 86400_000) {
    return { _status: 410, error: '閲覧期間が終了しました' }
  }

  const result: GuestResult = _sanitizeForGuest(target)

  // ホーム（pantopsのトップ）と同じ並びで見せるため、店舗の**いまの**品目設定から並びを渡す
  // （User報告 2026-10-01：閲覧画面のジャンル順がトップと違った）。スナップショットに残した並びは
  // 完了した時点のもので、古い記録には無い（無いと品目リストの並び順で代用になり、ずれる）。
  try {
    const cfg = (await readConfig(db, code)).config   // ジャンルは品目ごとの行にある店もある（CAP-001 段2）
    if (cfg) result.homeLayout = _homeLayout(cfg)
  } catch { /* 並びが取れなくても結果は見せる */ }

  // 所要時間（開始〜終了）はセッション行が持つ。無い店舗（未ログインの旧データ）もあるので任意
  try {
    const sess = await db.prepare('SELECT started_at, ended_at FROM sessions WHERE id = ? AND shop_code = ?')
      .bind(sessionId, code).first<Pick<SessionRow, 'started_at' | 'ended_at'>>()
    if (sess) { result.startedAt = sess.started_at ?? null; result.endedAt = sess.ended_at ?? null }
  } catch { /* 時刻が無くてもレポートは出せる */ }

  // 前回との比較に使う候補（直前に完了した棚卸）。どれを前回とするかは画面が決める
  // （履歴のレポートと同じ findPrevSnapshot）。**件数を絞る**：ここは無認証なので、
  // 全件を読んで parse させない（上のコメント参照）。同じ日の2回目に備えて数件だけ。
  const prevCandidates: PrevCandidate[] = []
  result.prevCandidates = prevCandidates
  await _addPrevCandidates(db, code, target, sessionId, prevCandidates)

  return { result }
}

/** 前回との比較に使う候補を out へ足す（読めたところまで。比較が出せないだけなので失敗しても止めない） */
async function _addPrevCandidates(db: D1Database, code: string, target: unknown, sessionId: string, out: PrevCandidate[]): Promise<void> {
  const prevCandidates = out
  try {
    const rows = (await db.prepare(`
      SELECT snapshot_json FROM store_history
      WHERE shop_code = ? AND snapshot_date <= ? AND (session_id IS NULL OR session_id <> ?)
      ORDER BY snapshot_date DESC, updated_at DESC LIMIT ?
    `).bind(code, dotField(target, 'date') ?? '9999-12-31', sessionId, PREV_CANDIDATE_LIMIT).all<Pick<StoreHistoryRow, 'snapshot_json'>>()).results ?? []
    for (const r of rows) {
      let p: unknown = null
      try { p = JSON.parse(r.snapshot_json) } catch { continue }
      if (!p) continue
      const f = (k: string): unknown => dotField(p, k)
      prevCandidates.push({
        sessionId: f('sessionId') ?? null, date: f('date') ?? null, savedAt: f('savedAt') ?? null,
        source: f('source') ?? null, importBatchId: f('importBatchId') ?? null,
        totalValue: f('totalValue') ?? null,
        items: listOrThrow(f('items')).map(it => ({
          item: dotField(it, 'item'), qty: dotField(it, 'qty') ?? null, unit: dotField(it, 'unit') ?? '', subtotal: dotField(it, 'subtotal') ?? null,
        })),
      })
    }
  } catch { /* 比較が出せないだけ */ }
}

/**
 * ホームの表と同じ並び（ジャンル＝分類コード順・コードの無いものは五十音順／振り分け＝定義したグループ順）。
 * 端末の InventoryTable・services/snapshotView.categoryOrderOf と同じ決め方。名前（ラベル）だけを返す。
 */
interface HomeLayout { categoryOrder: string[], axisGroupsA: string[], axisGroupsB: string[] }
function _homeLayout(cfg: unknown): HomeLayout {
  const cc = getField(cfg, 'categoryCodes')
  const codes: unknown = cc && typeof cc === 'object' ? cc : {}
  const cats = new Set<string>()
  // Object.values は文字なら1字ずつ・数なら空（JS と同じく Object() にしてから読む）
  const values: unknown[] = Object.values(Object(getField(cfg, 'categories') ?? {}))
  for (const c of values) if (typeof c === 'string' && c) cats.add(c)
  const categoryOrder = [...cats].sort((a, b) => {
    const ca = getField(codes, a), cb = getField(codes, b)
    const na = Number(ca), nb = Number(cb)
    const ha = ca != null && ca !== '' && Number.isFinite(na)
    const hb = cb != null && cb !== '' && Number.isFinite(nb)
    if (ha && hb && na !== nb) return na - nb
    if (ha && !hb) return -1
    if (hb && !ha) return 1
    return a.localeCompare(b, 'ja')
  }).slice(0, MAX_SNAPSHOT_LABELS)
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x: unknown): x is string => typeof x === 'string' && !!x).slice(0, MAX_SNAPSHOT_LABELS) : [])
  return { categoryOrder, axisGroupsA: list(getField(cfg, 'axisGroupsA')), axisGroupsB: list(getField(cfg, 'axisGroupsB')) }
}

/** 共有結果で前回比較の候補として読む履歴の件数（無認証の経路なので少なく） */
const PREV_CANDIDATE_LIMIT = 5
