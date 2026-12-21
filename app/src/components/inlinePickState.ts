// InlinePick の「今どれが開いているか」（画面に1つだけ開く）
import { ref } from 'vue'

export const openPick = ref<string | null>(null)
let _n = 0
export const nextPickId = (): string => `ip${++_n}`
