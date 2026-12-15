// 品質の測定: 本番の依存のライセンス（SUPP-09）。lockfile の license を quality/license-allow.json と照らす。
// 本番の依存 = lockfile の packages のうち dev・devOptional でないもの。license が無い・読めないものは「不明」
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const LICENSE_ALLOW = 'quality/license-allow.json'

/** SPDX の式（OR・AND・括弧）を許可の一覧で判定する。読めない式は false */
export function allowedSpdx(expr, allow) {
  const s = String(expr ?? '').trim()
  if (!s) return false
  const top = (sep) => {
    const parts = []
    let depth = 0, last = 0
    const re = new RegExp(`\\s+${sep}\\s+`, 'g')
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(') depth++
      else if (s[i] === ')') depth--
      else if (depth === 0) {
        re.lastIndex = i
        const m = re.exec(s)
        if (m && m.index === i) { parts.push(s.slice(last, i)); last = i + m[0].length; i = last - 1 }
      }
    }
    return parts.length ? [...parts, s.slice(last)] : null
  }
  const or = top('OR')
  if (or) return or.some((p) => allowedSpdx(p, allow))
  const and = top('AND')
  if (and) return and.every((p) => allowedSpdx(p, allow))
  if (s.startsWith('(') && s.endsWith(')')) return allowedSpdx(s.slice(1, -1), allow)
  return allow.includes(s)
}

/** { pass, checked, outside: [{ pkg, license }], unknown: [pkg] } */
export function checkLicenses(root) {
  const cfg = JSON.parse(readFileSync(join(root, LICENSE_ALLOW), 'utf8'))
  const outside = [], unknown = []
  let checked = 0
  for (const lf of cfg.lockfiles) {
    const p = join(root, lf)
    if (!existsSync(p)) { unknown.push(lf); continue }
    for (const [k, v] of Object.entries(JSON.parse(readFileSync(p, 'utf8')).packages ?? {})) {
      if (!k || v.dev || v.devOptional || v.link) continue
      checked++
      const name = `${lf.split('/')[0]}:${k.replace(/^.*node_modules\//, '')}`
      if (typeof v.license !== 'string' || !v.license.trim()) unknown.push(name)
      else if (!allowedSpdx(v.license, cfg.allow)) outside.push({ pkg: name, license: v.license })
    }
  }
  return { pass: outside.length === 0 && unknown.length === 0, checked, outside, unknown }
}
