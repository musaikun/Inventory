// テストごとに履歴の印（nav.js の並び）を消す。前のテストの並びが残ると、
// 「再読み込みの前の画面」と読まれて起動先が変わる
import { beforeEach } from 'vitest'
beforeEach(() => { try { window.history.replaceState(null, '', window.location.pathname) } catch (_) {} })
