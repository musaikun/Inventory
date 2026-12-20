// 完了した棚卸を「続きから再開」できる期間（3日間 または 次の棚卸の完了まで）。
// 画面は components/SessionDetailPage.vue
import { computed } from 'vue'

/** 期間を決めるのに読むスナップショットの欄 */
export interface SnapshotTimes {
  locked?: boolean
  savedAt?: string | number | null
  date?: string
  sessionId?: string
}

export function useCorrectionWindow(snapshot: () => SnapshotTimes, getSnapshots: () => readonly SnapshotTimes[]) {
  const CORRECTION_DAYS = 3

  const isLocked = computed(() => {
    if (snapshot().locked) return true   // 恒久ロック（新しい棚卸の完了で確定済み）
    const savedAt = new Date(snapshot().savedAt ?? snapshot().date ?? NaN)
    if (Date.now() - savedAt.getTime() > CORRECTION_DAYS * 86400_000) return true
    return getSnapshots().some(s =>
      s.sessionId !== snapshot().sessionId &&
      new Date(s.savedAt ?? s.date ?? NaN) > savedAt
    )
  })

  const correctionDaysRemaining = computed(() => {
    if (isLocked.value) return 0
    const savedAt   = new Date(snapshot().savedAt ?? snapshot().date ?? NaN)
    const remaining = CORRECTION_DAYS * 86400_000 - (Date.now() - savedAt.getTime())
    return Math.max(0, Math.ceil(remaining / 86400_000))
  })

  return { isLocked, correctionDaysRemaining }
}
