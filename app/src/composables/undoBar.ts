// 画面の下に短く出す「元に戻す」（業務の長押しメニュー・詳細の早い操作）。出すのは UndoBar.vue・1つだけ
import { shallowRef } from 'vue'

export interface UndoOffer { text: string, back: () => unknown }
export const undoBar = shallowRef<UndoOffer | null>(null)
let _t: ReturnType<typeof setTimeout> | undefined
export function clearUndoBar(): void { clearTimeout(_t); undoBar.value = null }
export function offerUndoBar(text: string, back: () => unknown): void {
  clearUndoBar()
  undoBar.value = { text, back }
  _t = setTimeout(clearUndoBar, 6000)
}
export function runUndoBar(): void { const u = undoBar.value; clearUndoBar(); u?.back() }
