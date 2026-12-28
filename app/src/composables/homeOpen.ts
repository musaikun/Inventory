// ホームの欄を開いているか（UX-001・User 2026-12-28）。欄ごとに端末へ覚え、次に開いたときも同じにする
import { ref } from 'vue'
import { isRecord } from './configShape.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

export type HomeSectionKey = 'past' | 'events' | 'today' | 'offer' | 'none' | 'others' | 'done' | 'prog' | 'routine' | 'future' | 'someday'
/** 初めから開いておく欄。ほかは件数だけ見せて閉じておく */
const FIRST_OPEN: readonly HomeSectionKey[] = ['past', 'today', 'offer']

function read(): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.homeOpen) ?? '{}')
    return isRecord(v) ? v : {}
  } catch { return {} }
}

export function useHomeOpen(key: HomeSectionKey) {
  const saved = read()[key]
  const open = ref(typeof saved === 'boolean' ? saved : FIRST_OPEN.includes(key))
  function toggle() {
    open.value = !open.value
    try { localStorage.setItem(STORAGE_KEYS.homeOpen, JSON.stringify({ ...read(), [key]: open.value })) } catch { /* 覚えられなくても今は開閉できる */ }
  }
  return { open, toggle }
}
