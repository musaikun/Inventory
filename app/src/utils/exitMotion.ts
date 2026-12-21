/**
 * 閉じるときの動き（D-066）。開くときと逆向きに消す: 全面の画面は右へ、シートは下へ、真ん中の確認は下へ沈む。
 *
 * 呼び出し側ごとに <Transition> を置くと数十か所になり、Teleport を根に持つ部品には効かない。
 * そこで「外された直後の要素を、いったん元の場所へ戻して逆向きに動かし、終わったら消す」を1か所でやる。
 * MutationObserver の知らせは描画の前（マイクロタスク）に来るので、一瞬消えて見えることはない。
 * 戻した要素は Vue の管理の外（もう使われない DOM）。押せない・読み上げない（inert）。
 *
 * 対象は外された要素そのものが
 * - .pt-page               → 右へ抜ける
 * - .modal-overlay / .pt-fade（シートの後ろの幕）→ 幕は薄れ、中の .modal-sheet / .pt-sheet は下へ、.pt-dialog は沈む
 * - .pt-sheet（幕なし）    → 下へ
 * 親ごと外れたとき（画面ごと移った）は動かさない。自動操作のブラウザ（E2E）と、動きを減らす設定では何もしない。
 */
const DUR = 200   // style.css の --pt-out-dur と同じ
const SHEETS = '.modal-sheet, .pt-sheet, .name-modal-sheet, .feedback-sheet'

type ExitKind = 'page' | 'backdrop' | 'sheet'

function _kind(el: Element): ExitKind | null {
  const c = el.classList
  if (!c) return null
  if (c.contains('pt-out')) return null
  if (c.contains('pt-page')) return 'page'
  if (c.contains('modal-overlay') || c.contains('pt-fade') || c.contains('name-modal-overlay') || c.contains('feedback-overlay')) return 'backdrop'
  if (c.contains('pt-sheet')) return 'sheet'
  return null
}

// 外されると中のスクロール位置が消えるので、スクロールのたびに覚えておく（要素が消えれば一緒に消える）
const _scrolls = new WeakMap<Element, number>()
function _rememberScroll(e: Event): void {
  const t = e.target
  if (t instanceof Element) _scrolls.set(t, t.scrollTop)
}
function _restoreScroll(root: Element): void {
  const all = [root, ...root.querySelectorAll('*')]
  for (const el of all) { const top = _scrolls.get(el); if (top) el.scrollTop = top }
}

export function _play(el: Element, parent: Node, next: Node | null): boolean {
  const kind = _kind(el)
  if (!kind) return false
  if (parent instanceof Element && parent.querySelector(':scope > [data-pt-swap]')) return false   // 同じ場所へ入れ替わった（数の入力の前後送り）
  el.classList.add('pt-out', `pt-out-${kind}`)
  if (kind === 'backdrop') {
    const inner = el.querySelector(SHEETS)
    const dlg = inner ? null : el.querySelector('.pt-dialog')
    if (inner) inner.classList.add('pt-out-down')
    else if (dlg) dlg.classList.add('pt-out-sink')
  }
  el.setAttribute('inert', '')
  el.setAttribute('aria-hidden', 'true')
  parent.insertBefore(el, next && next.parentNode === parent ? next : null)
  _restoreScroll(el)
  setTimeout(() => el.remove(), DUR + 40)
  return true
}

export function installExitMotion(): void {
  if (typeof MutationObserver !== 'function' || typeof document === 'undefined') return
  if (typeof navigator !== 'undefined' && navigator.webdriver) return
  const reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
  document.addEventListener('scroll', _rememberScroll, { capture: true, passive: true })
  const mo = new MutationObserver(records => {
    if (reduce?.matches) return
    for (const r of records) {
      if (!r.target.isConnected) continue   // 親ごと外れた（画面ごと移った）
      for (const n of r.removedNodes) {
        if (!(n instanceof Element) || n.isConnected) continue   // 動かしただけ（並べ替え）
        _play(n, r.target, r.nextSibling)
      }
    }
  })
  mo.observe(document.body, { childList: true, subtree: true })
}
