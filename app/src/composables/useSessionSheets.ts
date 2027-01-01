// 棚卸・発注の開始シートと破棄の確認の動き（SessionListPage から分けた。見た目は SessionStartSheets.vue）。
// 開始・再開・破棄・元に戻すを、権限を確かめてから launcher（useSessionLauncher）に頼む
import { ref, computed } from 'vue'
import { notify } from './askConfirm.js'
import { canDiscardSession } from './sessionRights.js'
import { isRecord } from './configShape'
import type { useSessionLauncher } from './useSessionLauncher.js'
import type { SessionRow } from '../utils/sessionDay'

type Launcher = ReturnType<typeof useSessionLauncher>
type Sheet = null | 'stock' | 'order' | { discard: SessionRow }
export interface SessionSheetHooks {
  allowed: (perm: string) => boolean
  setEmptyList: () => void
  dropItemsOf: (id: string) => void
  bringItemsBack: (id: string) => void
  onStart: (s: unknown, kind: 'stock' | 'order', opts: { room: boolean }) => void
  onResume: (s: unknown) => void
  onDeleted: (id: string) => void
}

export function useSessionSheets(launcher: Launcher, h: SessionSheetHooks) {
  const sheet = ref<Sheet>(null)
  const sameDay = ref<SessionRow | null>(null)     // 同じ日の2回目のとき、今日の棚卸
  function closeSheet() { sheet.value = null; sameDay.value = null }

  function openStockSheet() { if (!h.allowed('stock.start')) return; sameDay.value = null; sheet.value = 'stock'; void launcher.load({ quiet: true }) }
  function openOrderSheet() { if (!h.allowed('order.start')) return; sheet.value = 'order' }

  // empty: 空の品目リストで始める。作れると決まってから空にする
  async function startStock({ room = false, force = false, empty = false }: { room?: boolean, force?: boolean, empty?: boolean } = {}) {
    const r = await launcher.startStock({ force })
    if (!r) { sameDay.value = null; sheet.value = 'stock'; return }   // 進行中の棚卸があれば「続きから再開」、失敗なら理由がシートに出る
    if ('sameDay' in r) { sameDay.value = r.sameDay; return }
    if (r.session) { if (empty) h.setEmptyList(); closeSheet(); h.onStart(r.session, 'stock', { room }) }
  }
  async function startStockEmpty() {
    if (!h.allowed('stock.start')) return   // 始められない人の端末で、品目だけ空にしない
    // 品目が無い（またはサンプル）→ 空のリストで始めて、数えながら登録する
    await startStock({ force: true, empty: true })
  }
  function resumeSameDay() { const s = sameDay.value; closeSheet(); h.onResume(s) }

  async function startOrder({ room = false }: { room?: boolean } = {}) {
    const s = await launcher.startOrder()
    if (s) { closeSheet(); h.onStart(s, 'order', { room }) }
  }

  function resume(session: unknown) {
    if (!h.allowed(isRecord(session) && session.type === 'order' ? 'order.start' : 'stock.start')) return
    closeSheet(); h.onResume(session)
  }
  function askDiscard(session: SessionRow) {
    if (!h.allowed('stock.discard')) return
    // 破棄できるのは、始めた人と管理者以上だけ（サーバーも断る・User決定 2026-12-08）
    if (!canDiscardSession(session)) { notify({ title: '破棄できません', body: '破棄できるのは、始めた人と管理者だけです。' }); return }
    // 再開した棚卸（完了を取り消して続けている）は破棄しない。元の完了の記録ごと消えてしまう（サーバーも断る・2026-11-30）
    if (session?.reopenedAt) { notify({ title: '再開中の棚卸は破棄できません', body: '直し終えたら、もう一度「完了」してください。' }); return }
    sheet.value = { discard: session }
  }
  const discardTarget = computed(() => (sheet.value && typeof sheet.value === 'object' ? sheet.value.discard : null))
  const discardKind = computed(() => (discardTarget.value?.type === 'order' ? '発注' : '棚卸'))
  async function confirmDiscard() {
    const s = discardTarget.value
    if (!s) return
    await discardNow(s)
    closeSheet()
  }
  // 中断中の破棄。消す直前にサーバーを読み直し、完了済みなら消さない（launcher.remove）
  async function discardNow(s: SessionRow) {
    if (await launcher.remove(s, { confirmed: true })) {
      h.dropItemsOf(s.id)
      h.onDeleted(s.id)
    }
  }
  // 破棄して24時間以内のもの（元に戻せる）。残り時間は在庫の帯と同じ間隔で更新される launcher.now で数える
  function discardRemain(d: SessionRow) {
    const ms = Date.parse(String(d.restorableUntil)) - launcher.now.value
    if (!(ms > 0)) return 'まもなく'
    const hh = Math.floor(ms / 3600_000), m = Math.floor((ms % 3600_000) / 60_000)
    return hh > 0 ? `あと${hh}時間` : `あと${Math.max(1, m)}分`
  }
  // 破棄したものを元に戻して、そのまま続きから始める（開始シートから）
  const _discarded = computed((): SessionRow[] => launcher.discarded.value)
  const discardedStock = computed(() => _discarded.value.filter(d => (d.type ?? 'stock') !== 'order'))
  const discardedOrder = computed(() => _discarded.value.filter(d => d.type === 'order'))
  async function restoreAndResume(d: SessionRow) {
    if (!h.allowed('stock.discard')) return
    const s = await launcher.restore(d)
    if (s) { h.bringItemsBack(d.id); resume(s) }
  }

  return {
    sheet, sameDay, closeSheet, openStockSheet, openOrderSheet, startStock, startStockEmpty, resumeSameDay, startOrder,
    resume, askDiscard, confirmDiscard, discardNow, discardRemain, discardedStock, discardedOrder, restoreAndResume,
    discardTarget, discardKind,
  }
}
