// 棚卸・発注を破棄できるか（User 2026-12-08）。始めた人と、管理者以上だけ。
// サーバー（DELETE /sessions/:id）も同じ規則で断る。始めた人が分からない古い行は管理者以上だけ
import { isAdmin, can } from './useAuth.js'
import { isMeId } from './useDeviceId.js'
import { isRecord } from './configShape.js'

export function canDiscardSession(s: unknown): boolean {
  if (!isRecord(s) || !can('stock.discard')) return false
  const by = s['startedById']
  return !!isAdmin.value || (!!by && isMeId(by))
}
