#!/usr/bin/env node
// 今の状況を1枚にまとめて出す（DOC-006）。作業の始めに task-list・sessions・各文書を読み直す代わりに使う。
//   node scripts/status.mjs            … 画面へ
//   node scripts/status.mjs --out FILE … Markdown をファイルへ（Docs to Obsidian が STATUS.md として置く）
//   node scripts/status.mjs --check    … 文書の先頭プロパティの抜け・古い候補があれば終了コード 1（CI の警告用）
//
// 古い候補: 文書の先頭プロパティ `covers:` に書いたコードが、文書の最後の変更より後に変わったもの。
// 基準は文書の `reviewed:`（中身をコードと突き合わせた日）。無ければ文書の最後の変更日。
// 確かめて直す必要がなければ `reviewed:` を今日にすれば消える。
//
// タスクと参照の鮮度: 進行中なのに作業記録が30日動いていない・task-list に行が無い作業記録・
// 「更新待ち」と書いた版がもう本番 Worker にある（gh で Production Backend の最後の apply を読む）・
// 行番号つきの参照の先が文書より新しい。D-072 からの判断の記録に「結果」が無い。
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const outFile = args.includes('--out') ? args[args.indexOf('--out') + 1] : null
const checkOnly = args.includes('--check')

const git = (...a) => { try { return execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim() } catch { return '' } }
// git の履歴が無い（まだ commit していない）ファイルは、ファイルの更新時刻で見る（0 だと 1970 年から動いていない扱いになる）
const lastChange = (p) => Number(git('log', '-1', '--format=%ct', '--', p)) ||
  (existsSync(join(root, p)) ? Math.floor(statSync(join(root, p)).mtimeMs / 1000) : 0)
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

// ---- タスクと参照の鮮度（文書の covers では拾えない「状態の嘘」を拾う）
const now = Date.now() / 1000
const TASKS_DIR = 'docs/quality-foundation/tasks'
const STALE_PROGRESS_DAYS = 30
const allIds = new Set()
for (const line of read('docs/quality-foundation/task-list.md').split('\n')) {
  const c = line.split('|').map((s) => s.trim())
  if (c.length >= 3 && /^[A-Z][A-Z0-9]*-[0-9A-Z]+$/.test(c[1])) allIds.add(c[1])
}
const isRecord = (p) => (frontmatter(read(p)) || {}).status === '記録'
// 1) 進行中なのに作業記録が長く動いていない
const staleProgress = []
for (const t of tasks.filter((t) => t.state === '進行中')) {
  const f = `${TASKS_DIR}/${t.id}.md`
  if (!existsSync(join(root, f))) continue
  const days = Math.floor((now - lastChange(f)) / 86400)
  if (days >= STALE_PROGRESS_DAYS) staleProgress.push({ id: t.id, f, days })
}
// 2) task-list に行が無いのに tasks/ にファイルが残っている（完了したら消す。残す記録は status: 記録）
const orphans = readdirSync(join(root, TASKS_DIR)).filter((n) => n.endsWith('.md'))
  .map((n) => `${TASKS_DIR}/${n}`)
  .filter((f) => !allIds.has(f.split('/').pop().replace(/\.md$/, '')) && !isRecord(f))
// 3) 「本番の更新待ち」と書いた版が、もう本番 Worker に出ている
const REC_SKIP = /^docs\/quality-foundation\/(sessions|decisions)\/|^docs\/research\//
const scanDocs = []
const walk2 = (d) => {
  for (const n of readdirSync(join(root, d)).sort()) {
    const p = `${d}/${n}`
    if (statSync(join(root, p)).isDirectory()) walk2(p)
    else if (p.endsWith('.md') && !REC_SKIP.test(p) && !isRecord(p)) scanDocs.push(p)
  }
}
walk2('docs')
scanDocs.push('AGENTS.md')
function prodCommit() {
  // Production Backend の最後に成功した apply（run-name が「(apply)」で終わる）。gh が無い・読めないときは null
  try {
    const out = execFileSync('gh', ['api', 'repos/musaikun/inventory/actions/workflows/production-backend.yml/runs?status=success&per_page=20',
      '--jq', '.workflow_runs[] | select(.display_title | endswith("(apply)")) | .head_sha'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const sha = out.split('\n')[0].trim()
    if (!sha) return null
    if (!git('cat-file', '-t', sha)) git('fetch', '-q', 'origin', sha)
    return git('cat-file', '-t', sha) ? sha : null
  } catch { return null }
}
const PENDING = /更新待ち|デプロイ待ち|再デプロイ後|本番に未反映/
const pendingDone = []
let prodSha = null
const pendingLines = []
for (const p of scanDocs) {
  read(p).split('\n').forEach((line, i) => {
    if (!PENDING.test(line)) return
    const vers = [...line.matchAll(/\b(0\.\d+\.\d+)\b/g)].map((m) => m[1])
    if (vers.length) pendingLines.push({ p, n: i + 1, vers })
  })
}
if (pendingLines.length) prodSha = prodCommit()
const verCommit = new Map()
const commitOf = (v) => {
  if (!verCommit.has(v)) verCommit.set(v, git('log', '--reverse', '--format=%H', `-S"version": "${v}"`, '--', 'app/package.json').split('\n')[0] || '')
  return verCommit.get(v)
}
if (prodSha) {
  for (const { p, n, vers } of pendingLines) {
    for (const v of vers) {
      const c = commitOf(v)
      if (!c) continue
      try { execFileSync('git', ['merge-base', '--is-ancestor', c, prodSha], { cwd: root, stdio: 'ignore' }); pendingDone.push({ p, n, v }) } catch { /* まだ本番に無い */ }
    }
  }
}
// 4) 行番号つきの参照（`RoomDO.js:64` など）で、指す先のコードが文書より後に変わったもの（行がずれている）
const tracked = git('ls-files').split('\n')
const resolveRef = (ref) => {
  if (tracked.includes(ref)) return ref
  const hits = tracked.filter((f) => f === ref || f.endsWith(`/${ref}`))
  return hits.length === 1 ? hits[0] : null
}
const lineRefs = []
for (const p of scanDocs) {
  const text = read(p)
  const docT = lastChange(p)
  for (const m of text.matchAll(/([A-Za-z0-9_./-]+\.(?:js|vue|mjs|ts|toml|yml|sql)):(\d+)(?:-\d+)?/g)) {
    const f = resolveRef(m[1].replace(/^(\.\.\/)+/, ''))
    if (!f) continue
    if (lastChange(f) > docT) lineRefs.push({ p, ref: m[0] })
  }
}

// 5) 判断の記録（D-072 から）に「結果」（良い面と、悪い面＝何を諦めたか）が無い（Nygard の ADR の Consequences）
const DEC_DIR = 'docs/quality-foundation/decisions'
const CONSEQ_FROM = 72
const noConsequence = readdirSync(join(root, DEC_DIR)).filter((n) => /^D-\d+\.md$/.test(n))
  .filter((n) => Number(n.slice(2, -3)) >= CONSEQ_FROM)
  .map((n) => `${DEC_DIR}/${n}`)
  .filter((f) => !/^- 結果/m.test(read(f)))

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
L.push('## タスクと参照の鮮度', '')
if (staleProgress.length) { L.push(`### 進行中なのに ${STALE_PROGRESS_DAYS}日以上動いていない（${staleProgress.length}）`); for (const t of staleProgress) L.push(`- ${t.id} — ${t.f} は ${t.days}日前から変わっていない`); L.push('') }
if (orphans.length) { L.push(`### task-list に行が無い作業記録（${orphans.length}）— 完了なら消す・残すなら status: 記録`); for (const f of orphans) L.push(`- ${f}`); L.push('') }
if (pendingDone.length) { L.push(`### 「更新待ち」と書いた版がもう本番にある（${pendingDone.length}）`); for (const x of pendingDone) L.push(`- ${x.p}:${x.n} — ${x.v} は本番 Worker（${prodSha.slice(0, 8)}）に含まれる`); L.push('') }
if (pendingLines.length && !prodSha) L.push(`> 「更新待ち」の行が ${pendingLines.length} 件あるが、本番の commit を読めなかった（gh が使えない）ので確かめていない`, '')
if (lineRefs.length) { L.push(`### 行番号の参照で、指す先が文書より新しい（${lineRefs.length}）— 行がずれているかも`); for (const x of lineRefs) L.push(`- ${x.p} — ${x.ref}`); L.push('') }
if (noConsequence.length) { L.push(`### 判断の記録に「結果」が無い（${noConsequence.length}）— 良い面と、悪い面（何を諦めたか）`); for (const f of noConsequence) L.push(`- ${f}`); L.push('') }
if (!staleProgress.length && !orphans.length && !pendingDone.length && !lineRefs.length && !noConsequence.length) L.push('問題なし', '')
L.push('## 文書の一覧', '')
for (const d of docRows) L.push(`- [${d.p.replace(/^docs\//, '')}](${d.p}) — ${d.status}${d.reviewed ? `（確認 ${d.reviewed}）` : ''} — ${d.summary}`)
const md = L.join('\n') + '\n'

if (checkOnly) {
  const n = stale.length + badCover.length + missing.length + staleProgress.length + orphans.length + pendingDone.length + lineRefs.length + noConsequence.length
  if (n) {
    for (const s of stale) console.log(`::warning file=${s.p}::古い候補: ${s.c} が文書より ${s.days} 日新しい`)
    for (const b of badCover) console.log(`::warning::covers のパスが無い: ${b}`)
    for (const m of missing) console.log(`::warning file=${m}::先頭プロパティ（summary・status）が無い`)
    for (const t of staleProgress) console.log(`::warning file=${t.f}::${t.id} は進行中なのに ${t.days} 日動いていない`)
    for (const f of orphans) console.log(`::warning file=${f}::task-list に行が無い作業記録（完了なら消す・残すなら status: 記録）`)
    for (const x of pendingDone) console.log(`::warning file=${x.p},line=${x.n}::「更新待ち」の ${x.v} はもう本番 Worker にある`)
    for (const f of noConsequence) console.log(`::warning file=${f}::判断の記録に「- 結果:」（良い面と、悪い面＝何を諦めたか）が無い`)
    for (const x of lineRefs) console.log(`::warning file=${x.p}::行番号の参照 ${x.ref} の先が文書より新しい（行がずれているかも）`)
    console.log(`文書の鮮度: 古い候補 ${stale.length}・covers 不正 ${badCover.length}・プロパティ無し ${missing.length}・止まった進行中 ${staleProgress.length}・残った作業記録 ${orphans.length}・本番済みの更新待ち ${pendingDone.length}・ずれた行番号 ${lineRefs.length}・結果の無い判断 ${noConsequence.length}`)
    process.exit(1)
  }
  console.log('文書の鮮度 OK')
} else if (outFile) {
  writeFileSync(outFile, md)
} else {
  process.stdout.write(md.replace(/^---[\s\S]*?---\n\n/, ''))
}
