// ルームにいる人・チャット・入力中の表示（REF-001 で useSync.js から移した）。
// 名前・ID・本文はルームから届いた値なので unknown のまま持つ（画面が今までどおり文字にして出す）。
import { reactive, ref } from 'vue'
import { deviceId } from './useDeviceId.js'
import { auditLog } from './syncAudit.js'
import { hooks } from './syncHooks.js'

/** 参加者1人。キーは端末の ID */
export interface Participant {
  name: unknown
  actorId: unknown
  isMe: boolean
  isDone?: boolean
  isHost?: boolean
}

/** ルームが送る参加者の一覧の1行（participants・joined の list） */
export interface ParticipantRow {
  deviceId?: unknown
  deviceName?: unknown
  actorId?: unknown
  isDone?: unknown
  isHost?: unknown
}

/** 入力中の表示。10秒で消える */
export interface TypingEntry {
  name: unknown
  deviceId: unknown
  _timer: ReturnType<typeof setTimeout>
}

export const participants: Record<string, Participant> = reactive({})
/** チャット（ルームから届いた分と、参加・退出などの知らせ） */
export const messages: unknown[] = reactive([])
export const unreadCount = ref(0)
/** { [品目]: { name, deviceId, _timer } } */
export const typingMap: Record<string, TypingEntry> = reactive({})

export function markMessagesRead(): void { unreadCount.value = 0 }

// 品目名はルームから届いた値。JSON の値を添字にすると文字にしたものが鍵になる（String と同じ）
const _key = (ingredient: unknown): string => String(ingredient)

export function setTyping(ingredient: unknown, did: unknown, name: unknown): void {
  const k = _key(ingredient)
  const prev = typingMap[k]
  if (prev?._timer) clearTimeout(prev._timer)
  // 10秒無通知で自動クリア（WS切断でtyping_stopが来なかった場合の保険）
  const _timer = setTimeout(() => { if (typingMap[k]?.deviceId === did) delete typingMap[k] }, 10000)
  typingMap[k] = { name, deviceId: did, _timer }
}

export function clearTyping(ingredient: unknown, did: unknown): void {
  const k = _key(ingredient)
  const cur = typingMap[k]
  if (cur && cur.deviceId === did) {
    clearTimeout(cur._timer)
    delete typingMap[k]
  }
}

function _clearAllTypingByDevice(did: string): void {
  for (const ing of Object.keys(typingMap)) clearTyping(ing, did)
}

export function addSysMsg(text: string): void {
  messages.push({
    id:        `sys-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    text,
    isSystem:  true,
    timestamp: Date.now(),
    senderId:  'system',
    senderName: 'system',
  })
}

const _PROTO_KEYS: unknown[] = ['__proto__', 'constructor', 'prototype']

/** 一覧から消えた参加者を外す（notify なら退出を知らせる・入力中の印も消す） */
function _removeLeft(incoming: ReadonlySet<unknown>, notify: boolean): void {
  for (const id of Object.keys(participants)) {
    if (incoming.has(id)) continue
    const info = participants[id]
    if (notify && info && !info.isMe) {
      addSysMsg(`${info.name} が退出しました`)
      hooks.onParticipantLeave?.(info.name)
    }
    delete participants[id]
    _clearAllTypingByDevice(id)
  }
}

/**
 * 参加者の一覧を揃える。notify なら入退室をチャットと画面へ知らせ、
 * 誰かが入ったら onArrive を呼ぶ（ホストが競合の止めを送り直す）。
 */
export function updateParticipants(list: readonly ParticipantRow[], notify: boolean, onArrive: () => void): void {
  _removeLeft(new Set(list.map(p => p.deviceId)), notify)
  // 入室検出 & 名前更新
  for (const p of list) {
    const id = p.deviceId
    if (typeof id !== 'string' || _PROTO_KEYS.includes(id)) continue
    if (notify && !participants[id] && id !== deviceId) {
      addSysMsg(`${p.deviceName} が参加しました`)
      hooks.onParticipantJoin?.(p.deviceName)
      onArrive()
    }
    const oldName = participants[id]?.name
    const newName = p.deviceName
    if (oldName && oldName !== newName) {
      for (const entry of auditLog) {
        if (entry.enteredById === id || (p.actorId && entry.enteredById === p.actorId)) entry.enteredBy = newName
      }
    }
    participants[id] = { name: p.deviceName, actorId: p.actorId || id, isMe: id === deviceId, isDone: !!p.isDone, isHost: !!p.isHost }
  }
}

/** ルームを離れた。参加者・入力中・チャット・未読を捨てる */
export function clearPresence(): void {
  Object.keys(participants).forEach(k => delete participants[k])
  Object.keys(typingMap).forEach(k => { clearTimeout(typingMap[k]?._timer); delete typingMap[k] })
  messages.splice(0, messages.length)
  unreadCount.value = 0
}
