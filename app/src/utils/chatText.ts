// チャットの文字の扱い: 届いたメッセージの形・本文の安全な表示・時刻・日付の区切り。
import { isRecord } from '../composables/configShape'

export interface ChatReply { id: string; text: string; senderName: string }
export interface ChatMsg {
  id: string
  text: string
  senderId: string
  senderName: string
  timestamp: number
  isSystem?: boolean
  replyTo?: ChatReply | null
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

function replyOf(v: unknown): ChatReply | null {
  return isRecord(v) && typeof v.id === 'string' ? { id: v.id, text: str(v.text), senderName: str(v.senderName) } : null
}

/** 届いたメッセージ（unknown）を、一覧に出せる形にそろえる。id の無いものは出さない */
export function chatMsgsOf(list: readonly unknown[]): ChatMsg[] {
  const out: ChatMsg[] = []
  for (const m of list) {
    if (!isRecord(m) || typeof m.id !== 'string') continue
    out.push({
      id: m.id,
      text: str(m.text),
      senderId: str(m.senderId),
      senderName: str(m.senderName),
      timestamp: typeof m.timestamp === 'number' ? m.timestamp : 0,
      isSystem: m.isSystem === true,
      replyTo: replyOf(m.replyTo),
    })
  }
  return out
}

function escHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// escHtml でユーザー入力を先にエスケープするため、
// 出力に含まれるタグは自分たちが挿入した <br> / <span class="mention"> のみ
export function renderText(text: string): string {
  return escHtml(text)
    .replace(/@(\S+)/g, '<span class="mention">@$1</span>')
    .replace(/\n/g, '<br>')
}

export function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })
}

export function fmtDate(ts: number): string {
  return new Date(ts).toLocaleDateString('ja-JP', {
    month: 'long', day: 'numeric', weekday: 'short',
  })
}

/** その行の前に日付の区切りを出すか（最初の行と、前の行と日が変わる行） */
export function needsDateSep(messages: readonly ChatMsg[], idx: number): boolean {
  if (idx === 0) return true
  const prevMsg = messages[idx - 1]
  const curMsg = messages[idx]
  if (!prevMsg || !curMsg) return true
  const prev = new Date(prevMsg.timestamp)
  const cur  = new Date(curMsg.timestamp)
  return prev.toDateString() !== cur.toDateString()
}
