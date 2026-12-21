/**
 * 棚卸の経過の時計（実働時間・5分動かないと一時停止）。App.vue から移した（TS-001 段階A）。
 * 棚卸の画面にいる間だけ 15 秒ごとに時計を進める。
 */
import { ref, computed, watch, onUnmounted, type Ref } from 'vue'
import { computeActive, type useActiveTimer } from './useActiveTimer.js'
import { useInventory } from './useInventory.js'

/** 経過の時計が読む作業の時間（useActiveTimer が返すもの） */
export type SessionClockTimer = Pick<ReturnType<typeof useActiveTimer>, 'activeMs' | 'lastActivityAt'>

export function useSessionClock({ currentView, activeTimer }: { currentView: Ref<string>, activeTimer: SessionClockTimer }) {
  const { isCompleted } = useInventory()

  const sessionNow = ref(Date.now())
  let _sessionTimer: ReturnType<typeof setInterval> | undefined
  watch(() => currentView.value, (v) => {
    clearInterval(_sessionTimer)
    if (v === 'session') _sessionTimer = setInterval(() => { sessionNow.value = Date.now() }, 15_000)
  }, { immediate: true })
  onUnmounted(() => clearInterval(_sessionTimer))

  // 稼働時間（アイドル除外）と一時停止状態
  const _activeState = computed(() =>
    computeActive(
      { activeMs: activeTimer.activeMs.value, lastActivityAt: activeTimer.lastActivityAt.value },
      sessionNow.value,
    )
  )
  const sessionPaused = computed(() =>
    currentView.value === 'session' && !isCompleted.value && !!activeTimer.lastActivityAt.value && _activeState.value.paused
  )

  const sessionElapsed = computed(() => {
    if (currentView.value !== 'session' || isCompleted.value || !activeTimer.lastActivityAt.value) return null
    const min = Math.floor(_activeState.value.elapsedMs / 60000)
    if (min < 1) return null
    if (min < 60) return `${min}分`
    const h = Math.floor(min / 60), m = min % 60
    return m > 0 ? `${h}時間${m}分` : `${h}時間`
  })

  return { sessionPaused, sessionElapsed }
}
