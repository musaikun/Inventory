// 店舗データの API が分け合う部品（REF-001 で storeHandler から移した）: 失敗の原因の要約（検証環境だけ）・
// compound SELECT の上限の切り分け・本文と品目の設定の大きさの上限
import { getField } from './unknownField.js'
import { jsonByteLength } from './validate.js'
import { MAX_PAYLOAD_BYTES, MAX_CONFIG_BYTES, MAX_CONFIG_TOTAL_BYTES } from './constants.js'

/**
 * 検証環境だけ、サーバー側エラーの要約を応答へ載せるためのスイッチ（`DEBUG_ERRORS`）。
 *
 * スマホ（とくにPWA）は DevTools が使えず Worker のログも見られないため、
 * 利用者からは「503 でした」までしか分からず切り分けが止まる。
 * **本番では立てない**（DBのエラー文面はスキーマの手掛かりを含む）。
 * 値は deploy ごとに固定なので、isolate をまたいで持ち回っても取り違えない。
 */
/** 立っているか（完了の失敗に batch の構成を添えるか）。import した側からも今の値が読める */
export let _debugErrors = false
export function setDebugErrors(on: unknown): void { _debugErrors = !!on }

/** 失敗応答へ足す原因の要約。無効なら undefined（応答に鍵ごと出さない） */
export function _errDetail(e: unknown): string | undefined {
  if (!_debugErrors) return undefined
  return String(getField(e, 'message') ?? e).slice(0, 200)
}

/**
 * `too many terms in compound SELECT` の切り分け用プローブ（検証環境のみ・**読み取りだけ**）。
 *
 * **2026-08-28 に Pro Review の実D1で計測済み**:
 *
 *     s19=NG  b10=NG  v500=ok  v1000=ok
 *
 * = compound SELECT の上限は SQLite 既定の 500 ではなく **19 未満**まで絞られている。
 * 一方で複数行 VALUES は 1000 行でも通る（SQLite は VALUES を項数制限から外す）。
 * この結果を受けて、明細のまとめ書きは全経路 VALUES 形式へ移した
 * （validate.ts の valueRows / test/compoundSelectFree.sqlite.test.js）。
 *
 * 残してあるのは、同じエラーがまた出たときに「上限がさらに変わったのか、
 * 別の文が原因なのか」を現地で1往復で切り分けるため。手元の実SQLiteは既定の
 * 500 で動くので、**実際のD1に聞く**しかない。
 *
 * テーブルには一切触らない定数だけの SELECT なので、失敗した完了要求の後に
 * 実行しても書き込みへ影響しない（再実行による部分適用が起きない）。
 * 消費するクエリ本数は 5 + 10 + 27 + 2 = 44 で、Free の 50/invocation にも収まる。
 */
function _compoundSelect(db: D1Database, terms: number): D1PreparedStatement {
  return db.prepare(Array.from({ length: terms }, (_, i) => `SELECT ${i} AS n`).join(' UNION ALL '))
}

export async function _probeCompound(db: D1Database): Promise<string> {
  const out: string[] = []
  try {
    // ① 1文あたりの上限（既定は 500）
    for (const n of [19, 100, 250, 500, 501]) {
      try { await _compoundSelect(db, n).all(); out.push(`s${n}=ok`) }
      catch { out.push(`s${n}=NG`); break }
    }
    // ② batch 全体で累計されているか（19項 × k文）
    for (const k of [10, 27]) {
      try { await db.batch(Array.from({ length: k }, () => _compoundSelect(db, 19))); out.push(`b${k}=ok`) }
      catch { out.push(`b${k}=NG`); break }
    }
    // ③ 代替案（VALUES 形式）が同じ上限を持つか
    for (const n of [500, 1000]) {
      const rows = Array.from({ length: n }, () => '(1)').join(',')
      try { await db.prepare(`SELECT count(*) AS c FROM (VALUES ${rows})`).all(); out.push(`v${n}=ok`) }
      catch { out.push(`v${n}=NG`); break }
    }
  } catch (e) {
    out.push(`probe_error=${String(getField(e, 'message') ?? e).slice(0, 60)}`)
  }
  return out.join(' ')
}

// payload 上限は UTF-8 バイト数で判定する（第2セッション §5）。
// JSON.stringify().length は UTF-16 code unit 数で、日本語では実バイト数の約1/3を返す。
export function _tooLarge(body: unknown): boolean {
  return jsonByteLength(body) > MAX_PAYLOAD_BYTES
}

/** 品目の設定が大きすぎるときの答え（413） */
export interface ConfigTooLarge { _status: 413, code: 'config_too_large', bytes: number, limit: number, error: string }

// 品目の設定は塊のまま1行に入る（CAP-001 段1）。上限を超える保存は、D1 の1行の上限（2MB）で落ちる前に止める
const _utf8 = new TextEncoder()
const _tooLargeError = '品目の情報が多すぎて保存できません。使わない品目を消すか、写真・並び替えを減らしてください'
/**
 * 塊（行へ分けた店では品目ごとの表を除いた残り）は MAX_CONFIG_BYTES まで、
 * 組み立てた設定全体は MAX_CONFIG_TOTAL_BYTES まで（端末が丸ごと持つため・CAP-001 段2）
 */
export function _configTooLarge(blobJson: string, next?: unknown): ConfigTooLarge | null {
  const bytes = _utf8.encode(blobJson).length
  if (bytes > MAX_CONFIG_BYTES) return { _status: 413, code: 'config_too_large', bytes, limit: MAX_CONFIG_BYTES, error: _tooLargeError }
  const total = next === undefined ? bytes : jsonByteLength(next)
  if (total > MAX_CONFIG_TOTAL_BYTES) return { _status: 413, code: 'config_too_large', bytes: total, limit: MAX_CONFIG_TOTAL_BYTES, error: _tooLargeError }
  return null
}
