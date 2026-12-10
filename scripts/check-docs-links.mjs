#!/usr/bin/env node
// docs/・ルートの Markdown にある相対リンク（ファイル）の切れを検出する。
// 見出しへのリンク（`file.md#見出し`・`#見出し`）は、その見出しが今もあるかも見る（GitHub の見出し ID の作り方）。
// 外部URLは対象外。
// あわせて AGENTS.md「主要ファイル」のツリーに載ったファイルが実在するか、
// セッション記録（docs/quality-foundation/sessions/）のファイル名が決まった形か（D-033）を見る。
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// URL の pathname は Windows で /C:/… になり日本語も %エンコードのまま残るので、fileURLToPath で直す（STD-001 §3-J）
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const files = ['CLAUDE.md', 'AGENTS.md', 'README.md']
const walk = (d) => {
  for (const n of readdirSync(join(root, d))) {
    const p = join(d, n)
    if (statSync(join(root, p)).isDirectory()) walk(p)
    else if (p.endsWith('.md')) files.push(p)
  }
}
walk('docs')

const broken = []
// GitHub の見出し ID: 小文字にし、文字・数字・空白・-・_ 以外を消し、空白を - に。同じ ID は -1, -2 …
const anchorCache = new Map()
const anchorsOf = (abs) => {
  if (anchorCache.has(abs)) return anchorCache.get(abs)
  const ids = new Set()
  const seen = new Map()
  const body = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '').replace(/```[\s\S]*?```/g, '')
  for (const h of body.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const base = h[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim().toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '').replace(/\s/g, '-')
    const n = seen.get(base) || 0
    ids.add(n ? `${base}-${n}` : base)
    seen.set(base, n + 1)
  }
  for (const a of body.matchAll(/<a\s+(?:name|id)="([^"]+)"/g)) ids.add(a[1])
  anchorCache.set(abs, ids)
  return ids
}
for (const f of files) {
  const text = readFileSync(join(root, f), 'utf8').replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const [target, hash] = m[1].split('#')
    if (/^[a-z]+:/i.test(target)) continue
    const abs = target ? resolve(root, dirname(f), decodeURI(target)) : join(root, f)
    if (target && !existsSync(abs)) { broken.push(`${f}: ${m[1]}`); continue }
    if (hash && abs.endsWith('.md') && !anchorsOf(abs).has(decodeURIComponent(hash).toLowerCase())) broken.push(`${f}: ${m[1]}（見出しが無い）`)
  }
}
// AGENTS.md の主要ファイル一覧（```ツリー```）
// Windows の checkout（改行 CRLF）でも読めるよう、改行を LF にそろえてから見る
const agents = readFileSync(join(root, 'AGENTS.md'), 'utf8').replace(/\r\n/g, '\n')
const tree = agents.match(/## 主要ファイル[\s\S]*?```\n([\s\S]*?)```/)
if (!tree) broken.push('AGENTS.md: 「主要ファイル」のツリーが見つからない')
else {
  const stack = []
  for (const line of tree[1].split('\n')) {
    const m = line.match(/^( *)(\S+)/)
    if (!m) continue
    const depth = m[1].length / 2
    const name = m[2]
    stack.length = depth
    const path = [...stack, name].join('').replace(/\/$/, '')
    if (name.endsWith('/')) { stack[depth] = name; continue }
    if (!existsSync(join(root, path))) broken.push(`AGENTS.md 主要ファイル: ${path} が無い`)
  }
}

// セッション記録のファイル名: YYYY-MM-DD-HHMM-<slug>.md（UTC・slugは英小文字・数字・ハイフン）
const SESSIONS = 'docs/quality-foundation/sessions'
if (existsSync(join(root, SESSIONS))) {
  for (const n of readdirSync(join(root, SESSIONS))) {
    if (n === 'README.md') continue
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])-([01]\d|2[0-3])[0-5]\d-[a-z0-9]+(-[a-z0-9]+)*\.md$/.test(n)) {
      broken.push(`${SESSIONS}/${n}: ファイル名は YYYY-MM-DD-HHMM-<slug>.md（sessions/README.md）`)
    }
  }
}

if (broken.length) {
  console.error(`docs検査で ${broken.length}件:\n` + broken.join('\n'))
  process.exit(1)
}
console.log(`docs検査 OK（リンク切れ0件・${files.length} files）`)
