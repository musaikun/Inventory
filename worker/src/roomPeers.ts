// ルーム（RoomDO）の参加者: 接続に持たせた状態（attachment）の読み方と、参加者への配信
import { encodeRoomServerMsg } from '../../shared/wsMessage.js'
import type { RoomServerMsg, RoomSender } from '../../shared/wsMessage.js'
import { getField, setField } from './unknownField.js'

/** 接続に持たせた状態。join で書き、休止から戻っても残る。中身は端末から来た値を含むので unknown のまま読む */
export const attachmentOf = (ws: WebSocket): unknown => ws.deserializeAttachment()

/** 履歴の「誰が」。古い接続（actorId を持たない）は端末 ID */
export const actorOf = (att: unknown): unknown => getField(att, 'actorId') || getField(att, 'deviceId') || ''

export function isJoined(ws: WebSocket): boolean {
  const attachment = attachmentOf(ws)
  const deviceId = getField(attachment, 'deviceId')
  return getField(attachment, 'joined') === true && typeof deviceId === 'string' && deviceId.length > 0
}

export const isHost = (ws: WebSocket): boolean => isJoined(ws) && getField(attachmentOf(ws), 'isHost') === true

/** 金額を見られないスタッフのホストか（join で決めて attachment に持つ。休止から戻っても残る） */
export const noMoney = (ws: WebSocket): boolean => getField(attachmentOf(ws), 'noMoney') === true

export interface Participant { deviceId: string, deviceName: unknown, actorId: unknown, isHost: boolean, isDone: boolean }

/** 参加者の一覧。同じ端末の2つのタブは1人にまとめる */
export function participantsOf(sockets: readonly WebSocket[]): Participant[] {
  const out = new Map<string, Participant>()
  for (const a of sockets.map(attachmentOf)) {
    const deviceId = getField(a, 'deviceId')
    if (getField(a, 'joined') !== true || typeof deviceId !== 'string' || deviceId.length === 0) continue
    const seen = out.get(deviceId)
    out.set(deviceId, {
      deviceId,
      deviceName: getField(a, 'deviceName') ?? '',
      actorId:    actorOf(a),
      isHost:     getField(a, 'isHost') === true || !!seen?.isHost,
      isDone:     getField(a, 'isDone') === true || !!seen?.isDone,
    })
  }
  return [...out.values()]
}

/** 送った端末とタブ（中継するメッセージに付ける） */
export function senderOf(att: unknown): RoomSender {
  const tabId = attText(att, 'tabId')
  return { fromDeviceId: attText(att, 'deviceId') ?? '', ...(tabId ? { fromTabId: tabId } : {}) }
}

/** ws と同じ端末の、参加している接続すべて（ws も含む） */
export function sameDevice(sockets: readonly WebSocket[], ws: WebSocket): WebSocket[] {
  const id = getField(attachmentOf(ws), 'deviceId')
  return sockets.filter(w => w === ws || (isJoined(w) && getField(attachmentOf(w), 'deviceId') === id))
}

/** 参加している接続へ送る（exclude は送らない）。送れない接続は飛ばす */
export function sendToJoined(sockets: readonly WebSocket[], msg: RoomServerMsg, exclude: WebSocket | null = null): void {
  const data = encodeRoomServerMsg(msg)
  for (const ws of sockets) {
    if (ws !== exclude && isJoined(ws)) {
      try { ws.send(data) } catch { /* 切れた接続は飛ばす */ }
    }
  }
}

// ゲストには単価（原価）を渡さない（S-G）。config_update はトップレベル prices、
// joined/session_started は config.prices に入るため、両方を**取り除いた**コピーを返す。
// 空（{}）で送ると、受け取った端末は「単価が全部消えた」と読んで手元の単価を上書きする。
// オーナーの2台目がゲストで入ると、その端末の次の保存で店の単価が消えていた。
// キーが無ければ App は手元の単価を残す（useConfig.applyRemoteConfig）。
export function stripPricesForGuest(msg: RoomServerMsg): RoomServerMsg {
  const out = { ...msg }
  if ('prices' in out) Reflect.deleteProperty(out, 'prices')
  const config = getField(out, 'config')
  if (config && typeof config === 'object' && 'prices' in config) {
    const { prices: _drop, ...rest } = config
    setField(out, 'config', rest)
  }
  return out
}

// 単価を含みうるメッセージの配信。金額を見られるホストには全量、
// ゲストと金額を見られないホストには prices を落として送る。
export function sendPriceAware(sockets: readonly WebSocket[], msg: RoomServerMsg, exclude: WebSocket | null = null): void {
  const full  = encodeRoomServerMsg(msg)
  const guest = encodeRoomServerMsg(stripPricesForGuest(msg))
  for (const ws of sockets) {
    if (ws === exclude || !isJoined(ws)) continue
    const seesPrices = isHost(ws) && !noMoney(ws)
    try { ws.send(seesPrices ? full : guest) } catch { /* 切れた接続は飛ばす */ }
  }
}

/** 接続の状態の文字の項目（join が String にしてから書く）。文字でなければ undefined */
export function attText(att: unknown, k: string): string | undefined {
  const v = getField(att, k)
  return typeof v === 'string' ? v : undefined
}
