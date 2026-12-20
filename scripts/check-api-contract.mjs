// 画面とサーバーの約束（D-069）: 画面（app/src）が呼ぶ API の経路が、Worker の入口（worker/wrangler.toml の main。
// 今は worker/src/index.ts と、そこが読む経路の表 *Routes.ts）にあるかを機械で突き合わせる。
//
// なぜ要るか:
//   2026-12-05、画面の deploy だけが不安定な test で止まっているあいだに、Worker から申し送りの
//   経路（/store/:code/handoffs）と table を消した。本番の画面はまだその経路を呼んでいたため、
//   申し送りが読めず・書けなくなった（docs/quality-foundation/standards-gap-2026-12-06.md §2-1）。
//   画面とサーバーが別々に出る以上、「出ている画面が呼ぶ経路を、サーバーから先に消さない」を
//   人の注意ではなく検査で守る。
//
// 使い方:
//   node scripts/check-api-contract.mjs                       今の作業ツリーの画面と Worker
//   node scripts/check-api-contract.mjs --app-ref <sha>       本番に出ている画面（sha）と、今の Worker
//   node scripts/check-api-contract.mjs --worker-ref <sha>    今の画面と、本番に出ている Worker（sha）
//
// 見るもの・見ないもの:
//   - 経路の形だけを見る（method・認証・body は見ない）。動く部分（店舗コード・ID）は * として比べる
//   - 画面側は、関数呼び出しの最初の引数に直接書いた文字列（'…' / `…`）で、/store/・/auth/ などで
//     始まるもの。変数に入れてから渡す呼び方は拾えない（見落とす側に倒れる。誤って止めはしない）
//   - 画面側は .js・.vue・.ts（テスト・test-stubs・型の宣言 .d.ts は除く）。入口は ref ごとにその版の
//     wrangler.toml から探す（.js から .ts へ改名した前後の版どうしでも突き合わせられる。TS-001 段階0a）
//   - Worker 側は入口の経路の表 `route('GET', '…' | /…/, …)`・`storeRoute(…)`（§16-9）。表にする前の版は
//     `path === '…'`・`subpath === '…'`・`path.match(/…/)`・`subpath.match(/…/)`。
//     経路は入口か、入口が読む経路の表（`from './xxxRoutes.js'`）に置く約束（docs/feature-checklist.md §5・REF-001）
//
// 落とし方: 画面が呼ぶのに Worker に無い経路が1つでもあれば非ゼロで終わる。
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isSourceFile, workerEntry, workerRouteSource } from './sourceFiles.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const APP_DIR = 'app/src'
// 画面が Worker を呼ぶときに付ける基点（api.js の HTTP_BASE / WS_BASE、syncConnect.ts の WORKER_URL）
const BASES = new Set(['HTTP_BASE', 'WS_BASE', 'WORKER_URL'])
// Worker の経路の最初の段。これ以外で始まる文字列（画面内の表示・外部 URL など）は API 呼び出しと見なさない
const PREFIXES = new Set(['store', 'auth', 'staff', 'api', 'room', 'errors', 'img', 'health'])
const MARK = '\u0001'

// ── ファイルの読み方（作業ツリー / git の ref） ───────────────────────────────
function listFiles(dir, ref) {
  if (ref) {
    const out = execFileSync('git', ['-C', ROOT, 'ls-tree', '-r', '--name-only', ref, '--', dir], { encoding: 'utf8' })
    return out.split('\n').filter(Boolean)
  }
  const found = []
  const walk = (rel) => {
    for (const name of readdirSync(path.join(ROOT, rel))) {
      const r = `${rel}/${name}`
      if (statSync(path.join(ROOT, r)).isDirectory()) walk(r)
      else found.push(r)
    }
  }
  walk(dir)
  return found
}

function readFile(file, ref) {
  if (ref) return execFileSync('git', ['-C', ROOT, 'show', `${ref}:${file}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return readFileSync(path.join(ROOT, file), 'utf8')
}

// ── 文字列の読み取り ─────────────────────────────────────────────────────────
// `…${式}…` を {parts:[{text}|{expr}], end} に分ける。式の中の入れ子の `…`・'…'・{} も数える
function readTemplate(src, start) {
  const parts = []
  let text = ''
  let i = start + 1
  while (i < src.length) {
    const c = src[i]
    if (c === '\\') { text += src.slice(i, i + 2); i += 2; continue }
    if (c === '`') { if (text) parts.push({ text }); return { parts, end: i + 1 } }
    if (c === '$' && src[i + 1] === '{') {
      if (text) parts.push({ text }); text = ''
      const exprEnd = skipExpr(src, i + 2)
      parts.push({ expr: src.slice(i + 2, exprEnd).trim() })
      i = exprEnd + 1
      continue
    }
    text += c; i++
  }
  return null
}

// `${` の直後から、対応する `}` の位置を返す
function skipExpr(src, i) {
  let depth = 0
  while (i < src.length) {
    const c = src[i]
    if (c === '`') { const t = readTemplate(src, i); if (!t) return src.length; i = t.end; continue }
    if (c === "'" || c === '"') { i = skipQuoted(src, i); continue }
    if (c === '{') depth++
    if (c === '}') { if (depth === 0) return i; depth-- }
    i++
  }
  return src.length
}

function skipQuoted(src, i) {
  const q = src[i]
  i++
  while (i < src.length && src[i] !== q) { if (src[i] === '\\') i++; i++ }
  return i + 1
}

// ── 画面側: 呼び出しの最初の引数に書いた経路 ─────────────────────────────────
// 文字列を「形」（動く段は *）にする。API でなければ null
export function appLiteralToShape(parts) {
  let s = ''
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k]
    if (p.expr !== undefined) {
      if (k === 0) {
        if (!BASES.has(p.expr)) return null   // 先頭が基点以外の式（`${HTTP_BASE}${path}` の path など）は追えない
        continue
      }
      s += MARK
    } else {
      s += p.text
    }
  }
  s = s.split('?')[0].split('#')[0]
  if (!s.startsWith('/')) return null
  // 段の末尾に直接つないだ式（`tasks${q}`・`ws${_typeQuery()}`）は query を組み立てる部分なので落とす
  s = s.replace(new RegExp(`([^/${MARK}])${MARK}+`, 'g'), '$1')
  const segs = s.slice(1).split('/')
  if (!PREFIXES.has(segs[0])) return null
  // 空の段がある（'/auth/' のような前方一致の比較用）なら経路ではない
  if (segs.some((seg) => seg === '')) return null
  return '/' + segs.map((seg) => (seg.includes(MARK) ? '*' : seg)).join('/')
}

export function extractAppCalls(file, src) {
  const calls = []
  const re = /\(\s*([`'])/g
  let m
  while ((m = re.exec(src))) {
    const at = m.index + m[0].length - 1
    let parts, end
    if (m[1] === '`') {
      const t = readTemplate(src, at)
      if (!t) continue
      parts = t.parts; end = t.end
    } else {
      end = skipQuoted(src, at)
      parts = [{ text: src.slice(at + 1, end - 1) }]
    }
    const shape = appLiteralToShape(parts)
    if (shape) {
      const line = src.slice(0, at).split('\n').length
      calls.push({ file, line, shape, raw: src.slice(at, end) })
    }
    re.lastIndex = end
  }
  return calls
}

// ── Worker 側: 入口と経路の表の経路 ───────────────────────────────────────────────
// 経路の正規表現（/^\/store\/([A-Z]{4,8})$/ の中身）を形にする。すべてを受ける形（.*）は経路でないので null
export function regexToShape(source) {
  if (source.includes('.*')) return null
  let s = source.replace(/^\^/, '').replace(/\$$/, '')
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '\\') {
      const n = s[i + 1]
      if (n === '/' || n === '.' || n === '-') { out += n; i++; continue }
      out += MARK; i++; continue                     // \d \w など
    }
    if (c === '(') {                                 // 組は丸ごと動く段
      let depth = 1; i++
      while (i < s.length && depth > 0) {
        if (s[i] === '\\') i++
        else if (s[i] === '(') depth++
        else if (s[i] === ')') depth--
        i++
      }
      i--
      out += MARK; continue
    }
    if (c === '[') {                                 // 文字の組
      while (i < s.length && s[i] !== ']') { if (s[i] === '\\') i++; i++ }
      out += MARK; continue
    }
    if (c === '{') { while (i < s.length && s[i] !== '}') i++; continue }   // 回数
    if (c === '+' || c === '*' || c === '?') continue
    out += c
  }
  if (!out.startsWith('/')) out = '/' + out
  return '/' + out.slice(1).split('/').map((seg) => (seg.includes(MARK) ? '*' : seg)).join('/')
}

// `.match(/`・`route('GET', /` の直後から正規表現の本文を読む（[...] の中の / は区切りでない）
function readRegexLiteral(src, i) {
  let body = ''
  let inClass = false
  while (i < src.length) {
    const c = src[i]
    if (c === '\\') { body += src.slice(i, i + 2); i += 2; continue }
    if (c === '[') inClass = true
    if (c === ']') inClass = false
    if (c === '/' && !inClass) return body
    if (c === '\n') return null
    body += c; i++
  }
  return null
}

export function extractWorkerRoutes(src) {
  const routes = new Set()
  const prefix = (v) => (v === 'subpath' || v === 'storeRoute' ? '/store/*' : '')
  // 経路の表（§16-9）: route('GET', '/health', …)・storeRoute('POST', /^\/tasks\/…$/, …)。storeRoute は /store/:code より後ろ
  for (const m of src.matchAll(/\b(route|storeRoute)\(\s*'[^']*'\s*,\s*'([^']*)'/g)) {
    const shape = prefix(m[1]) + m[2]
    if (shape) routes.add(shape)
  }
  for (const m of src.matchAll(/\b(route|storeRoute)\(\s*'[^']*'\s*,\s*\//g)) {
    const body = readRegexLiteral(src, m.index + m[0].length)
    if (body == null) continue
    const shape = regexToShape(body)
    if (shape) routes.add(prefix(m[1]) + shape)
  }
  // 表にする前の書き方（古い版の Worker と突き合わせるとき）
  for (const m of src.matchAll(/\b(path|subpath)\s*===\s*'([^']*)'/g)) {
    const shape = prefix(m[1]) + m[2]
    if (shape) routes.add(shape)
  }
  for (const m of src.matchAll(/\b(path|subpath)\.match\(\//g)) {
    const body = readRegexLiteral(src, m.index + m[0].length)
    if (body == null) continue
    const shape = regexToShape(body)
    if (shape) routes.add(prefix(m[1]) + shape)
  }
  return [...routes]
}

// extractWorkerRoutes の部屋の経路（/room/:code/:action）を、ルーターの action ごとの経路に分ける（ws・status・dissolve。SDD-02 の照合で使う）
export function workerRouteList(src) {
  const actions = [...new Set([...src.matchAll(/\baction\s*===\s*'(\w+)'/g)].map((m) => m[1]))]
  return extractWorkerRoutes(src).flatMap((r) => (r === '/room/*/*' ? actions.map((a) => `/room/*/${a}`) : [r]))
}

// docs/api-design.md の表の行（| `METHOD /path` | … | Auth |）から「METHOD 形」→ Auth の文。
// 1つの欄に複数の経路（`GET/PUT …`・`A` ／ `B`）を書ける。`…/x` は `/store/:code/x` の略。動く段（:x・{x}・(a|b)）は *
export function parseApiDocTable(md) {
  const out = new Map()
  for (const line of md.split('\n')) {
    if (!line.startsWith('| `')) continue
    const cells = line.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim())
    if (cells.length < 2) continue
    const auth = cells[cells.length - 1].replace(/\\\|/g, '|')
    for (const m of cells[0].matchAll(/`([A-Z]+(?:\/[A-Z]+)*)\s+([^`\s]+)`/g)) {
      const p = m[2].replace(/\\\|/g, '|').replace(/^…/, '/store/:code').split('?')[0].replace(/\/$/, '')
      const shape = '/' + p.slice(1).split('/').map((seg) => (/^[:{<*(]/.test(seg) ? '*' : seg)).join('/')
      for (const method of m[1].split('/')) if (!out.has(`${method} ${shape}`)) out.set(`${method} ${shape}`, auth)
    }
  }
  return out
}
/** Auth の文を2つに分ける: Worker が Bearer・鍵を見ない（open）か、見る（auth）か */
export const docAuthClass = (text) => (/^(不要|無認証|任意|store存在|切符)/.test(text) ? 'open' : 'auth')

// ── 突き合わせ ───────────────────────────────────────────────────────────────
export function shapeMatches(appShape, routeShape) {
  const a = appShape.split('/')
  const r = routeShape.split('/')
  if (a.length !== r.length) return false
  return r.every((seg, i) => seg === '*' || seg === a[i])
}

export function findMissing(calls, routes) {
  return calls.filter((c) => !routes.some((r) => shapeMatches(c.shape, r)))
}

export function collect({ appRef, workerRef } = {}) {
  const files = listFiles(APP_DIR, appRef)
    .filter((f) => isSourceFile(f) &&!f.includes('/test-stubs/'))
  const calls = files.flatMap((f) => extractAppCalls(f, readFile(f, appRef)))
  const router = workerEntry(ROOT, workerRef)
  const routes = extractWorkerRoutes(workerRouteSource(ROOT, workerRef))
  return { calls, routes, router, missing: findMissing(calls, routes) }
}

function main(argv) {
  const opt = {}
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--app-ref') opt.appRef = argv[++i]
    else if (argv[i] === '--worker-ref') opt.workerRef = argv[++i]
  }
  let got
  try { got = collect(opt) } catch (e) {
    console.error(`入口を決められませんでした: ${e.message}`)
    return 2
  }
  const { calls, routes, router, missing } = got
  const label = (ref) => (ref ? ref.slice(0, 12) : '作業ツリー')
  console.log(`画面: ${label(opt.appRef)}（呼び出し ${calls.length} 件）／ Worker: ${label(opt.workerRef)} の ${router}（経路 ${routes.length} 件）`)
  // 読み取りが壊れて 0 件になったのを「問題なし」と言わない
  if (calls.length === 0 || routes.length === 0) {
    console.error('呼び出しか経路を1件も読めませんでした。scripts/check-api-contract.mjs の読み取りを確かめてください。')
    return 2
  }
  if (missing.length === 0) {
    console.log('OK: 画面が呼ぶ経路はすべて Worker にあります')
    return 0
  }
  console.error(`NG: 画面が呼ぶのに Worker に無い経路が ${missing.length} 件あります`)
  for (const c of missing) console.error(`  ${c.shape}  ← ${c.file}:${c.line}  ${c.raw}`)
  console.error('出ている画面が呼ぶ経路は、新しい画面が出たのを確かめてから消してください（D-069）。')
  return 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)))
}
