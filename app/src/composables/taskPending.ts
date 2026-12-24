// 業務の「送ったがまだ返事を受けていない変更」と、一覧を取り込むときに手元を残すかの判断（useTasks が使う）。
//
// 一覧は、取りに行った時点のサーバーの姿。取りに行った後に手元で消した・直したものは、その一覧には入っていないので、
// 届いた一覧で上書きすると、消した業務がすぐ画面に戻る。
import { queue, queueKey } from './storeQueue.js'
import { shopCode } from './storeShopCode.js'
import { takeRemote } from '../services/taskFields'

const _sent = new Set<string>()             // 返事を待っている1件
const _touched = new Map<string, number>()  // 手元で変えた・返事を受けた順番
let _order = 0

export function markSent(id: string): void { _sent.add(id); _touched.set(id, ++_order) }
/** 返事を受けた（届いた・断られた）。これより前に取りに行った一覧は、この1件については古い */
export function markSettled(id: string): void { _sent.delete(id); _touched.set(id, ++_order) }
/** 返事を待っているか、未送信のまま端末に残っているか（開き直した後も未送信の分は残る） */
export function isPending(id: string): boolean { return _sent.has(id) || queue.has(queueKey('task', shopCode.value, id)) }
/** 一覧を取りに行く直前に呼び、届いた一覧といっしょに applyRemoteTasks へ渡す */
export function pullStart(): number { return ++_order }

interface Row { id: string, updatedAt?: string | null, deletedAt?: string | null }
/** 一覧を取りに行った後に、手元で変えたか返事を受けたか（その一覧はこの1件については古い） */
export function changedSince(id: string, since: number): boolean { return (_touched.get(id) ?? 0) > since }
/** 一覧の1件（remote）より、手元（local）を残すか */
export function keepsLocal(local: Row, remote: Row): boolean {
  const pending = isPending(local.id)
  if (pending && local.deletedAt && !remote.deletedAt) return true   // 消した返事を待つ間は、時刻に関係なく消したまま
  return !takeRemote(remote.updatedAt, local.updatedAt, pending)
}
