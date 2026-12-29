// @vitest-environment node
// ボタンの色は紺の1色（設定では選ばせない・User 2026-12-29）。上に載る文字が読めるか（WCAG 4.5:1）
import { it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
const css = readFileSync(new URL('./style.css', import.meta.url), 'utf8').split('.theme-order')[0]
const pick = n => css.match(new RegExp(`--${n}:\\s*(#[0-9a-f]{3,6});`))[1].replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3')
const lum = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
it('ボタンはアイコンの紺より少し明るく、文字は 4.5:1 以上', () => {
  expect(lum(pick('accent'))).toBeGreaterThan(lum(pick('icon')))
  expect(ratio(pick('accent'), pick('on-accent'))).toBeGreaterThanOrEqual(4.5)
  expect(ratio(pick('accent-ink'), pick('bg'))).toBeGreaterThanOrEqual(4.5)
  expect(ratio(pick('icon'), '#ffffff')).toBeGreaterThanOrEqual(4.5)
  expect(css).not.toContain('data-accent')
})
