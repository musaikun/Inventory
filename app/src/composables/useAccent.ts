import { ref } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

/**
 * ボタンと選択中の色（端末ごと・User 2026-12-28）。色の値は style.css の --accent（:root[data-accent=…]）。
 * 発注のオレンジ、済みの緑、削除と遅れの赤は意味があるので変えない
 */
export const ACCENTS = [
  { id: 'mustard', label: 'からし' },
  { id: 'crimson', label: 'えんじ' },
  { id: 'grass', label: '若草' },
  { id: 'brown', label: '茶' },
  { id: 'ink', label: '墨' },
] as const
export type AccentId = (typeof ACCENTS)[number]['id']

const known = (v: unknown): AccentId => ACCENTS.find(a => a.id === v)?.id ?? 'mustard'
function _read(): AccentId { try { return known(localStorage.getItem(STORAGE_KEYS.accent)) } catch { return 'mustard' } }
export const accent = ref<AccentId>(_read())
export function installAccent(): void { document.documentElement.dataset.accent = accent.value }
export function setAccent(v: unknown): void {
  accent.value = known(v)
  installAccent()
  try { localStorage.setItem(STORAGE_KEYS.accent, accent.value) } catch { /* 覚えられなくても今は切り替わる */ }
}
