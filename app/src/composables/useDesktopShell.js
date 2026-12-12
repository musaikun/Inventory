/**
 * デスクトップの外枠（サイドナビ + 広い本文）。App.vue から移した（TS-001 段階A）。
 * 1024px 以上かつログイン済みの「アプリ内」画面でのみサイドナビを出す。
 * ランディング・認証・削除申請・ゲスト結果はナビを持たない単独画面のまま残す。
 * matchMedia 非対応環境（jsdom）では isDesktop が常に false になり、モバイル表示になる。
 * @param {{ currentView: import('vue').Ref<string>, isAuthenticated: import('vue').Ref<boolean> }} deps
 */
import { computed, watchEffect, onUnmounted } from 'vue'
import { useMediaQuery, DESKTOP_QUERY } from './useMediaQuery.js'

export function useDesktopShell({ currentView, isAuthenticated }) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY)
  const DESKTOP_NAV_VIEWS = ['sessions', 'session', 'master', 'history', 'session-detail']
  const showDesktopNav = computed(() =>
    isDesktop.value && isAuthenticated.value && DESKTOP_NAV_VIEWS.includes(currentView.value)
  )

  // サイドナビは position:fixed のため、本文の逃げ幅は body の padding で確保する。
  // #app 自身の max-width / margin:auto を壊さずに済む。
  // data-view はサイドナビを持たない単独画面（ランディング等）をCSSから識別するために出す。
  watchEffect(() => {
    if (typeof document === 'undefined') return
    // 下部ナビはやめた（User決定 2026-11-28）。--app-footer-h を使う画面のために 0 を入れておく
    document.body.style.setProperty('--app-footer-h', '0px')
    document.body.classList.toggle('dt-shell', showDesktopNav.value)
    document.body.dataset.view = currentView.value
  })

  onUnmounted(() => {
    if (typeof document === 'undefined') return
    document.body.classList.remove('dt-shell')
    delete document.body.dataset.view
  })

  return { showDesktopNav }
}
