// 店の常時接続（StoreFeedDO・SYNC-2）から届いたメッセージを読む（TS-001 段階3）。
// 種類と項目は shared/wsMessage.ts の FeedServerMsg が決める。届いた値は unknown で受けて、ここで絞る。
// "pong" など JSON でないもの・知らない種類・形の違うものは null（今までどおり何もしない）。
import { parseMsg } from '../../../shared/wsMessage.js'
import type { FeedServerMsg } from '../../../shared/wsMessage.js'

export function readFeedMsg(raw: unknown): FeedServerMsg | null {
  const m = typeof raw === 'string' ? parseMsg(raw) : undefined
  if (typeof m !== 'object' || m === null || !('type' in m)) return null
  if (m.type === 'hello') return { type: 'hello', presence: 'presence' in m && m.presence === true }
  if (m.type === 'changed' && 'kinds' in m && Array.isArray(m.kinds)) {
    return { type: 'changed', kinds: m.kinds.filter((k): k is string => typeof k === 'string') }
  }
  return null
}
