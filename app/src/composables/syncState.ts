// 同期（useSync）の状態と、接続の内側の値（REF-001 で useSync.js から移した）。
// state は画面が読む。conn は接続・再接続・重ね合わせが使う（画面からは読まない）。
// 1か所に置くのは、メッセージの処理と接続を別のファイルに分けても同じ値を見るため。
import { reactive } from 'vue'
import { serverNow } from '../utils/clock.js'
import { actorId } from './useDeviceId.js'

export type SyncMode = 'idle' | 'hosting' | 'joining'

export interface SyncState {
  mode: SyncMode
  roomCode: string | null
  /** 'stock'=棚卸 / 'order'=発注（同一shopCodeでも別DO） */
  roomType: string
  isConnected: boolean
  error: string | null
  /** 現在のセッションID（D1）。ルームから届いた値 */
  sessionId: unknown
  /** このルームで自分の履歴に付く ID（DO が決める。ログインしていないゲストは名前で寄せた ID）。ルームから届いた値 */
  actorId: unknown
  /** DO側のセッションアクティブフラグ */
  isSessionActive: boolean
  /** まとめ役がゲストの受付を止めている（店のスタッフは入れる・2026-12-08） */
  guestsClosed: boolean
}

// ── モジュールスコープ シングルトン ───────────────────────────────────────────
export const state: SyncState = reactive<SyncState>({
  mode:            'idle',
  roomCode:        null,
  roomType:        'stock',
  isConnected:     false,
  error:           null,
  sessionId:       null,
  actorId:         null,
  isSessionActive: false,
  guestsClosed:    false,
})

/** 自分の変更履歴に付く ID（ルーム参加中は DO が返した ID、それ以外は actorId()） */
export function myRecordId(): unknown { return state.actorId || actorId() }

export interface SyncConn {
  ws: WebSocket | null
  /** WebSocket は onopen まで ws に入らない。CONNECTING中のsocketも追跡しないと、
   *  解散・退出・account resetがそれを閉じられず、後から旧ルームへjoinできてしまう。 */
  connectingWs: WebSocket | null
  reconnectTimer: ReturnType<typeof setTimeout> | null
  heartbeatTimer: ReturnType<typeof setInterval> | null
  outboxTimer: ReturnType<typeof setInterval> | null
  /** 今の接続で参加の返事が来たか。来るまで在庫の変更は送らない */
  joined: boolean
  /** 再読み込みしたゲストの最初の参加。ルームの在庫へ揃える（届いていない変更は控えから重ねる） */
  freshGuest: boolean
  /** ルームが、受けた変更の id を返すか（古い Worker は返さない） */
  acks: boolean
  reconnectCount: number
  /** 切断時刻（再接続の判定・タイマー用。端末の時計）。0 = つながっている／初回 */
  disconnectedAt: number
  /** 再接続時のマージ（SYNC-005）。在庫の updatedAt はずれを直した時刻（serverNow）なので、切れた時刻も同じ時計で持つ。
   *  以前は端末の Date.now() と比べていて、端末の時計が進んでいるとオフラインの入力が「変えていない」扱いで消えた */
  discAt: number
  /** ルームの在庫の版。最後に見た版（joined・update・remove・rev で進む） */
  lastRev: number
  /** 切れたときの版。切れている間に誰かが変えたかは、時計ではなくこの版で判断する。null = 分からない（再読み込み直後・古い Worker） */
  discRev: number | null
  /** ゲスト参加時に提示する招待リンクのセッションID（鍵） */
  joinSessionId: unknown
  /** _reconnectToRoom が設定する期待セッションID */
  expectedSessionId: unknown
  /** 接続世代。新しい接続を張るたびに進む（解散・退出では進まない） */
  connectGeneration: number
  /** 名前の変更が断られたときに戻す名前と、戻すときに送り直さない印 */
  prevDeviceName: string
  skipRename: boolean
}

export const conn: SyncConn = {
  ws:                null,
  connectingWs:      null,
  reconnectTimer:    null,
  heartbeatTimer:    null,
  outboxTimer:       null,
  joined:            false,
  freshGuest:        false,
  acks:              false,
  reconnectCount:    0,
  disconnectedAt:    0,
  discAt:            0,
  lastRev:           0,
  discRev:           null,
  joinSessionId:     null,
  expectedSessionId: null,
  connectGeneration: 0,
  prevDeviceName:    '',
  skipRename:        false,
}

export const RECONNECT_DELAYS = [1500, 3000, 6000, 12000, 30000]

/** 切れた。最初に切れた時点を、つながり直すまで保つ。knowRev=false は版を覚えていない（再読み込み） */
export function markDisconnected(knowRev = true): void {
  if (conn.disconnectedAt !== 0) return
  conn.disconnectedAt = Date.now()
  conn.discAt  = serverNow()
  conn.discRev = knowRev ? conn.lastRev : null
}

// DO から届くエラーコード → ユーザー向けメッセージ（接続時・接続中で共用）
export const WS_ERROR_MESSAGES: Record<string, string> = {
  room_not_found:     'この招待は終わっています',
  session_not_active: 'まとめ役がまだセッションを開始していません。まとめ役が招待するまでお待ちください。',
  room_full:          '満員です（上限20名）',
  name_taken:         'この端末名はこの招待の中で使用されています。設定から別の名前に変更してください。',
  auth_failed:        'まとめ役の確認に失敗しました。この端末はまとめ役の権限がありません。',
  invalid_link:       'この招待リンクは無効です。最新の招待リンク／QRをまとめ役から受け取ってください。',
  guests_closed:      'まとめ役が招待の受付を止めています。まとめ役に再開してもらってください。',
}
