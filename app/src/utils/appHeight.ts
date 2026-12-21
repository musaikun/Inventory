/**
 * 画面の高さを測って CSS の --app-h に入れる（User 報告 2026-12-07「アプリを開くと下のボタンが見切れることがよくある」）。
 * Android のホーム画面から開いた直後は、下のナビゲーションバーの分を含んだ高さで 100dvh が決まり、
 * そのまま直らないことがある。開いた直後・少し後・大きさが変わったとき・前に戻ったときに測り直す。
 * innerHeight を使う（キーボードでは縮まない。visualViewport はキーボードで縮むので使わない）
 */
export function measureAppHeight(win: Window = window): number {
  const h = Math.round(win.innerHeight || 0)
  if (h > 0) win.document.documentElement.style.setProperty('--app-h', `${h}px`)
  return h
}

export function installAppHeight(win: Window = window): void {
  const m = () => measureAppHeight(win)
  m()
  win.addEventListener('resize', m)
  win.addEventListener('orientationchange', m)
  win.addEventListener('pageshow', m)
  win.document.addEventListener('visibilitychange', () => { if (win.document.visibilityState === 'visible') m() })
  for (const t of [120, 500, 1500, 3000]) win.setTimeout(m, t)   // 開いた直後に端末が高さを直すのを待つ
}
