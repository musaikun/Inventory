#!/usr/bin/env node
// docs/・ルートの Markdown にある相対リンク（ファイル）の切れを検出する。
// 見出しへのリンク（`file.md#見出し`・`#見出し`）は、その見出しが今もあるかも見る（GitHub の見出し ID の作り方）。
// 外部URLは対象外。
// あわせて AGENTS.md「主要ファイル」のツリーに載ったファイルが実在するか、
// セッション記録（docs/quality-foundation/sessions/）のファイル名が決まった形か（D-033）を見る。
// 芯のファイルの台帳（quality/core-files.json）に載ったファイルが実在するかも見る。
// 文書に書いた数値のすぐ後に定数の名前（`MAX_AUDIT_LOG` か <!-- MAX_AUDIT_LOG -->）があれば、
// worker/src/constants.ts（古い版を読むときは .js も可）の値と同じかも見る（値を変えて文書を直し忘れると落ちる）。
// Worker の経路（入口 = wrangler.toml の main）が全部 docs/api-design.md に載っているかも見る（経路の読み方は check-api-contract.mjs と同じ）。
import { readFileSync, existsSync, readdirSync, statSync, mkdtempSync, copyFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { extractWorkerRoutes } from './check-api-contract.mjs'
import { constantsFile, workerEntry } from './sourceFiles.mjs'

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

// 芯のファイルの台帳（quality/core-files.json・QA-03 のカバレッジの範囲）。改名して直し忘れると、
// カバレッジの include が何にも当たらず、そのファイルが黙って範囲から抜ける（TS-001 で .js → .ts に移すとき）
const CORE = 'quality/core-files.json'
for (const f of JSON.parse(readFileSync(join(root, CORE), 'utf8')).files) {
  if (!existsSync(join(root, f))) broken.push(`${CORE}: ${f} が無い（改名したら台帳も直す）`)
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

// ---- 文書の数値と worker/src/constants.ts の定数（「5,000件（`MAX_AUDIT_LOG`）」の形）
// 記録（sessions・decisions・research・tasks）は当時の値なので見ない。公開する規約・ポリシーの HTML も見る
// constants は import を持たない。worker の package.json に type が無く、そのまま読むと Node が警告を出す。
// .ts は .mts の写しにして Node の型の除去（Node 22.18 以降）で読む（data URL は型を除かない。TS-001 §16-7）。
// .js（TS へ移す前の版）は中身を data URL で読む
async function loadConstants(file) {
  if (!file.endsWith('.ts')) return import('data:text/javascript,' + encodeURIComponent(readFileSync(file, 'utf8')))
  const dir = mkdtempSync(join(tmpdir(), 'constants-'))
  try {
    copyFileSync(file, join(dir, 'constants.mts'))
    return await import(pathToFileURL(join(dir, 'constants.mts')).href)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
const constantsPath = constantsFile(root)
const constants = await loadConstants(join(root, constantsPath))
const NUM_SKIP = /(^|\/)docs\/quality-foundation\/(sessions|decisions|tasks)\/|(^|\/)docs\/research\//
const numFiles = [...files.filter((f) => !NUM_SKIP.test(f.replace(/\\/g, '/'))), 'app/public/privacy.html', 'app/public/terms.html']
const UNIT_MS = { 秒: 1000, 分: 60_000, 時間: 3_600_000, 日: 86_400_000 }
// 文書の「数＋単位」が定数の値と合うか。_MS は時間の単位で、_DAYS は日で、_BYTES は KB・MB（1000 でも 1024 でも可）で比べる
function sameValue(name, n, unit, value) {
  if (/_MS$/.test(name)) return unit in UNIT_MS ? n * UNIT_MS[unit] === value : n === value
  if (/_BYTES$/.test(name)) {
    if (unit === 'KB') return n * 1000 === value || n * 1024 === value
    if (unit === 'MB') return n * 1e6 === value || n * 1024 * 1024 === value
    return n === value
  }
  return n === value
}
const NUM_RE = /(\d[\d,]*(?:\.\d+)?)\s*(KB|MB|時間|日|分|秒)?[^\d`<\n]{0,8}?(?:`([A-Z][A-Z0-9_]{2,})`|<!--\s*([A-Z][A-Z0-9_]{2,})\s*-->)/g
let numChecked = 0
for (const f of numFiles) {
  if (!existsSync(join(root, f))) continue
  const lines = readFileSync(join(root, f), 'utf8').split('\n')
  lines.forEach((line, i) => {
    for (const m of line.matchAll(NUM_RE)) {
      const name = m[3] || m[4]
      const value = constants[name]
      if (typeof value !== 'number') continue
      numChecked += 1
      const n = Number(m[1].replace(/,/g, ''))
      if (!sameValue(name, n, m[2], value)) broken.push(`${f}:${i + 1}: 「${m[1]}${m[2] || ''}」が ${name}（= ${value}）と合わない`)
    }
  })
}

// ---- Worker の経路が api-design.md に載っているか（`POST /store/:code/xxx` の形。:code・{id} などの動く段は * として比べる）
const workerRouter = workerEntry(root)
const workerRoutes = extractWorkerRoutes(readFileSync(join(root, workerRouter), 'utf8'))
const apiDoc = readFileSync(join(root, 'docs/api-design.md'), 'utf8')
const docShapes = []
for (const m of apiDoc.matchAll(/`(?:[A-Z]+(?:\/[A-Z]+)*\s+)?(\/[^`\s]*)`/g)) {
  const p = m[1].split('?')[0].replace(/\/$/, '')
  docShapes.push('/' + p.slice(1).split('/').map((seg) => (/^[:{<*]/.test(seg) ? '*' : seg)).join('/'))
}
const sameShape = (a, b) => {
  const x = a.split('/')
  const y = b.split('/')
  return x.length === y.length && x.every((seg, i) => seg === y[i] || seg === '*' || y[i] === '*')
}
if (workerRoutes.length === 0) broken.push(`${workerRouter} の経路を1件も読めない（check-api-contract.mjs の読み取りを確かめる）`)
for (const r of workerRoutes) {
  if (!docShapes.some((d) => sameShape(d, r))) broken.push(`docs/api-design.md: Worker の経路 ${r} が載っていない（経路と認可を足す）`)
}

if (broken.length) {
  console.error(`docs検査で ${broken.length}件:\n` + broken.join('\n'))
  process.exit(1)
}
console.log(`docs検査 OK（リンク切れ0件・${files.length} files・定数と照らした数値 ${numChecked}件・api-design と照らした経路 ${workerRoutes.length}件）`)
