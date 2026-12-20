// 振り分け画面（AxisAssignFocus）の画面下の一言。REF-001 で画面から分けた。
//   お知らせ（flash） … 入れた・外したの一言。少しで消える
//   取り消し（undo）  … 削除・非表示・並べ直しの戻り道。数秒で消える（sticky は残す）
//   導線の問い        … 入れた直後の［他の場所にもある］
//   待ち（busy）      … 何百品目の一括操作の間のぐるぐる
import { ref, nextTick } from 'vue'

export interface UndoState { msg: string, sub: string, undo: () => void, sticky: boolean }
export interface RouteAsk { item: string, kind: 'first' | 'more', msg: string, sub?: string }

export const FLASH_MS = 1100
export const UNDO_MS = 9000
export const ROUTE_ASK_MS = 4500

export function useAxisAssignFeedback() {
  // タップで所属トグル＋フィードバック
  const flash = ref('')
  const flashItem = ref('')
  let _flashT: ReturnType<typeof setTimeout> | undefined
  function showFlash(msg: string, item: string): void {
    flash.value = msg
    flashItem.value = item
    clearTimeout(_flashT)
    _flashT = setTimeout(() => { flash.value = ''; flashItem.value = '' }, FLASH_MS)
  }

  // ── 取り消し（Undo）──────────────────────────────────────────────
  // グループ削除も品目の非表示も、確認だけでは戻せない操作。
  // 押し間違えたときの戻り道を、その場（画面下）に置く。
  const undoState = ref<UndoState | null>(null)
  let _undoT: ReturnType<typeof setTimeout> | undefined
  // sticky: 数秒で消さず、ページを出る（か次の操作で置き換わる）まで残す。
  // 気づかないうちに並びが変わっていた、を防ぐ（数えた順の並べ直し・残りをまとめる）
  function offerUndo(msg: string, sub: string, undo: () => void, { sticky = false } = {}): void {
    undoState.value = { msg, sub, undo, sticky }
    clearTimeout(_undoT)
    if (!sticky) _undoT = setTimeout(() => { undoState.value = null }, UNDO_MS)
  }
  function dismissUndo(): void { clearTimeout(_undoT); undoState.value = null }
  function runUndo(): void {
    const s = undoState.value
    if (!s) return
    dismissUndo()
    s.undo()
  }

  // 導線: 入れた直後の一言。1か所目なら［他の場所にもある］、「まだ」の品目なら［これで全部］［まだある］
  const routeAsk = ref<RouteAsk | null>(null)
  let _askT: ReturnType<typeof setTimeout> | undefined
  function askRoute(v: RouteAsk): void {
    routeAsk.value = v
    clearTimeout(_askT)
    _askT = setTimeout(() => { routeAsk.value = null }, ROUTE_ASK_MS)
  }
  function clearRouteAsk(): void {
    routeAsk.value = null
    clearTimeout(_askT)
  }

  // 何百品目もあると数秒かかる。押した直後に「まとめています…」を出して描かせてから
  // 処理し、その間はボタンを押せなくする（連打での誤操作を防ぐ・User報告 2026-10-10）
  const busy = ref('')
  const _paint = () => new Promise<void>(r => (typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame(() => setTimeout(r, 0)) : setTimeout(r, 0)))
  async function withBusy(label: string, fn: () => void): Promise<void> {
    if (busy.value) return
    busy.value = label
    try { await nextTick(); await _paint(); fn() } finally { busy.value = '' }
  }

  function dispose(): void {
    clearTimeout(_flashT); clearTimeout(_undoT); clearTimeout(_askT)
  }

  return {
    flash, flashItem, showFlash,
    undoState, offerUndo, dismissUndo, runUndo,
    routeAsk, askRoute, clearRouteAsk,
    busy, withBusy,
    dispose,
  }
}
