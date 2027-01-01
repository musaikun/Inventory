// 文の中の URL・メールアドレス・電話番号を、押して開ける部分に分ける。開けるのは http・https・mailto・tel だけ（ほかの形は文字のまま）
export interface TextPart { text: string, href?: string }

// URL は英数字と記号だけを拾う（「https://…を見て」と続けて書いても、日本語の前で切る）
const FIND = /https?:\/\/[\w\-.~:/?#[\]@!$&'()*+,;=%]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\+?\d[\d-]{8,}\d/gi

/** 文の終わりの記号は URL に入れない。「(https://…)」の閉じかっこも、開きが無ければ外す */
function _trim(url: string): string {
  const s = url.replace(/[.,:;!?'*]+$/, ''), last = s.slice(-1)
  const open = last === ')' ? '(' : last === ']' ? '[' : ''
  return open && s.split(open).length < s.split(last).length ? _trim(s.slice(0, -1)) : s
}
function _web(s: string): string {
  try { return new URL(s).href } catch { return '' }
}
/** 国内の電話番号（0 で始まる10〜11桁）か、+81 の番号。日付・商品コードは拾わない */
const _phone = (s: string): string => (/^(?:0\d{9,10}|\+81\d{9,10})$/.test(s.replace(/-/g, '')) && !s.includes('--') ? `tel:${s.replace(/-/g, '')}` : '')

export function textParts(text: string): TextPart[] {
  const out: TextPart[] = []
  let at = 0
  for (const m of text.matchAll(FIND)) {
    const web = /^https?:/i.test(m[0]), s = web ? _trim(m[0]) : m[0], i = m.index ?? 0
    // 英数字の並びの途中（伝票番号など）からは始めない・終わらない
    const inside = /[\w-]/.test(text.charAt(i - 1)) || (!web && /[\w-]/.test(text.charAt(i + s.length)))
    const href = web ? _web(s) : inside ? '' : s.includes('@') ? `mailto:${s}` : _phone(s)
    if (!href) continue
    if (i > at) out.push({ text: text.slice(at, i) })
    out.push({ text: s, href })
    at = i + s.length
  }
  if (at < text.length) out.push({ text: text.slice(at) })
  return out
}
