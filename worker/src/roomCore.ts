// メッセージの処理（room*Msgs.ts）が使うルームの部品。RoomDO が持ち、自分を渡す
import type { RoomServerMsg } from '../../shared/wsMessage.js'
import type { RoomAuditEntry } from './roomAudit.js'
import type { Participant } from './roomPeers.js'

export interface RoomCore {
  readonly state: DurableObjectState
  readonly env: Env | undefined
  /** 品目の追加の依頼 id → 依頼した接続（メモリだけ） */
  readonly _itemAddRequests: Map<string, WebSocket>
  _broadcast(msg: RoomServerMsg, exclude?: WebSocket | null): void
  _broadcastPriceAware(msg: RoomServerMsg, exclude?: WebSocket | null): void
  _getParticipants(): Participant[]
  _appendAudit(fields: Record<string, unknown>): Promise<RoomAuditEntry>
  _nextRev(): Promise<number>
  _clearAudit(): Promise<void>
  _readAudit(): Promise<unknown[]>
  _flushD1(): Promise<boolean>
  _recordIdFor(who: { deviceId: string, deviceName: string, actorId?: unknown }): Promise<unknown>
  _isStoreProtected(shopCode: unknown): Promise<boolean>
  _hostSeesMoney(shopCode: unknown, rawToken: unknown): Promise<boolean>
  _hostAuthOk(shopCode: unknown, rawToken: unknown): Promise<boolean>
}

/** メッセージ1種類の処理。msg は端末から来た値（種類は確かめ済み） */
export type RoomMsgHandler = (room: RoomCore, ws: WebSocket, msg: unknown) => Promise<void>
