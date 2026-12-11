// 提供元の変化を見張る（OPS-002）。Pantops が頼っている技術・環境の側で起きた変化のうち、
// こちらの変更が要りそうなものを、週に一度まとめて知らせる。
//
// なぜ要るか:
//   2026-12-09、Cloudflare CLI（cf）1.0 の正式リリースを調べたところ、Worker の Wrangler が 3 のままで、
//   v3 の保守が 2027年Q1 で切れることに初めて気づいた（CF-002）。E2E の補助関数も、新しい Miniflare が
//   置くファイルで壊れていた。提供元の告知は待っていても届かないので、機械で見に行く。
//
// 見るもの（対象は scripts/upstream-watch.json）:
//   1. npm: app・worker・e2e の直接の依存の、入っている版（lockfile）と最新版。メジャーが遅れている・非推奨になった
//   2. Node.js: CI の node-version と extraNodeCycles の保守終了（endoflife.date）
//   3. GitHub Actions: workflow の `uses: owner/repo@vN`（SHA で固定したものは後ろの `# vN.x.y`）と、その action の最新リリースのメジャー
//   4. Cloudflare の changelog（RSS）: 直近 changelogDays 日の項目。keywords を含むものは「要確認」
//   5. Worker の compatibility_date の古さ
//   6. deadlines: 人が書いた期限（{ key, date: "YYYY-MM-DD", what, url }）
//
// 使い方:
//   node scripts/upstream-watch.mjs           今の状態を Markdown で標準出力へ（GitHub には書かない）
//   node scripts/upstream-watch.mjs --issue   label upstream-watch の issue 1件に今の状態を書き、
//                                             前回なかったものだけをコメントで知らせる（GITHUB_TOKEN・GITHUB_REPOSITORY）
//
// 知らせ方: 「前回なかったもの」は、issue 本文の末尾に隠して残した key の一覧と比べて決める。
//   直ったものは一覧から外れ、また起きればもう一度知らせる。
// 落とし方: 取りに行けなかった先があっても止めない（その旨を報告に書く）。見張りが CI を赤くしない。
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CONFIG = JSON.parse(readFileSync(path.join(ROOT, 'scripts/upstream-watch.json'), 'utf8'))
const DAY = 86400000
const NOW = Date.now()
const LABEL = 'upstream-watch'
const TITLE = '提供元の変化（自動・週1）'
const STATE_RE = /<!-- upstream-watch-state: (\[.*?\]) -->/s

const errors = []
const findings = []   // { key, level: 'act'|'check', text, url? } … key があるものだけ知らせる
const notes = []      // 知らせない参考（小さな版の遅れの数など）

const add = (key, level, text, url) => findings.push({ key, level, text, url })

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { 'user-agent': 'pantops-upstream-watch', ...headers } })
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return res.json()
}

async function getText(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'pantops-upstream-watch' } })
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return res.text()
}

const major = v => Number(String(v).replace(/^[^\d]*/, '').split('.')[0])
// a が b より新しいか（x.y.z だけを比べる。prerelease は見ない）
const newer = (a, b) => {
  const pa = String(a).split(/[.-]/).map(Number), pb = String(b).split(/[.-]/).map(Number)
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0)
  return false
}
const days = ms => Math.round(ms / DAY)

// 1. npm
async function checkNpm() {
  const latestCache = new Map()
  const latest = async name => {
    if (!latestCache.has(name)) {
      latestCache.set(name, getJson(`https://registry.npmjs.org/${name.replace('/', '%2f')}/latest`).catch(e => { errors.push(`npm ${name}: ${e.message}`); return null }))
    }
    return latestCache.get(name)
  }
  for (const dir of CONFIG.npmDirs) {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, dir, 'package.json'), 'utf8'))
    const lock = JSON.parse(readFileSync(path.join(ROOT, dir, 'package-lock.json'), 'utf8'))
    const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
    let minorBehind = []
    await Promise.all(names.map(async name => {
      const installed = lock.packages?.[`node_modules/${name}`]?.version
      const meta = await latest(name)
      if (!installed || !meta) return
      if (meta.deprecated) add(`npm:${name}:deprecated`, 'act', `npm \`${name}\`（${dir}）が非推奨になった: ${meta.deprecated}`, `https://www.npmjs.com/package/${name}`)
      if (major(meta.version) > major(installed)) {
        add(`npm:${dir}:${name}:major${major(meta.version)}`, 'check', `npm \`${name}\`（${dir}）: 入っているのは ${installed}、最新は ${meta.version}（メジャーが上がった）`, `https://www.npmjs.com/package/${name}`)
      } else if (newer(meta.version, installed)) {   // xlsx のように npm の外から入れたものは npm の方が古い
        minorBehind.push(`${name} ${installed}→${meta.version}`)
      }
    }))
    if (minorBehind.length) notes.push(`npm（${dir}）: 同じメジャーの中で新しい版がある ${minorBehind.length} 件（${minorBehind.sort().join('、')}）`)
  }
  for (const name of CONFIG.npmExtra) {
    const meta = await latest(name)
    if (meta) add(`npm-extra:${name}:major${major(meta.version)}`, 'check', `npm \`${name}\`（入れていない・見張りだけ）の最新は ${meta.version}`, `https://www.npmjs.com/package/${name}`)
  }
}

// 2. Node.js
async function checkNode() {
  const cycles = new Set(CONFIG.extraNodeCycles)
  for (const f of readdirSync(path.join(ROOT, '.github/workflows'))) {
    const text = readFileSync(path.join(ROOT, '.github/workflows', f), 'utf8')
    for (const m of text.matchAll(/node-version:\s*['"]?(\d+)/g)) cycles.add(m[1])
  }
  let table
  try { table = await getJson('https://endoflife.date/api/nodejs.json') } catch (e) { errors.push(`Node.js: ${e.message}`); return }
  for (const c of [...cycles].sort()) {
    const row = table.find(r => r.cycle === c)
    if (!row) { add(`node:${c}:unknown`, 'check', `Node.js ${c} が endoflife.date に無い`); continue }
    const left = Date.parse(row.eol) - NOW
    if (left < CONFIG.nodeEolWarnDays * DAY) {
      add(`node:${c}:eol`, 'act', `Node.js ${c} の保守終了が ${row.eol}（あと ${days(left)} 日）`, 'https://endoflife.date/nodejs')
    } else {
      notes.push(`Node.js ${c}: 保守終了 ${row.eol}`)
    }
  }
}

// 3. GitHub Actions
async function checkActions() {
  const used = new Map()   // repo → Set(major)
  for (const f of readdirSync(path.join(ROOT, '.github/workflows'))) {
    const text = readFileSync(path.join(ROOT, '.github/workflows', f), 'utf8')
    // `@vN` か、SHA で固定した `@<40桁> # vN.x.y`（SUPP-04）
    for (const m of text.matchAll(/uses:\s*([\w.-]+\/[\w.-]+)(?:\/[^@\s]*)?@(?:v(\d+)|[0-9a-f]{40}\s+#\s*v(\d+))/g)) {
      if (!used.has(m[1])) used.set(m[1], new Set())
      used.get(m[1]).add(Number(m[2] ?? m[3]))
    }
  }
  const headers = process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}
  await Promise.all([...used].map(async ([repo, majors]) => {
    let rel
    try { rel = await getJson(`https://api.github.com/repos/${repo}/releases/latest`, headers) } catch (e) { errors.push(`action ${repo}: ${e.message}`); return }
    const latestMajor = major(rel.tag_name)
    const oldest = Math.min(...majors)
    if (latestMajor > oldest) add(`action:${repo}:v${latestMajor}`, 'check', `Action \`${repo}\`: 使っているのは v${[...majors].join('・v')}、最新は ${rel.tag_name}`, `https://github.com/${repo}/releases`)
  }))
}

// 4. Cloudflare changelog
const decode = s => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
async function checkChangelog() {
  const seen = new Set()
  const since = NOW - CONFIG.changelogDays * DAY
  for (const feed of CONFIG.cloudflareFeeds) {
    let xml
    try { xml = await getText(`https://developers.cloudflare.com/changelog/rss/${feed}.xml`) } catch (e) { errors.push(`changelog ${feed}: ${e.message}`); continue }
    for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const pick = tag => decode(item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1] ?? '')
      const link = pick('link').trim()
      const date = Date.parse(pick('pubDate'))
      if (!link || seen.has(link) || !(date >= since)) continue
      seen.add(link)
      const title = pick('title').trim()
      const body = pick('description').replace(/<[^>]+>/g, ' ').toLowerCase()
      const hits = CONFIG.keywords.filter(k => (title.toLowerCase() + ' ' + body).includes(k))
      const day = new Date(date).toISOString().slice(0, 10)
      add(`cl:${link}`, hits.length ? 'check' : 'info', `${day} ${title}${hits.length ? `（${hits.join('・')}）` : ''}`, link)
    }
  }
}

// 5. compatibility_date
function checkCompatDate() {
  const toml = readFileSync(path.join(ROOT, 'worker/wrangler.toml'), 'utf8')
  const d = toml.match(/^compatibility_date\s*=\s*"([\d-]+)"/m)?.[1]
  if (!d) return
  const age = NOW - Date.parse(d)
  if (age > CONFIG.compatDateMaxAgeDays * DAY) add(`compat:${d}`, 'check', `Worker の compatibility_date が ${d}（${days(age)} 日前）。上げるときは docs/standards/cloudflare.md の手順`, 'https://developers.cloudflare.com/workers/configuration/compatibility-dates/')
}

// 6. 人が書いた期限
function checkDeadlines() {
  for (const d of CONFIG.deadlines) {
    const left = Date.parse(d.date) - NOW
    if (left < CONFIG.deadlineWarnDays * DAY) add(`deadline:${d.key}`, 'act', `${d.what}: ${d.date}（あと ${days(left)} 日）`, d.url)
  }
}

const LEVEL = { act: '対応が要る', check: '要確認', info: '参考' }
const line = f => `- ${f.text}${f.url ? ` — ${f.url}` : ''}`
function render(list, heading) {
  const out = [heading]
  for (const lv of ['act', 'check', 'info']) {
    const xs = list.filter(f => f.level === lv)
    if (!xs.length) continue
    out.push('', `### ${LEVEL[lv]}（${xs.length}）`, ...xs.map(line))
  }
  return out.join('\n')
}

function body(keys) {
  const out = [
    `最終確認: ${new Date(NOW).toISOString().slice(0, 16).replace('T', ' ')} UTC（\`.github/workflows/upstream-watch.yml\` → \`scripts/upstream-watch.mjs\`）`,
    '',
    '対応が要るものは `docs/quality-foundation/task-list.md` へ積む。見張る対象は `scripts/upstream-watch.json`。',
    '',
    render(findings, '## 今の状態'),
  ]
  if (notes.length) out.push('', '### 知らせない参考', ...notes.map(n => `- ${n}`))
  if (errors.length) out.push('', '### 取りに行けなかった先', ...errors.map(e => `- ${e}`))
  out.push('', `<!-- upstream-watch-state: ${JSON.stringify(keys)} -->`)
  return out.join('\n')
}

async function gh(method, url, data) {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${url}`, {
    method,
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'pantops-upstream-watch', 'content-type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  })
  if (!res.ok && !(method === 'POST' && url === '/labels' && res.status === 422)) throw new Error(`${method} ${url}: ${res.status} ${await res.text()}`)
  return res.status === 204 ? null : res.json()
}

async function writeIssue() {
  const keys = findings.map(f => f.key).sort()
  await gh('POST', '/labels', { name: LABEL, color: 'c5def5', description: '提供元の変化（scripts/upstream-watch.mjs）' })
  const open = await gh('GET', `/issues?state=open&labels=${LABEL}&per_page=10`)
  const issue = open.find(i => !i.pull_request)
  const before = issue ? JSON.parse(issue.body?.match(STATE_RE)?.[1] ?? '[]') : []
  const fresh = findings.filter(f => !before.includes(f.key))
  let number = issue?.number
  if (issue) await gh('PATCH', `/issues/${number}`, { body: body(keys) })
  else number = (await gh('POST', '/issues', { title: TITLE, body: body(keys), labels: [LABEL] })).number
  if (fresh.length) {
    await gh('POST', `/issues/${number}/comments`, { body: render(fresh, `## 新しく見つかったこと（${new Date(NOW).toISOString().slice(0, 10)}）`) + '\n\n対応が要るものは task-list へ積む。' })
  }
  console.log(`issue #${number}: 今 ${findings.length} 件、新しく ${fresh.length} 件`)
}

await Promise.all([checkNpm(), checkNode(), checkActions(), checkChangelog()])
checkCompatDate()
checkDeadlines()

if (process.argv.includes('--issue')) {
  if (!process.env.GITHUB_TOKEN || !process.env.GITHUB_REPOSITORY) { console.error('GITHUB_TOKEN と GITHUB_REPOSITORY が要る'); process.exit(2) }
  await writeIssue()
} else {
  console.log(body(findings.map(f => f.key).sort()).replace(STATE_RE, '').trimEnd())
}
