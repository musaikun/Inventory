// 端末の棚卸の記録と、サーバーから届いた版のどちらを取るか（純粋な関数。REF-001 で composables/useHistory.js から分けた）
import { clientSavedMs, serverSavedMs, serverRevision, isSnapshotDirty } from '../utils/snapshotSync.js'

/**
 * リモートの版で端末の記録を置き換えてよいか。
 *
 * 判定順は serverRevision → serverSavedAt → client時刻（旧データ同士のみ）。
 * 端末でだけ訂正した版（dirty）は、サーバーが取り込むまでリモートで潰さない。
 * 潰すとバックフィルが送るべき差分ごと消え、訂正が黙って無かったことになる。
 */
export function remoteWins(local: { synced?: unknown } | null | undefined, remote: object): boolean {
  if (!local) return true
  // 未送信の訂正。保存キュー経由でサーバーへ送り直されるまで端末側を正とする。
  if (isSnapshotDirty(local)) return false

  const lr = serverRevision(local), rr = serverRevision(remote)
  if (lr != null && rr != null) return rr >= lr          // 第一優先

  const lm = serverSavedMs(local), rm = serverSavedMs(remote)
  if (lm != null && rm != null) return rm >= lm          // legacy fallback

  // 片方だけがサーバー値を持つ。
  // リモートだけが持つ = 端末側は「サーバー確認済み」と分かっている場合のみ譲る。
  if (rr != null || rm != null) return !!local.synced
  // 端末側だけが持つ = リモートは revision を返さない旧サーバー。端末の値を保つ。
  if (lr != null || lm != null) return false

  // 双方サーバー値なし（旧データ同士）。従来どおり client 時刻で比較する。
  return clientSavedMs(remote) >= clientSavedMs(local)
}
