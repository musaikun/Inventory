/**
 * 画面の上に短く出す知らせ（トースト）。App.vue から移した（TS-001 段階A）。
 * 見た目は style.css の .toast。呼ぶたびに新しい状態を作る（App に1つ）。
 * type: 'default' | 'success' | 'error' | 'warning' | 'join' | 'leave' | 'update'
 */
import { ref } from 'vue'

export function useToast() {
  const toastMsg  = ref('')
  const toastType = ref('default')
  const toastShow = ref(false)
  let   toastTimer: ReturnType<typeof setTimeout> | undefined

  function showToast(msg: string, duration = 2600, type = 'default'): void {
    clearTimeout(toastTimer)
    toastMsg.value  = msg
    toastType.value = type
    toastShow.value = true
    toastTimer = setTimeout(() => (toastShow.value = false), duration)
  }

  return { toastMsg, toastType, toastShow, showToast }
}
