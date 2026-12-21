/**
 * 独立ページの戻り先。App.vue から移した（TS-001 段階A）。
 * データ管理・仕入れ・履歴は複数の場所から開ける（データ管理はホームと仕入れの両方）。
 * 戻るは常に「その画面へ来る前に居た画面」へ返したいので、開くときに出発点を覚える。
 * 覚えるのはホームと独立ページ3つだけ。棚卸中・起動直後から開いた場合はホームへ返す
 * （数えかけの棚卸へ戻ると作業に割り込むため）。
 * 入出庫の画面はやめた（在庫の画面でそのまま入出庫・D-050）
 */

import type { Ref } from 'vue'

export const PAGE_VIEWS: readonly string[] = ['history']

/** @param currentView App の今の画面 */
export function usePageReturn(currentView: Ref<string>) {
  const pageReturn: Record<string, string> = { master: 'sessions', history: 'sessions' }   // 描画には使わないので素のオブジェクト

  /** 開く前に、今の画面を戻り先として覚える */
  function rememberFrom(view: string): void {
    const from = currentView.value
    if (from === view) return
    pageReturn[view] = (from === 'sessions' || PAGE_VIEWS.includes(from)) ? from : 'sessions'
  }

  // 戻り先を1つ取り出す。取り出したら既定（ホーム）へ戻し、
  // 独立ページ同士を行き来したあとの戻るが2画面を往復し続けないようにする。
  function take(): string {
    const view = currentView.value
    if (!PAGE_VIEWS.includes(view)) return 'sessions'
    const to = pageReturn[view] ?? 'sessions'
    pageReturn[view] = 'sessions'
    return to
  }

  return { rememberFrom, take }
}
