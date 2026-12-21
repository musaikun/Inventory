// 完了要求の失敗の読み分け（useSession の完了処理が使う。画面を持たない決まりだけ）。
import { isRecord } from '../composables/configShape'

/**
 * サーバーが完了を受け付けていないと**断定できる**失敗か。
 *
 * 4xx（429を除く）は「サーバーが内容を見て拒否した」なので、サーバーの状態が分かる。
 * 通信断・5xx・応答なしは分からない＝結果不明として扱う。
 */
export function isDefiniteFailure(err: unknown): boolean {
  const s = isRecord(err) ? err.status : undefined
  return typeof s === 'number' && s >= 400 && s < 500 && s !== 429
}

/**
 * 画面へ出す失敗の内訳（HTTPステータス / サーバーのコード / 通信断）。
 * スマホ（とくにPWA）では DevTools を開けず、原因が「通信」なのか
 * 「サーバーが 503 を返した」なのか利用者からは区別できない。
 * 同じ文言のまま押し直すしかない状況を作らないよう、判断材料を持って返す。
 */
export function failureDetail(err: unknown): string {
  const e = isRecord(err) ? err : {}
  const status = e.status
  if (typeof status === 'number') {
    const head = e.code ? `HTTP ${status} / ${String(e.code)}` : `HTTP ${status}`
    // 検証環境の Worker は原因の要約を `detail` に載せて返す（本番は載せない）
    const detail = isRecord(e.body) ? e.body.detail : undefined
    return detail ? `${head} — ${String(detail)}` : head
  }
  // status を持たない = fetch 自体が失敗（通信断・CORS・中断）
  return `通信エラー: ${String(e.message ?? 'unknown')}`
}
