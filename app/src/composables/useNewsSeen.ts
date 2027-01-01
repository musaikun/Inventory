// アプリからのお知らせを、ベルの数から外すために覚える（UX-001）。消えるのは数だけで、中身は片づくまで一覧に残る。端末ごと
import { ref } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

function _read(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.newsOpened) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch { return [] }
}

export function useNewsSeen() {
  const seen = ref(new Set(_read()))
  /** 今出ているものを全部見た。もう出ていないものは忘れる */
  function see(keys: readonly string[]) {
    if (keys.every(k => seen.value.has(k))) return
    seen.value = new Set(keys)
    try { localStorage.setItem(STORAGE_KEYS.newsOpened, JSON.stringify(keys)) } catch { /* 覚えられなくても今は消える */ }
  }
  return { seen, see }
}
