// アプリが自動で出したお知らせを、いま「まだ」に戻してよいか（UX-001・User 2026-12-26）。
// 途中の棚卸・発注を完了・破棄したあとに戻しても、アプリがまた済みにするだけなので、取り消しを出さない。
// 続いている間に間違えて済みにしたものだけ戻せる。useTasks と useAutoTasks の両方が読む
import { shallowRef } from 'vue'
import { AUTO_BY, stillWanted, type AutoState, type AutoTaskRow } from '../services/autoTasks.js'

/** 最後に決めたときの店の様子（まだ決めていなければ null） */
export const autoState = shallowRef<AutoState | null>(null)
export const canReopenAuto = (t: AutoTaskRow, all: readonly AutoTaskRow[]): boolean => !!autoState.value && stillWanted(autoState.value, t, all)
export { AUTO_BY }
