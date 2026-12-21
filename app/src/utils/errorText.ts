import { isRecord } from '../composables/configShape.js'

/** 投げられた値の文面（`e?.message || 既定`）。文字の message が無ければ既定の文 */
export function errorText(e: unknown, fallback: string): string {
  return (isRecord(e) && typeof e.message === 'string' && e.message) || fallback
}
