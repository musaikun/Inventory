// 同期の重ね合わせの判定（受けた更新の扱い・つながり直したときの1品目の決め方）。状態を持たない（REF-001 で useSync から移した）。
// 在庫の行は端末・ルームから来るので、中の値は確かめずに受ける（比べるときに数にする。JS の比べ方と同じ）。

/** 在庫の1品目（比べるのに使う項目だけ） */
export interface MergeEntry {
  qty?: unknown
  unit?: unknown
  updatedAt?: unknown
  rev?: unknown
  localEntry?: unknown
}

// 同時入力とみなす時間窓（WS往復遅延を考慮）
export const CONFLICT_WINDOW_MS = 3000

// 受信した update をどう扱うかの純粋判定（テスト容易化のため抽出）
//   'remote-new' = 自分は未入力          → 通常適用
//   'conflict'   = 自分の入力(localEntry)から3秒以内 → 競合キューへ
//   'overwrite'  = 時間差更新            → トースト＋リモート値適用
export function classifyIncomingUpdate(local: MergeEntry | null | undefined, now: number = Date.now()): 'remote-new' | 'conflict' | 'overwrite' {
  if (!local) return 'remote-new'
  const msSinceLocalEdit = now - Number(local.updatedAt ?? 0)
  if (local.localEntry && msSinceLocalEdit < CONFLICT_WINDOW_MS) return 'conflict'
  return 'overwrite'
}

function _entryDiffers(a: MergeEntry, b: MergeEntry): boolean {
  return (a.qty !== b.qty) || ((a.unit ?? '') !== (b.unit ?? ''))
}

const _finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

// 再接続時、オフライン中に分岐した1品目をどう解決するか（純粋・テスト容易化）。
// disc = 切断時刻（serverNow の時計）。自分の updatedAt がそれより後なら「オフライン中に変更した」。
// discRev = 切れたときに見ていた版（SYNC-005）。サーバーの品目の版がそれより大きければ「相手が変更した」。
//   版が無い（古い Worker・再読み込みで版を覚えていない）ときだけ、従来どおり updatedAt と disc で比べる。
//   'conflict' = 自分・相手の両方が変更し値が異なる → 人が選ぶ（競合キュー）
//   'local'    = 自分の変更が正（相手は未変更/同値、または自分がオフラインで追加）→ 再送信
//   'server'   = 自分は未変更 → サーバー値を採用
//   null       = 双方に無し等、何もしない
export function resolveOfflineItem(local: MergeEntry | null | undefined, server: MergeEntry | null | undefined, disc: number, discRev: unknown = null): 'conflict' | 'local' | 'server' | null {
  const localChanged  = !!local  && Number(local.updatedAt  ?? 0) > disc
  const serverChanged = !!server && (_finite(server.rev) && _finite(discRev)
    ? server.rev > discRev
    : Number(server.updatedAt ?? 0) > disc)
  if (local && server && localChanged && serverChanged && _entryDiffers(local, server)) return 'conflict'
  if (localChanged) return 'local'
  if (server) return 'server'
  return null
}
