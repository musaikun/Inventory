// ボタンの色（設定で選ぶ・端末ごと）。色の値と文字の読みやすさも見る
import { it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = f => readFileSync(join(process.cwd(), 'src', f), 'utf8')
const lum = h => { const v = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] }
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const full = h => (h.length === 4 ? '#' + [...h.slice(1)].map(c => c + c).join('') : h)
beforeEach(() => { localStorage.clear(); vi.resetModules(); delete document.documentElement.dataset.accent })

it('既定はからし。選ぶとその場で替わり、次に開いても残る。知らない値は既定に戻す', async () => {
  let A = await import('./useAccent')
  A.installAccent()
  expect(document.documentElement.dataset.accent).toBe('mustard')
  A.setAccent('crimson')
  expect(document.documentElement.dataset.accent).toBe('crimson')
  vi.resetModules(); A = await import('./useAccent')
  expect(A.accent.value).toBe('crimson')
  A.setAccent('blue')
  expect(A.accent.value).toBe('mustard')
})
it('どの色も、塗りの上の文字と白地の上の濃い色が読める（4.5以上）。設定の見本は実際の色と同じ', async () => {
  const { ACCENTS } = await import('./useAccent')
  const css = read('style.css'), pick = read('components/AccentPick.vue')
  for (const { id } of ACCENTS) {
    const block = id === 'mustard' ? css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {'))) : css.match(new RegExp(`data-accent=${id}\\] \\{([^}]*)\\}`))[1]
    const v = n => full(block.match(new RegExp(`${n}:\\s*(#[0-9a-f]+)`))[1])
    expect(ratio(v('--accent'), v('--on-accent')), id).toBeGreaterThanOrEqual(4.5)
    expect(ratio(v('--accent-ink'), '#ffffff'), id).toBeGreaterThanOrEqual(4.5)
    expect(pick).toContain(`.${id} { background: ${v('--accent')}; }`)
  }
})
it('設定で色を押すと全画面の色が替わり、選んだものに印が付く。お気に入りの星は黄色で塗る', async () => {
  const { createApp, h, nextTick } = await import('vue')
  const Pick = (await import('../components/AccentPick.vue')).default, Icon = (await import('../components/LineIcon.vue')).default
  const el = document.createElement('div')
  const app = createApp({ render: () => [h(Pick), h(Icon, { name: 'star', tone: true, id: 'star' })] })
  app.mount(el)
  const radios = () => [...el.querySelectorAll('[role=radio]')]
  radios()[2].click(); await nextTick()
  expect(document.documentElement.dataset.accent).toBe('grass')
  expect(radios().map(b => b.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true', 'false', 'false'])
  const star = el.querySelector('#star')
  expect(star.getAttribute('class')).toContain('lucide-star-icon')
  expect(star.getAttribute('style')).toContain('--tone-mustard')
  app.unmount()
})
