/**
 * 端末・ブラウザの戻ると、アプリの終了の確認。App.vue から移した（TS-001 段階A）。
 * 開いたもの（画面・シート・確認）は開いた順に層として積まれ、それぞれ履歴を1つ持つ（nav.js）。
 * 戻るはブラウザが1つ前の履歴へ戻るのを受け、その時より上に開いているものを閉じる（どの画面でも直前へ）。
 * 層の登録は各部品（useEscapeKey・useLayerWhile）と、App.vue の「App の層」。
 * ホームで何も開いていないところで戻ると、終了の確認を出す（showExitConfirm。シートは App.vue が描く）。
 */
import { ref, onMounted, onUnmounted } from 'vue'
import { handleBack, initNavHistory, armRootGuard, allowExit, isAtRoot } from './nav.js'
import { isBackBlocked } from './appMenuState.js'

export function useBackButton({ showToast }: { showToast: (msg: string, duration?: number, type?: string) => void }) {
  // 終了確認。閉じるものが無いところまで戻ったら、いきなり離れずにここで一度止める。
  const showExitConfirm = ref(false)
  // true のあいだ戻るを横取りせず、そのままブラウザに通す（＝アプリを離れる）。
  let _exitHintTimer: ReturnType<typeof setTimeout> | undefined

  function onCancelExit(): void { showExitConfirm.value = false }

  function onConfirmExit(): void {
    showExitConfirm.value = false
    allowExit()
    // 受け皿とその手前を戻ってアプリを離れる。webアプリは自分でウィンドウを閉じられないので、
    // 「履歴を戻り切る」以外に出口が無い。
    const atRoot = isAtRoot()
    if (!atRoot) history.back()
    setTimeout(() => history.back(), atRoot ? 0 : 80)
    // ホーム画面から起動した PWA など、手前に履歴が無い環境では上の戻るが空振りする。
    // その場合はまだ生きているので、端末の戻るで抜けられることを伝える（戻るはそのまま通る）。
    clearTimeout(_exitHintTimer)
    _exitHintTimer = setTimeout(() => showToast('端末の戻るをもう一度押すと終了します', 4000, 'default'), 500)
  }

  function _onBrowserBack(): void {
    handleBack({
      // 閉じると復旧できなくなるモーダル（取込の結果不明・取消必須）が開いているあいだは何も閉じない
      blocked: isBackBlocked,
      onRoot: () => {
        showExitConfirm.value = !showExitConfirm.value   // 確認が出ているときの戻る＝やめる
        armRootGuard()
      },
    })
  }

  onMounted(() => {
    initNavHistory()
    window.addEventListener('popstate', _onBrowserBack)
    // ホームのいちばん下の履歴の上に受け皿を1つ（タップの中で足すので Android でも読み飛ばされない）。
    // ホームで戻ったときに、アプリを離れる前に終了の確認を出すため
    window.addEventListener('click', armRootGuard, { capture: true, passive: true })
  })
  onUnmounted(() => {
    window.removeEventListener('popstate', _onBrowserBack)
    window.removeEventListener('click', armRootGuard, { capture: true })
  })

  return { showExitConfirm, onCancelExit, onConfirmExit }
}
