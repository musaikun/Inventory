// 業務の追加で打っていた中身を端末に置き、アプリが落ちても続きから打てるようにする（UX-001）。
// - kept: 「一時保存」を押したもの ／ auto: 打っている途中のもの（登録するか捨てて閉じたら消す）
// - 出すのは、同じ店の同じ人だけ・7日まで。添付ファイルは置けないので入らない
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { shopCode } from './storeShopCode.js'
import { actorId } from './useDeviceId.js'
import { isRecord } from './configShape.js'

export type DraftSlot = 'kept' | 'auto'
/** 業務の追加へ渡す形（event＝予定の画面で打っていた） */
export interface WorkDraft extends Record<string, unknown> { draft: Record<string, unknown>, event: boolean }
const KEEP_MS = 7 * 86400_000

function _all(): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.workDraft) ?? 'null')
    if (isRecord(v) && v.shop === shopCode.value && v.by === actorId()) return v
  } catch { /* 端末に保存できない・読めないときは諦める */ }
  return {}
}
function _put(slot: DraftSlot, v: unknown): void {
  const next = { ..._all(), shop: shopCode.value, by: actorId(), [slot]: v }
  try {
    if (!next.kept && !next.auto) localStorage.removeItem(STORAGE_KEYS.workDraft)
    else localStorage.setItem(STORAGE_KEYS.workDraft, JSON.stringify(next))
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}
export function saveDraft(slot: DraftSlot, draft: object, event: boolean): void {
  if (shopCode.value) _put(slot, { at: Date.now(), event, draft: { ...draft, files: undefined } })
}
export function clearDraft(slot: DraftSlot): void { if (_all()[slot]) _put(slot, undefined) }
export function readDraft(slot: DraftSlot): WorkDraft | null {
  const v = _all()[slot]
  if (!isRecord(v) || !isRecord(v.draft) || typeof v.at !== 'number' || Date.now() - v.at > KEEP_MS) return null
  return { draft: v.draft, event: v.event === true }
}
