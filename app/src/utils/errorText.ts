import { isRecord } from '../composables/configShape.js'

/** 人が読む文でないもの: 状態番号だけの答えと、ブラウザの通信の失敗（Chrome・Safari・Firefox） */
const RAW = /^(HTTP \d+|Failed to fetch|Load failed|NetworkError.*|The network connection was lost\.?|The Internet connection appears to be offline\.?)$/

/** 投げられた値の文面。文字の message が無い・人が読む文でないときは既定の文 */
export function errorText(e: unknown, fallback: string): string {
  const m = isRecord(e) && typeof e.message === 'string' ? e.message : ''
  return m && !(fallback && RAW.test(m)) ? m : fallback
}
