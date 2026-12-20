// 数量シートの数の打ち方（テンキー・PCのキーボード・足し算のボタン）。
// 画面は components/ConfirmModal.vue
import { ref, onMounted, onUnmounted } from 'vue'

export interface QtyPadHooks {
  /** Enter（確定） */
  onEnter: () => void
  /** Escape（閉じる） */
  onEscape: () => void
}

// ── プリセット数量ボタン ───────────────────────────────────────────────────────
export const PRESETS = [0.1, 0.5, 1, 5, 10]  // 小数を含む加算
export function presetLabel(n: number) { return n < 0 ? `−${Math.abs(n)}` : `+${n}` }

export function useQtyPad(initialQty: number | null, hooks: QtyPadHooks) {
  const qty      = ref(initialQty != null ? String(initialQty) : '')
  const hasError = ref(false)

  // ── テンキー入力 ─────────────────────────────────────────────────────────────
  function numpadDigit(d: string) {
    const s = String(qty.value)
    if (s === '0') qty.value = d
    else           qty.value = s + d
    hasError.value = false
  }

  function numpadDot() {
    const s = String(qty.value)
    if (!s.includes('.')) qty.value = (s || '0') + '.'
  }

  function numpadBack() {
    const s = String(qty.value)
    qty.value = s.length <= 1 ? '' : s.slice(0, -1)
  }

  function numpadClear() {
    qty.value      = ''
    hasError.value = false
  }

  // ── PCキーボード対応 ─────────────────────────────────────────────────────────
  function handleKeydown(e: KeyboardEvent) {
    // 単位入力欄にフォーカス中は Enter / Escape のみ処理して他は通常通り
    if (e.target instanceof HTMLElement && e.target.tagName === 'INPUT') {
      if (e.key === 'Enter')  { e.preventDefault(); hooks.onEnter() }
      if (e.key === 'Escape') { e.preventDefault(); hooks.onEscape() }
      return
    }
    if (e.key === 'Enter')     { e.preventDefault(); hooks.onEnter() }
    else if (e.key === 'Escape')    { e.preventDefault(); hooks.onEscape() }
    else if (e.key === 'Backspace') { e.preventDefault(); numpadBack() }
    else if (e.key === 'Delete')    { e.preventDefault(); numpadClear() }
    else if (/^[0-9]$/.test(e.key)) numpadDigit(e.key)
    else if (e.key === '.')         numpadDot()
  }

  onMounted(()   => document.addEventListener('keydown', handleKeydown))
  onUnmounted(() => document.removeEventListener('keydown', handleKeydown))

  function addPreset(n: number) {
    const current  = parseFloat(qty.value) || 0
    const result   = Math.round((current + n) * 10000) / 10000
    qty.value      = String(result)
    hasError.value = false
  }

  return { qty, hasError, numpadDigit, numpadDot, numpadBack, numpadClear, addPreset }
}
