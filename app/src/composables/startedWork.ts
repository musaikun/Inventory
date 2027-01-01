// 今「作業を開始」した業務。詳細（TaskFlow）が入れ、ホームが今日の「作業中」へ移して見せる
import { ref } from 'vue'

export const startedId = ref('')
let _t: ReturnType<typeof setTimeout> | undefined
export function noteStarted(id: string): void {
  startedId.value = id
  clearTimeout(_t)
  _t = setTimeout(() => { startedId.value = '' }, 2000)
}
