// 同期の受け口（TS-001 段階3・App 側）: ルーム（RoomDO）から届いたメッセージを、知っている種類のものだけ通す。
// 種類と項目の名前は shared/wsMessage.ts の RoomServerMsg が決める。値は unknown のまま渡し、
// 受ける側（syncConnect.ts の handleMessage と各 sync*Msgs.ts）が型に沿って確かめる。
// 通さないもの（object でない・種類が無い・知らない種類）は、今までも handleMessage で何もしていなかった。
import { isRoomServerMsgType } from '../../../shared/wsMessage.js'
import type { ReceivedRoomServerMsg } from '../../../shared/wsMessage.js'

/** ルームから届いた、知っている種類のメッセージか */
export function isRoomServerMsg(data: unknown): data is ReceivedRoomServerMsg {
  return typeof data === 'object' && data !== null && 'type' in data && isRoomServerMsgType(data.type)
}
