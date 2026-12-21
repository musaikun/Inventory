/**
 * 画面の移り変わりは右から入る（D-066）。App.vue から移した（TS-001 段階A）。
 * ホーム・ランディングへ戻るときは動かさない（下にあったものが見えるだけ）。
 * 返す ref が true の 0.4 秒のあいだ、App は #app に pt-view-in を付ける。
 */
import { ref, watch, type Ref } from 'vue'

// 深さが増える（奥へ進む）ときだけ。戻る（浅くなる）ときは動かさない
const _VIEW_DEPTH: Readonly<Record<string, number>> = { landing: 0, auth: 1, 'staff-join': 1, 'delete-account': 1, 'ai-connect': 1, sessions: 1, history: 2, session: 2, 'guest-result': 2, 'session-detail': 3 }

/** @param currentView App の今の画面 */
export function useViewIn(currentView: Ref<string>): Ref<boolean> {
  const viewIn = ref(false)
  let _viewInT: ReturnType<typeof setTimeout> | undefined
  watch(currentView, (to, from) => {
    if (!from || (_VIEW_DEPTH[to] ?? 2) <= (_VIEW_DEPTH[from] ?? 2)) return
    viewIn.value = true
    clearTimeout(_viewInT); _viewInT = setTimeout(() => { viewIn.value = false }, 400)
  })
  return viewIn
}
