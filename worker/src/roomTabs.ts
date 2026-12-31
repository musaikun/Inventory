// 同じ端末（同じブラウザ）の複数のタブの接続。タブごとに1本を残し、古くなった物だけを閉じる
import { MAX_TABS_PER_DEVICE, ROOM_TAB_STALE_MS } from './constants.js'
import type { RoomCore } from './roomCore.js'
import { attachmentOf, attText, isJoined, sameDevice } from './roomPeers.js'
import { getField } from './unknownField.js'

const _joinedAt = (ws: WebSocket): number => Number(getField(attachmentOf(ws), 'joinedAt') ?? 0)

/** 最後に生きていた時刻（入った時刻か、ping へ自動で答えた時刻） */
function _lastSeen(room: RoomCore, ws: WebSocket): number {
  try { return Math.max(_joinedAt(ws), room.state.getWebSocketAutoResponseTimestamp?.(ws)?.getTime() ?? 0) } catch { return _joinedAt(ws) }
}

/**
 * close() の後 webSocketClose コールバックは非同期で発火するため、
 * その前に attachment を無効化して _getParticipants() からゾンビを即時除外する。
 */
function _drop(ws: WebSocket, reason: string): void {
  try {
    ws.serializeAttachment({ leftCleanly: true })
    ws.close(1000, reason)
  } catch { /* 閉じた接続 */ }
}

function _closeStale(room: RoomCore, tabs: readonly WebSocket[]): WebSocket[] {
  const now = Date.now()
  const stale = tabs.filter(w => now - _lastSeen(room, w) > ROOM_TAB_STALE_MS)
  for (const w of stale) _drop(w, 'stale')
  return tabs.filter(w => !stale.includes(w))
}

/** 同じ端末の、ping が途絶えた接続を閉じる */
export function closeStaleTabs(room: RoomCore, ws: WebSocket): void {
  _closeStale(room, sameDevice(room.state.getWebSockets(), ws).filter(w => w !== ws))
}

/**
 * 参加してくる接続（ws）と同じ端末の、前の接続を片付ける。これ以上タブを増やせなければ false。
 * 同じタブのつなぎ直し・タブの印を持たない古い端末は前の接続を閉じる（セッション復帰）。別のタブは残す。
 * 以前は別のタブも閉じていて、2つのタブが互いを切り続けていた。
 */
export function settleTabs(room: RoomCore, ws: WebSocket, { deviceId, tabId }: { deviceId: string, tabId: string }): boolean {
  const tabs: WebSocket[] = []
  for (const w of room.state.getWebSockets()) {
    if (w === ws || !isJoined(w) || getField(attachmentOf(w), 'deviceId') !== deviceId) continue
    const other = attText(attachmentOf(w), 'tabId')
    if (!tabId || !other || other === tabId) _drop(w, 'Session recovered')
    else tabs.push(w)
  }
  return _closeStale(room, tabs).length < MAX_TABS_PER_DEVICE
}
