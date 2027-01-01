import { ref, nextTick } from 'vue'

/**
 * 画面の行き来（戻る・再読み込み）の仕組み。ただ1つ（User 2026-12-05「どの画面でも前の画面に戻りたい」）。
 *
 * 開いているもの（画面・シート・確認）を開いた順に積む（層）。層を開くたびにブラウザの履歴を1つ足し、
 * その履歴に「その時に開いていた層の名前の並び」を持たせる。
 *   - 端末の戻る: ブラウザが1つ前の履歴へ戻る → その並びより上に開いている層を閉じる。
 *     画面ごとに「戻ったらどこへ」を決めない。直前に開いていたところへ戻る。
 *   - ボタンで閉じた層の履歴は残る（すぐ消すと、続けて開いた層の履歴と取り違える）。
 *     戻るでそこへ着いて閉じるものが無ければ、もう1つ戻って読み飛ばす。次に何かを開くときは上書きして使う。
 *   - 再読み込み: ブラウザは履歴とその並びを持ったまま。名前から画面を開き直す（registerRestorer）。
 *
 * Android の Chrome は利用者の操作なしで足した履歴の手前を、戻るで読み飛ばす。層を開くのは
 * ほとんどタップの中なので、その場で1つ足せば読み飛ばされない（以前の「受け皿」を戻るの中で積む方式は、
 * 続けて戻るとアプリが閉じていた）。
 *
 * 層の名前（key）: 再読み込みで開き直す画面は「名前」か「名前:引数」（例 'sub:sessions'・'person:abc'）。
 * 開き直さないシート・確認は既定の 'layer'。
 */

/** 開いている層（画面・シート・確認）。close は閉じる操作、key は層の名前 */
export interface NavLayer { close: () => void, key: string }
/** 履歴に持たせる、その時に開いていた層の名前の並び（ブラウザが持つので中身は unknown） */
interface NavState { pt: 2, keys: unknown[], root?: boolean }

const _layers: NavLayer[] = []
export const modalLayerCount = ref(0)
/** ホームの2画面のどちらにいたか（0: ホーム / 1: メニュー）。棚卸などから戻ったとき用。アプリを開き直せば 0 から */
export const homePage = ref(0)

const ROOT = { pt: 2, keys: [], root: true }
function _cur(): NavState | null {
  try {
    const s: unknown = history.state
    if (typeof s !== 'object' || s === null || !('pt' in s) || s.pt !== 2 || !('keys' in s) || !Array.isArray(s.keys)) return null
    return { pt: 2, keys: s.keys, root: 'root' in s && !!s.root }
  } catch { return null }
}
const _keys = (): string[] => _layers.map(l => l.key)
function _prefixOk(a: readonly unknown[], b: readonly unknown[], n: number): boolean { for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false; return true }
function _write(keys: readonly unknown[], replace: boolean): void {
  try {
    const st = { pt: 2, keys }
    if (replace) history.replaceState(st, '')
    else history.pushState(st, '')
  } catch { /* 履歴を触れない環境でも層は動く */ }
}

/**
 * 層を積む。開いたとき（mount・開くフラグが立ったとき）に呼ぶ。
 * close は閉じる操作（確認を挟む層は確認を出すだけでよい）
 */
export function pushModalLayer(close: () => void, opts: { key?: string } = {}): { layer: NavLayer, release: () => void } {
  const key = opts.key || 'layer'
  const pre = _keys()
  const layer: NavLayer = { close, key }
  _layers.push(layer)
  modalLayerCount.value = _layers.length
  const cur = _cur()
  const i = pre.length
  if (cur && cur.keys.length > i && _prefixOk(cur.keys, pre, i)) {
    // 今の履歴が同じ並びの続きを持っている（再読み込みで開き直した・閉じて同じものを開き直した）→ そのまま使う。
    // 違うものを持っている（ボタンで閉じた層の履歴）→ 上書きして使う
    if (cur.keys[i] !== key) _write([...pre, key], true)
  } else {
    _write([...pre, key], false)
  }
  return {
    layer,
    release: () => {
      const at = _layers.indexOf(layer)
      if (at >= 0) _layers.splice(at, 1)
      modalLayerCount.value = _layers.length
    },
  }
}

/** 層の名前を変える（中で切り替える画面: 履歴のタブ・業務の一覧｜カレンダーなど）。今の履歴にも書く */
export function setLayerKey(layer: NavLayer, key: string): void {
  const i = _layers.indexOf(layer)
  if (i < 0 || layer.key === key) return
  layer.key = key
  const cur = _cur()
  if (cur && cur.keys.length > i && _prefixOk(cur.keys, _keys(), i)) {
    const keys = [...cur.keys]; keys[i] = key
    _write(keys, true)
  }
}

export function isTopModalLayer(layer: NavLayer): boolean {
  return _layers[_layers.length - 1] === layer
}

/** いちばん上の層を閉じたら true（Escape・テスト用） */
export function consumeModalLayerBack(): boolean {
  const top = _layers[_layers.length - 1]
  if (!top) return false
  try { top.close() } catch { /* 閉じる処理の失敗で戻るを壊さない */ }
  return true
}

/** 開いている層の名前の並び（テスト・再読み込みの確かめ用） */
export function openLayerKeys(): string[] { return _keys() }

// ── 戻る ────────────────────────────────────────────────────────────────
let _allowExit = false
export function allowExit(): void { _allowExit = true }

/**
 * 端末・ブラウザの戻る（popstate）。App が受けて呼ぶ。
 * hooks:
 *   blocked: 閉じてはいけない画面（取込の途中など）が開いている → 何も閉じず、履歴を戻す
 *   onRoot:  何も開いていないところ（ホーム）でさらに戻った（終了の確認）
 */
export function handleBack({ blocked, onRoot }: { blocked?: () => boolean, onRoot?: () => void } = {}): void {
  if (_allowExit) return
  const open = _keys()
  if (blocked?.()) { _write(open, false); return }
  const cur = _cur()
  const target = cur ? cur.keys : []
  let p = 0
  while (p < target.length && p < open.length && target[p] === open[p]) p++
  if (open.length > p) {
    const closing = _layers.slice(p).reverse()
    for (const l of closing) { try { l.close() } catch { /* 1つの失敗で残りを止めない */ } }
    nextTick(() => {
      if (_allowExit) return
      // 閉じる前に確かめる層（入れた数が残っている など）は開いたまま。履歴を戻しておく
      if (_layers.length > p) _write(_keys(), false)
      // 1つ閉じたら下の層も一緒に閉じた（シートを閉じると品目の情報も閉じる など）。今の履歴を開いているものに合わせる
      else if (_layers.length < p) _write(_keys(), true)
    })
    return
  }
  // 閉じるものが無い = ボタンで閉じた層の履歴。もう1つ戻って読み飛ばす
  if (cur && !cur.root && target.length > 0) { try { history.back() } catch { /* 端末が対応しない・利用者が取り消した */ } return }
  // 何も開いていないところ（ホーム）でさらに戻った
  onRoot?.()
}

/**
 * 起動時: 今の履歴が無ければ root にする。タップがあれば root の上に受け皿を1つ足す
 * （ホームで戻ったときに終了の確認を出すため。操作の中で足すので読み飛ばされない）。
 */
export function initNavHistory(): void {
  if (!_cur()) { try { history.replaceState(ROOT, '') } catch { /* 端末が対応しない・利用者が取り消した */ } }
}
/** 今いるのが root（いちばん下の履歴）なら、受け皿を1つ足す。タップ・キーの中で呼ぶ／ホームで戻ったあとに呼ぶ */
export function armRootGuard(): void {
  const cur = _cur()
  if (_allowExit || (cur && !cur.root)) return
  _write(_keys(), false)
}
export function isAtRoot(): boolean { const c = _cur(); return !c || !!c.root }

/** ログアウトしたとき: 開いていた画面を忘れる。次にログインした人はホームから始まる（User 2027-01-01） */
export function forgetScreens(): void {
  homePage.value = 0
  // 空の並びではなく「履歴が無い」に戻す。次の起動は、アプリを開き直したのと同じ扱い（進行中の棚卸へも入れる）
  try { history.replaceState(null, '') } catch { /* 履歴を触れない環境 */ }
}

// ── 再読み込みで開き直す ─────────────────────────────────────────────────
type Restorer = (arg: string) => void
const _restorers = new Map<string, Restorer>()   // 名前 → (引数) => void
/** 名前の層を開く手段を登録する（画面を開く部品が setup で呼ぶ）。解除関数を返す */
export function registerRestorer(name: string, fn: Restorer): () => void {
  _restorers.set(name, fn)
  return () => { if (_restorers.get(name) === fn) _restorers.delete(name) }
}
let _restoring: Promise<void> | null = null
/**
 * 今の履歴の並びのとおりに層を開き直す。開けないもの（シート・確認）に来たらそこで止める。
 * 何度呼んでもよい（もう開いている層は飛ばす）。
 */
export function restoreLayers(): Promise<void> {
  if (_restoring) return _restoring
  _restoring = (async () => {
    const want = _cur()?.keys ?? []
    for (let i = 0; i < want.length; i++) {
      const k = want[i]
      if (typeof k !== 'string') break   // 名前でないものは開き直せない
      if (_layers[i]?.key === k) continue
      if (_layers.length !== i) break
      const at = k.indexOf(':')
      const name = at < 0 ? k : k.slice(0, at)
      const fn = _restorers.get(name)
      if (!fn) break
      try { fn(at < 0 ? '' : k.slice(at + 1)) } catch (e) { console.warn('[nav] restore failed:', k, e); break }
      let ok = false
      for (let t = 0; t < 30 && !ok; t++) { await nextTick(); await new Promise(r => setTimeout(r, 10)); ok = _layers[i]?.key === k }
      if (!ok) break
    }
  })().finally(() => { _restoring = null })
  return _restoring
}

/** テスト用: 状態を初めに戻す */
export function _resetNav(): void { _layers.length = 0; modalLayerCount.value = 0; homePage.value = 0; _allowExit = false; _restorers.clear() }
