// 品質の測定: 公開の規約・ポリシーと原文の一致（DOCS-07）。範囲は quality/legal-compare.json に固定する。
// 比べ方: 原文は front matter・引用の記号（>）・HTML のコメント・Markdown の記号（見出し・強調・表・リスト・リンク）を、
// 公開版は head・nav・footer・script・style・タグを外し、行頭の節番号を外してから、空白を全部除いた文字列で比べる
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' }
const lines = (t) => t.split('\n').map((l) => l.replace(/^\s*\d+\.\s*/, ''))
export function mdText(t) {
  // 外したあとの残りが組み合わさって新しいコメントになることがあるので、変わらなくなるまで繰り返す
  let body = t.replace(/^---\n[\s\S]*?\n---\n/, '')
  for (let prev = ''; prev !== body;) { prev = body; body = body.replace(/<!--[\s\S]*?-->/g, '') }
  body = body.replace(/^>\s?/gm, '')
  const plain = body.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*\|?\s*:?-{3,}.*$/gm, '').replace(/[*`#|]/g, ' ').replace(/^\s*[-*]\s+/gm, '')
  return lines(plain).join('').replace(/\s+/g, '')
}
const BLOCK = /^<(script|style|nav|footer)\b/
/** コメントと script・style・nav・footer の塊を外す（正規表現の置き換えではなく前から読む。閉じが無ければ最後まで外す） */
function dropBlocks(t) {
  let out = '', i = 0
  while (i < t.length) {
    const lt = t.indexOf('<', i)
    if (lt < 0) return out + t.slice(i)
    out += t.slice(i, lt)
    const tag = BLOCK.exec(t.slice(lt, lt + 8))?.[1]
    const end = t.startsWith('<!--', lt) ? '-->' : tag ? `</${tag}>` : null
    if (!end) { out += '<'; i = lt + 1; continue }
    const at = t.indexOf(end, lt + 4)
    i = at < 0 ? t.length : at + end.length
  }
  return out
}
export function htmlText(t) {
  let body = t.replace(/<head>[\s\S]*?<\/head>/, '')
  for (let prev = ''; prev !== body;) { prev = body; body = dropBlocks(body) }
  const plain = body.replace(/<\/(p|li|h\d|tr|td|th|div|section|ul|ol|table)>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/[<>]/g, ' ').replace(/&[a-z#0-9]+;/g, (e) => ENT[e] ?? e)
  return lines(plain).join('').replace(/\s+/g, '')
}

/** 1組を比べる。違えば最初の違いの前後（公開している文面なので、そのまま残してよい） */
export function comparePair(mdSrc, htmlSrc, start) {
  const a0 = mdText(mdSrc), b0 = htmlText(htmlSrc)
  const ia = a0.indexOf(start), ib = b0.indexOf(start)
  if (ia < 0 || ib < 0) return { pass: false, why: `start が見つからない（${ia < 0 ? '原文' : '公開版'}）` }
  const a = a0.slice(ia), b = b0.slice(ib)
  if (a === b) return { pass: true, chars: a.length }
  let i = 0
  while (a[i] === b[i]) i++
  return { pass: false, at: i, md_text: a.slice(Math.max(0, i - 20), i + 40), html_text: b.slice(Math.max(0, i - 20), i + 40) }
}

export function compareLegal(root) {
  const cfg = JSON.parse(readFileSync(join(root, 'quality/legal-compare.json'), 'utf8'))
  const pairs = cfg.pairs.map((p) => ({ md: p.md, ...comparePair(readFileSync(join(root, p.md), 'utf8'), readFileSync(join(root, p.html), 'utf8'), p.start) }))
  return { pass: pairs.length > 0 && pairs.every((p) => p.pass), pairs }
}
