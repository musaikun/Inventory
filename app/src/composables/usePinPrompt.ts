// オーナーの暗証番号を6桁へ（D-036・案A）。4桁の店はホームで知らせる。「あとで」はその日だけ。期限を過ぎたら閉じられない（SessionListPage から分けた）
import { ref, watch } from 'vue'
import { isAuthenticated, pinUpgrade, pinUpgradeOverdue } from './useAuth.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { localDateKey } from '../utils/localDate.js'

function _pinSnoozed(): boolean { try { return localStorage.getItem(STORAGE_KEYS.pinPromptSnooze) === localDateKey() } catch { return false } }

export function usePinPrompt() {
  const pinPrompt = ref(false)
  watch([pinUpgrade, pinUpgradeOverdue, isAuthenticated], ([v, late, auth]) => {
    if (auth && v && (late || !_pinSnoozed())) pinPrompt.value = true
    if (!auth) pinPrompt.value = false   // 変えたあとは「変えました」を見せてから閉じる（v が null になっても閉じない）
  }, { immediate: true })
  function laterPin() {
    try { localStorage.setItem(STORAGE_KEYS.pinPromptSnooze, localDateKey()) } catch { /* 端末に保存できない・読めないときは諦める */ }
    pinPrompt.value = false
  }
  return { pinPrompt, laterPin }
}
