import { STORAGE_KEYS } from '../utils/storageKeys.js'

/**
 * リロードしても同じページに留まるための「最後に見ていたページ」。
 *
 * 対象は独立ページ（履歴カレンダー）だけ。レポート・管理（データ管理）はホームのタブ（タブはホーム側が覚える）。
 * セッション画面は pendingSession からの復元が正なので、ここでは扱わない
 * （両方が行き先を決めると、進行中セッションより古いページが勝つことがある）。
 * 入出庫の画面はやめた（在庫の画面でそのまま入出庫・D-050）。前に保存した 'movement' は読まない
 */
export const RESTORABLE_PAGES = ['history']

export function saveLastPage(view) {
  try {
    if (!RESTORABLE_PAGES.includes(view)) { clearLastPage(); return }
    localStorage.setItem(STORAGE_KEYS.lastPage, JSON.stringify({ view }))
  } catch (_) {}
}

// { view } | null。壊れた値・対象外のページは null（＝通常どおりホームへ）
export function readLastPage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.lastPage)
    if (!raw) return null
    const saved = JSON.parse(raw)
    if (!RESTORABLE_PAGES.includes(saved?.view)) return null
    return { view: saved.view }
  } catch (_) {
    return null
  }
}

export function clearLastPage() {
  try { localStorage.removeItem(STORAGE_KEYS.lastPage) } catch (_) {}
}
