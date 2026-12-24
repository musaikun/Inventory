// やることの時刻の意味（UX-001）。'by'＝その時刻までに・'from'＝その時刻から・null＝意味を決めていない今までの記録。
// 終わりの時刻がある「までに」は成り立たないので「から」として扱う（App と Worker が同じく読む）
export type TimeMode = 'by' | 'from'

export function timeModeOf(mode: unknown, due: unknown, end: unknown): TimeMode | null {
  if (!due || (mode !== 'by' && mode !== 'from')) return null
  return end ? 'from' : mode
}

/** 遅れを数える時刻。始まりだけの「から」はその日のうち（null） */
export function lateTime(due: string | null | undefined, end: string | null | undefined, mode: unknown): string | null {
  if (!due) return null
  if (end && end > due) return end
  return mode === 'from' ? null : due
}

/** 画面の言葉（15:00までに・15:00から・15:00〜16:00）。時刻の文字の整え方は呼ぶ側が渡す */
export function timeWords(due: string | null | undefined, end: string | null | undefined, mode: unknown, fmt: (s: string) => string = s => s): string {
  if (!due) return ''
  if (end) return `${fmt(due)}〜${fmt(end)}`
  return fmt(due) + (mode === 'by' ? 'までに' : mode === 'from' ? 'から' : '')
}
