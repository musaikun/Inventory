import { onMounted, onUnmounted, watch } from 'vue'
import { pushModalLayer, isTopModalLayer, setLayerKey, type NavLayer } from './nav.js'

export interface LayerOpts { key?: string | (() => string) }

/**
 * モーダルを閉じる共通の仕組み。Escape キーと、端末・ブラウザの「戻る」の両方に効く。
 *
 * 呼んだコンポーネントは表示中（mount〜unmount）のあいだ「モーダルの層」として積まれる。
 * 戻るは**いちばん上の層を1枚閉じる**（App の _closeTopLayer が最初に見る）。
 * 以前は戻るが画面ごとに書かれた順で判定され、ホームのタブ移動などがモーダルより先に効いて、
 * 各種設定を開いたまま裏の画面が戻っていた（User報告 2026-10-01）。
 * Escape も上の層だけが受ける（重なったモーダルがまとめて閉じない）。
 *
 * @param {() => void} callback 閉じる操作（確認が要るモーダルは確認を出すだけでよい）
 * @param {{ key?: string | (() => string) }} [opts] 再読み込みで開き直す画面の名前（nav.js）
 */
export function useEscapeKey(callback: () => void, opts: LayerOpts = {}): void {
  let layer: NavLayer | null = null
  let release: (() => void) | null = null
  const handler = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    if (layer && !isTopModalLayer(layer)) return
    e.preventDefault()
    callback()
  }
  const keyOf = () => (typeof opts.key === 'function' ? opts.key() : opts.key)
  onMounted(() => {
    ;({ layer, release } = pushModalLayer(callback, { key: keyOf() }))
    if (typeof opts.key === 'function') watch(keyOf, k => { if (layer) setLayerKey(layer, k || 'layer') })
    document.addEventListener('keydown', handler)
  })
  onUnmounted(() => {
    release?.()
    document.removeEventListener('keydown', handler)
  })
}


/**
 * 部品の中で v-if で出すシート・確認（部品ごとではなく、中の一部が開くもの）を、開いている間だけ「モーダルの層」に積む。
 * 端末の戻る・Escape で閉じる。積み忘れると戻るが何も閉じられず、アプリの終了の確認が出てしまう（User報告 2026-12-05・並べ方）。
 * @param {() => any} isOpen 開いているか
 * @param {() => void} close 閉じる操作
 * @param {{ key?: string | (() => string) }} [opts] 再読み込みで開き直す画面の名前（nav.js）
 */
export function useLayerWhile(isOpen: () => unknown, close: () => void, opts: LayerOpts = {}): void {
  let layer: NavLayer | null = null, release: (() => void) | null = null
  const handler = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !layer || !isTopModalLayer(layer)) return
    e.preventDefault(); close()
  }
  const keyOf = () => (typeof opts.key === 'function' ? opts.key() : opts.key)
  const off = () => { release?.(); release = null; layer = null; document.removeEventListener('keydown', handler) }
  watch(() => !!isOpen(), (v) => {
    if (v && !release) { ({ layer, release } = pushModalLayer(close, { key: keyOf() })); document.addEventListener('keydown', handler) }
    else if (!v && release) off()
  }, { immediate: true })
  if (typeof opts.key === 'function') watch(keyOf, k => { if (layer) setLayerKey(layer, k || 'layer') })
  onUnmounted(off)
}
