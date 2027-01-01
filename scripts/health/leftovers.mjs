// 残りかす（同じ画面を細かく何度も変えると残る物）を探す（User 2027-01-01 → docs/standards/code-structure.md「動きを変えるとき」）。
// 道具を足さず、ファイルを文字として読むだけ。import は相対パスだけをたどる（この repo に別名の import は無い）。
//
// 関門（scripts/check-leftovers.mjs。誤検知がほぼ無い物だけ）:
//   staleMocks   テストの vi.mock が、相手がもう export していない名前を返す
//   orphanFiles  製品のファイルを、製品のコード・設定・scripts のどれも読まない（テストだけが読む物を含む）
//   deadExports  export した値の名前が、宣言の1回のほかどこにも出てこない（コード・テスト・scripts・docs のどこにも）
// 数えるだけ（CODE-04。誤検知があるので基準値 quality/leftovers-baseline.json から増やさない）:
//   testOnlyExports  製品のコードは使わず、テストだけが使う export（_ で始まる物・すぐ上のコメントにテストと書いた試験の口は除く）
//   dupBlocks        空行・コメント・import を除いて 8 行以上が同じ並びの、別のファイルの組
//   unusedCss        .vue の <style> のクラスで、どのファイルにも出てこない物（`g${n}` のように組み立てる名前は除く）
//   docNames         現行・規範の docs に `名前` で書いた関数・変数が、コードにも型の宣言にも無い
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isSourceFile, isTestFile } from '../sourceFiles.mjs'

export const LEFTOVERS_BASELINE = 'quality/leftovers-baseline.json'
export const COUNTED = ['testOnlyExports', 'dupBlocks', 'unusedCss', 'docNames']
const SRC_DIRS = ['app/src', 'worker/src', 'shared']
const CODE_RE = /\.(js|mjs|cjs|ts|mts|vue)$/
const DUP_LINES = 8

function walk(root, dir, keep, out = []) {
  const d = join(root, dir)
  if (!existsSync(d)) return out
  for (const n of readdirSync(d)) {
    if (n === 'node_modules' || n === 'dist' || n === 'dev-dist' || n.startsWith('.')) continue
    const p = join(dir, n)
    if (statSync(join(root, p)).isDirectory()) walk(root, p, keep, out)
    else if (keep(p)) out.push(p)
  }
  return out
}

/** 製品・テスト・それ以外のコード（設定・scripts・E2E）に分けて読む。パスは root からの相対 */
export function corpus(root) {
  const isStub = (p) => p.includes('/test-stubs/') || p.startsWith('worker/test/') || p.startsWith('app/test/')
  const src = SRC_DIRS.flatMap((d) => walk(root, d, (p) => CODE_RE.test(p)))
  const prod = src.filter((p) => isSourceFile(p) && !isStub(p) && !p.endsWith('.d.ts'))
  const tests = [...src.filter((p) => isTestFile(p) || isStub(p)), ...walk(root, 'worker/test', (p) => CODE_RE.test(p)),
    ...walk(root, 'app/test', (p) => CODE_RE.test(p)), ...walk(root, 'e2e', (p) => CODE_RE.test(p) && isTestFile(p))]
  const other = [...walk(root, 'scripts', (p) => CODE_RE.test(p)), ...walk(root, 'e2e', (p) => CODE_RE.test(p) && !isTestFile(p)),
    ...['app', 'worker'].flatMap((d) => readdirSync(join(root, d)).filter((n) => CODE_RE.test(n) || n === 'index.html').map((n) => `${d}/${n}`))]
    .filter((p) => !tests.includes(p))
  const text = {}
  for (const p of new Set([...prod, ...tests, ...other])) text[p] = readFileSync(join(root, p), 'utf8')
  return { prod, tests: [...new Set(tests)], other, text }
}

const SPEC_RE = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]|vi\.mock\(\s*['"]([^'"]+)['"]|src=["']\/(src\/[^"']+)["']|new URL\(\s*['"](\.[^'"]+)['"]\s*,\s*import\.meta\.url/g
/** `./foo.js` は foo.ts も探す（Vite と同じ）。`?worker` などの後ろは外す */
export function resolveSpec(root, from, spec) {
  const s = spec.split('?')[0]
  if (!s.startsWith('.') && !s.startsWith('src/')) return null
  const base = s.startsWith('src/') ? join(dirname(from), s) : join(dirname(from), s)
  const cands = [base, base.replace(/\.(m?)js$/, '.$1ts'), `${base}.ts`, `${base}.js`, `${base}.vue`, `${base}/index.ts`, `${base}/index.js`]
  for (const c of cands) { const p = relative(root, resolve(root, c)); if (existsSync(join(root, p)) && statSync(join(root, p)).isFile()) return p }
  return null
}

function importGraph(root, c) {
  const by = new Map()
  for (const [f, t] of Object.entries(c.text)) {
    for (const m of t.matchAll(SPEC_RE)) {
      const r = resolveSpec(root, f, m[1] || m[2] || m[3] || m[4] || m[5] || m[6]); if (!r || r === f) continue
      if (!by.has(r)) by.set(r, new Set())
      by.get(r).add(f)
    }
  }
  return by
}

/** 入口（何にも読まれなくてよい製品のファイル） */
const ENTRY = /^(app\/src\/main\.ts|worker\/src\/index\.ts)$|(^|\/)eslint\.config\.mjs$/

/** 製品のファイルで、製品のコード・設定・scripts のどれも読まない物 */
export function orphanFiles(root, c, graph = importGraph(root, c)) {
  const tests = new Set(c.tests)
  return c.prod.filter((p) => !ENTRY.test(p)).flatMap((p) => {
    const from = [...(graph.get(p) ?? [])]
    if (from.some((f) => !tests.has(f))) return []
    return [{ file: p, why: from.length ? 'テストだけが読む' : 'どこからも読まれない' }]
  })
}

/** 名前ごとの出てくる回数（文字列・コメントの中も数える＝使っていると見る側に倒す） */
const tokenCounts = (t) => { const m = new Map(); for (const [w] of t.matchAll(/[A-Za-z_$][\w$]*/g)) m.set(w, (m.get(w) ?? 0) + 1); return m }
const memo = new WeakMap()
const counts = (holder, key, t) => { let m = memo.get(holder); if (!m) memo.set(holder, m = new Map()); if (!m.has(key)) m.set(key, tokenCounts(t)); return m.get(key) }
const countIn = (name, t, holder = null, key = null) => (holder ? counts(holder, key, t) : tokenCounts(t)).get(name) ?? 0
const EXPORT_VALUE_RE = /^export\s+(?:async\s+)?(?:function\*?|const|let|var|class|enum)\s+([A-Za-z_$][\w$]*)/gm

/** 宣言のすぐ上のコメントが「テスト」を書いている（試験の口と分かっている物） */
function testHook(t, at) {
  const above = t.slice(0, at).split('\n').slice(0, -1).reverse()
  const lines = []
  for (const l of above) { const x = l.trim(); if (!/^(\/\/|\/\*|\*)/.test(x)) break; lines.push(x) }
  return /テスト|test/i.test(lines.join(' '))
}

/** export した値ごとに、自分のファイル・ほかの製品とそれ以外のコード・テスト・docs に何回出るか */
function exportUses(c, docsText) {
  const others = c.prod.concat(c.other)
  const out = []
  for (const f of c.prod) {
    for (const m of c.text[f].matchAll(EXPORT_VALUE_RE)) {
      const name = m[1], at = (g) => countIn(name, c.text[g], c, g)
      out.push({
        file: f, name, self: at(f), hook: testHook(c.text[f], m.index),
        code: others.reduce((n, g) => n + (g === f ? 0 : at(g)), 0),
        tests: c.tests.reduce((n, g) => n + at(g), 0),
        docs: countIn(name, docsText, c, '\0docs'),
      })
    }
  }
  return out
}

/** vi.mock の工場が返す物の一番外の名前（...の広げ・default は数えない） */
export function topKeys(body) {
  const out = []
  let d = 0, start = true, i = 0
  while (i < body.length) {
    const ch = body[i]
    if (ch === "'" || ch === '"' || ch === '`') { i++; while (i < body.length && body[i] !== ch) i += body[i] === '\\' ? 2 : 1; i++; continue }
    if (ch === '/' && body[i + 1] === '/') { while (i < body.length && body[i] !== '\n') i++; continue }
    if (ch === '/' && body[i + 1] === '*') { i = body.indexOf('*/', i + 2) + 2 || body.length; continue }
    if ('({['.includes(ch)) d++
    else if (')}]'.includes(ch)) d--
    else if (ch === ',' && d === 0) { start = true; i++; continue }
    else if (start && d === 0 && /[A-Za-z_$.]/.test(ch)) {
      const m = /^(\.\.\.)?(?:(?:async|get|set)\s+(?=[A-Za-z_$]))?([A-Za-z_$][\w$]*)/.exec(body.slice(i))
      if (!m) { i++; continue }
      if (!m[1] && m[2] !== 'default') out.push(m[2])
      i += m[0].length; start = false; continue
    }
    if (!/\s/.test(ch)) start = false
    i++
  }
  return out
}

/** 閉じ括弧の位置（文字列・コメントを飛ばす）。open は '(' か '{' の位置 */
function closeOf(t, open) {
  const pair = { '(': ')', '{': '}', '[': ']' }
  const stack = []
  for (let i = open; i < t.length; i++) {
    const ch = t[i]
    if (ch === "'" || ch === '"' || ch === '`') { i++; while (i < t.length && t[i] !== ch) i += t[i] === '\\' ? 2 : 1; continue }
    if (ch === '/' && t[i + 1] === '/') { i = t.indexOf('\n', i); if (i < 0) return -1; continue }
    if (pair[ch]) stack.push(pair[ch])
    else if (ch === stack[stack.length - 1]) { stack.pop(); if (!stack.length) return i }
  }
  return -1
}

/** 工場の返す object の中身（`=> ({...})` か、本体の一番外の `return {...}`）。読めなければ null */
function factoryObject(t, from) {
  const arrow = t.indexOf('=>', from)
  if (arrow < 0) return null
  let i = arrow + 2
  while (/\s/.test(t[i])) i++
  if (t[i] === '(' && t.slice(i + 1).trimStart()[0] === '{') {
    const o = t.indexOf('{', i); return t.slice(o + 1, closeOf(t, o))
  }
  if (t[i] !== '{') return null
  const end = closeOf(t, i), body = t.slice(i + 1, end)
  let d = 0
  for (let j = 0; j < body.length; j++) {
    if ('({['.includes(body[j])) d++
    else if (')}]'.includes(body[j])) d--
    else if (d === 0 && body.startsWith('return', j) && /^return\s*\{/.test(body.slice(j))) {
      const o = body.indexOf('{', j); return body.slice(o + 1, closeOf(body, o))
    }
  }
  return null
}

/** そのファイルが export する名前。`export *` があれば null（全部は分からない） */
export function exportedNames(t) {
  if (/export\s+\*\s+from/.test(t)) return null
  const names = new Set([...t.matchAll(/export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|enum|interface|type)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]))
  for (const m of t.matchAll(/export\s*(?:type\s*)?\{([^}]*)\}/g)) for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/).pop()?.replace(/^type\s+/, ''); if (n) names.add(n) }
  for (const m of t.matchAll(/export\s+const\s*\{([^}]*)\}/g)) for (const part of m[1].split(',')) { const n = part.split(':').pop()?.trim(); if (n) names.add(n) }
  return names
}

/** テストの vi.mock が返すのに、相手がもう export していない名前 */
export function staleMocks(root, c) {
  const out = []
  for (const f of c.tests) {
    const t = c.text[f]
    for (const m of t.matchAll(/vi\.mock\(\s*(['"])([^'"]+)\1\s*,/g)) {
      const target = resolveSpec(root, f, m[2])
      if (!target) continue
      const body = factoryObject(t, m.index + m[0].length)
      if (body == null) continue
      const names = exportedNames(c.text[target] ?? readFileSync(join(root, target), 'utf8'))
      if (!names) continue
      for (const k of new Set(topKeys(body))) if (!k.startsWith('__') && !names.has(k)) out.push({ file: f, target: m[2], name: k })
    }
  }
  return out
}

/** 8 行以上が同じ並びの、別のファイルの組（同じ組は1件） */
export function dupBlocks(c) {
  const seen = new Map(), pairs = new Map()
  for (const f of c.prod) {
    const ls = c.text[f].split('\n').map((l, i) => [l.trim(), i + 1])
      .filter(([l]) => l.length > 3 && !/^(\/\/|\*|\/\*|import\s)/.test(l) && !/^[})\]>;,]+$/.test(l))
    for (let i = 0; i + DUP_LINES <= ls.length; i++) {
      const key = ls.slice(i, i + DUP_LINES).map((x) => x[0]).join('\n')
      const at = { file: f, line: ls[i][1] }
      const first = seen.get(key)
      if (!first) { seen.set(key, at); continue }
      if (first.file === f) continue
      const k = `${first.file}\n${f}`
      if (!pairs.has(k)) pairs.set(k, { a: `${first.file}:${first.line}`, b: `${f}:${at.line}`, windows: 0 })
      pairs.get(k).windows++
    }
  }
  return [...pairs.values()].sort((x, y) => y.windows - x.windows)
}

const STYLE_RE = /<style[^>]*>([\s\S]*?)<\/style>/g
/** `g${n}`・`'k-' + kind` のように組み立てる名前の頭 */
const builtPrefixes = (cls) => [...cls.matchAll(/-/g)].map((m) => cls.slice(0, m.index + 1)).concat(/\d+$/.test(cls) ? [cls.replace(/\d+$/, '')] : [])
function isBuilt(prefix, t) {
  const e = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`[\`'"\\s]${e}\\$\\{|['"]${e}['"]\\s*\\+`).test(t)
}

/** .vue の <style> のクラスで、どのファイルにも出てこない物 */
export function unusedCss(c) {
  const bodies = Object.fromEntries(c.prod.map((p) => [p, c.text[p].replace(STYLE_RE, '')]))
  const all = Object.values(bodies).join('\n')
  const out = []
  for (const f of c.prod.filter((p) => p.endsWith('.vue'))) {
    const css = [...c.text[f].matchAll(STYLE_RE)].map((m) => m[1]).join('\n').replace(/\/\*[\s\S]*?\*\//g, '')
    const trans = [...bodies[f].matchAll(/<transition(?:-group)?[^>]*\bname="([\w-]+)"/gi)].map((m) => m[1])
    const classes = new Set([...css.replace(/url\([^)]*\)/g, '').matchAll(/(?<![\w-])\.([a-zA-Z][\w-]*)(?=[\s,.:{>+~[)])/g)].map((m) => m[1]))
    for (const cls of classes) {
      if (trans.some((n) => cls.startsWith(`${n}-`))) continue
      if (cls.startsWith('lucide-')) continue   // アイコンの部品（lucide）が SVG に付けるクラス
      if (new RegExp(`(?<![\\w-])${cls}(?![\\w-])`).test(all)) continue
      if (builtPrefixes(cls).some((p) => isBuilt(p, all))) continue
      out.push({ file: f, name: `.${cls}` })
    }
  }
  return out
}

/** 現行・規範の docs（sessions・research・decisions・tasks は除く） */
function currentDocs(root) {
  return walk(root, 'docs', (p) => p.endsWith('.md') && !/\/(sessions|research|decisions|tasks)\//.test(p))
    .map((p) => [p, readFileSync(join(root, p), 'utf8')])
    .filter(([, t]) => /^status: (現行|規範)/m.test(t))
}

/** 型の宣言（Cloudflare の workers-types・TS の DOM）。docs に書いた外の API の名前はここで見つける */
function typeDecls(root) {
  return ['worker/worker-configuration.d.ts', 'app/node_modules/typescript/lib/lib.dom.d.ts', 'worker/node_modules/typescript/lib/lib.webworker.d.ts']
    .filter((p) => existsSync(join(root, p))).map((p) => readFileSync(join(root, p), 'utf8')).join('\n')
}

/** docs に `名前` で書いた関数・変数（小文字で始まり大文字を含む・_ で始まる）が、コードにも型の宣言にも無い */
export function docNames(root, c, docs = currentDocs(root)) {
  const code = Object.values(c.text).join('\n') + walk(root, 'quality', (p) => p.endsWith('.json') && p !== LEFTOVERS_BASELINE).map((p) => readFileSync(join(root, p), 'utf8')).join('\n')
  const decls = typeDecls(root), holder = {}
  const out = []
  for (const [f, t] of docs) {
    const names = new Set([...t.matchAll(/`(_?[a-z][a-zA-Z0-9_]*)(?:\(\))?`/g)].map((m) => m[1]).filter((n) => /[A-Z]/.test(n) || n.startsWith('_')))
    for (const n of names) if (!countIn(n, code, holder, 'code') && !countIn(n, decls, holder, 'decls')) out.push({ file: f, name: n })
  }
  return out
}

/** 全部を探す。関門の3つと数える4つ */
export function findLeftovers(root) {
  const c = corpus(root)
  const docs = currentDocs(root)
  const uses = exportUses(c, docs.map(([, t]) => t).join('\n'))
  return {
    staleMocks: staleMocks(root, c),
    orphanFiles: orphanFiles(root, c),
    deadExports: uses.filter((u) => u.self === 1 && !u.code && !u.tests && !u.docs).map(({ file, name }) => ({ file, name })),
    testOnlyExports: uses.filter((u) => u.self === 1 && !u.code && u.tests && !u.name.startsWith('_') && !u.hook).map(({ file, name }) => ({ file, name })),
    dupBlocks: dupBlocks(c),
    unusedCss: unusedCss(c),
    docNames: docNames(root, c, docs),
  }
}

const rate = (n, base) => (base > 0 ? Math.max(0, Math.round(((n - base) / base) * 1000) / 10) : (n > 0 ? 100 : 0))

/** CODE-04: 数える4つの、基準値からの増加率（種類ごとに比べて悪い方）。関門の3つは 0 のはず（関門で止める） */
export function leftoversValue(root, found = findLeftovers(root)) {
  const p = join(root, LEFTOVERS_BASELINE)
  const counts = Object.fromEntries(COUNTED.map((k) => [k, found[k].length]))
  if (!existsSync(p)) return { status: 'error', value: { why: `${LEFTOVERS_BASELINE} が無い`, ...counts } }
  const base = JSON.parse(readFileSync(p, 'utf8'))
  const v = Math.max(...COUNTED.map((k) => rate(counts[k], base[k] ?? 0)))
  const gate = found.staleMocks.length + found.orphanFiles.length + found.deadExports.length
  return { value: { v, ...counts, gate, base: Object.fromEntries(COUNTED.map((k) => [k, base[k] ?? 0])) } }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = findLeftovers(process.cwd())
  if (process.argv.includes('--list')) for (const k of Object.keys(found)) { console.log(`## ${k}: ${found[k].length}`); for (const x of found[k]) console.log('  ' + Object.values(x).join(' ')) }
  console.log(JSON.stringify(leftoversValue(process.cwd(), found)))
}
