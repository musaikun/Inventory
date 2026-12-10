#!/usr/bin/env node
// 今の状況を1枚にまとめて出す（DOC-006）。作業の始めに task-list・sessions・各文書を読み直す代わりに使う。
//   node scripts/status.mjs            … 画面へ
//   node scripts/status.mjs --out FILE … Markdown をファイルへ（Docs to Obsidian が STATUS.md として置く）
//   node scripts/status.mjs --check    … 文書の先頭プロパティの抜け・古い候補があれば終了コード 1（CI の警告用）
//
// 古い候補: 文書の先頭プロパティ `covers:` に書いたコードが、文書の最後の変更より後に変わったもの。
// 基準は文書の `reviewed:`（中身をコードと突き合わせた日）。無ければ文書の最後の変更日。
// 確かめて直す必要がなければ `reviewed:` を今日にすれば消える。
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const outFile = args.includes('--out') ? args[args.indexOf('--out') + 1] : null
const checkOnly = args.includes('--check')

const git = (...a) => { try { return execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim() } catch { return '' } }
const lastChange = (p) => Number(git('log', '-1', '--format=%ct', '--', p) || 0)
const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n')
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

// ---- 先頭プロパティ（YAML の小さな部分集合: key: value と、key: の下の「- 値」の並び）
export function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/)
  if (!m) return null
  const fm = {}
  let list = null
  for (const line of m[1].split('\n')) {
    const item = line.match(/^\s+-\s+(.+)$/)
    if (item && list) { fm[list].push(item[1].trim()); continue }
    const kv = line.match(/^([A-Za-z_]+):\s*(.*)$/)
    if (!kv) continue
    if (kv[2] === '') { fm[kv[1]] = []; list = kv[1] } else { fm[kv[1]] = kv[2].trim(); list = null }
  }
  return fm
}

// ---- 対象の文書: docs/ の .md（sessions・tasks・research は記録なので除く）
const DOC_SKIP = /^docs\/quality-foundation\/(sessions|tasks|decisions)\/|^docs\/research\//
const docs = []
const walk = (d) => {
  for (const n of readdirSync(join(root, d)).sort()) {
    const p = `${d}/${n}`
    if (statSync(join(root, p)).isDirectory()) walk(p)
    else if (p.endsWith('.md') && !DOC_SKIP.test(p)) docs.push(p)
  }
}
walk('docs')

const missing = []   // 先頭プロパティが無い・summary/status が無い
const stale = []     // covers のコードが文書より新しい
const badCover = []  // covers に書いたパスが無い
const docRows = []
for (const p of docs) {
  const fm = frontmatter(read(p))
  if (!fm || !fm.summary || !fm.status) { missing.push(p); continue }
  docRows.push({ p, ...fm })
  if (fm.reviewed && !/^\d{4}-\d{2}-\d{2}$/.test(fm.reviewed)) badCover.push(`${p}: reviewed は YYYY-MM-DD`)
  const covers = Array.isArray(fm.covers) ? fm.covers : []
  // 中身を確かめた日（reviewed）があればそれを基準にする。無ければ文書の最後の変更（小さな手直しでも新しくなる）
  const docTime = fm.reviewed ? Date.parse(`${fm.reviewed}T23:59:59Z`) / 1000 : lastChange(p)
  for (const c of covers) {
    if (!existsSync(join(root, c))) { badCover.push(`${p}: ${c}`); continue }
    const t = lastChange(c)
    if (t > docTime) stale.push({ p, c, days: Math.round((t - docTime) / 86400) })
  }
}

// ---- タスク: task-list の表の行のうち、状態が完了以外のもの
const STATES = ['進行中', 'レビュー待ち', '未着手', '保留', 'リスク受容']
const tasks = []
for (const line of read('docs/quality-foundation/task-list.md').split('\n')) {
  const c = line.split('|').map((s) => s.trim())
  if (c.length < 7 || !/^[A-Z][A-Z0-9]*-[0-9A-Z]+$/.test(c[1])) continue
  if (!STATES.includes(c[3])) continue
  tasks.push({ id: c[1], p: c[2], state: c[3], owner: c[4], note: c[5].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/`/g, '') })
}

// ---- 直近のセッション記録
const SESS = 'docs/quality-foundation/sessions'
const sessions = readdirSync(join(root, SESS)).filter((n) => n !== 'README.md').sort().slice(-7).reverse()
  .map((n) => {
    const t = read(`${SESS}/${n}`)
    const title = (t.match(/^# (.+)$/m) || [, n])[1]
    const rest = (t.match(/^- 残件[^:：]*[:：]\s*(.+)$/m) || t.match(/^- 次[^:：]*[:：]\s*(.+)$/m) || [, ''])[1]
    return { n, title, rest }
  })

// ---- 出力
const version = JSON.parse(read('app/package.json')).version
const head = git('log', '-1', '--format=%h %cs')
const shallow = git('rev-parse', '--is-shallow-repository') === 'true'
const L = []
L.push('---', 'summary: 今の状況の1枚（scripts/status.mjs が作る。手で直さない）', 'status: 生成', '---', '')
L.push(`# 状況 — v${version}（${head}）`, '')
if (shallow) L.push('> 浅い clone のため、古さの判定は直近の履歴だけで行った（`git fetch --unshallow` で正確になる）', '')
L.push('## タスク（完了以外）', '')
for (const s of STATES) {
  const rows = tasks.filter((t) => t.state === s)
  if (!rows.length) continue
  L.push(`### ${s}（${rows.length}）`)
  for (const t of rows) L.push(`- **${t.id}** ${t.p}・${t.owner} — ${cut(t.note, 90)}`)
  L.push('')
}
L.push('## 直近の作業', '')
for (const s of sessions) L.push(`- ${s.n.slice(0, 15)} ${s.title.replace(/^\d{4}-\d{2}-\d{2}\s*—\s*/, '')}${s.rest ? `\n  - 残件: ${cut(s.rest, 100)}` : ''}`)
L.push('', '## 文書の鮮度', '')
if (stale.length) {
  L.push(`### 古い候補（${stale.length}）— 書いてあるコードの方が新しい`)
  for (const s of stale) L.push(`- ${s.p} ← ${s.c}（${s.days}日新しい）`)
  L.push('')
}
if (badCover.length) { L.push('### covers のパスが無い'); for (const b of badCover) L.push(`- ${b}`); L.push('') }
if (missing.length) { L.push(`### 先頭プロパティが無い（${missing.length}）`); for (const m of missing) L.push(`- ${m}`); L.push('') }
if (!stale.length && !badCover.length && !missing.length) L.push('古い候補なし', '')
L.push('## 文書の一覧', '')
for (const d of docRows) L.push(`- [${d.p.replace(/^docs\//, '')}](${d.p}) — ${d.status}${d.reviewed ? `（確認 ${d.reviewed}）` : ''} — ${d.summary}`)
const md = L.join('\n') + '\n'

if (checkOnly) {
  const n = stale.length + badCover.length + missing.length
  if (n) {
    for (const s of stale) console.log(`::warning file=${s.p}::古い候補: ${s.c} が文書より ${s.days} 日新しい`)
    for (const b of badCover) console.log(`::warning::covers のパスが無い: ${b}`)
    for (const m of missing) console.log(`::warning file=${m}::先頭プロパティ（summary・status）が無い`)
    console.log(`文書の鮮度: 古い候補 ${stale.length}・covers 不正 ${badCover.length}・プロパティ無し ${missing.length}`)
    process.exit(1)
  }
  console.log('文書の鮮度 OK')
} else if (outFile) {
  writeFileSync(outFile, md)
} else {
  process.stdout.write(md.replace(/^---[\s\S]*?---\n\n/, ''))
}
