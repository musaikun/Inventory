// 画面の下に短く出す「元に戻す」（業務の長押しメニュー・詳細の早い操作）。出すのは UndoBar.vue・1つだけ。back が無ければ知らせるだけ
import { reactive, shallowRef } from 'vue'

export interface UndoOffer { text: string, back: (() => unknown) | null, label: string }
export const undoBar = shallowRef<UndoOffer | null>(null)
/** 開いている帯の見えている高さ（重なった順。WorkDock が入れる） */
export const undoDocks = reactive<{ h: number }[]>([])
let _t: ReturnType<typeof setTimeout> | undefined
export function clearUndoBar(): void { clearTimeout(_t); undoBar.value = null }
export function offerUndoBar(text: string, back: (() => unknown) | null, label = '元に戻す'): void {
  clearUndoBar()
  undoBar.value = { text, back, label }
  _t = setTimeout(clearUndoBar, back ? 6000 : 2600)
}
export function runUndoBar(): void { const u = undoBar.value; clearUndoBar(); u?.back?.() }
