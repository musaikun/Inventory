#!/usr/bin/env node
// 運用の報告（HARN-001 の A・D）。人と AI が、本番の不具合と溜まった掃除に気づくための1枚。
//   1) 本番のエラー: Worker の GET /ops/errors（鍵 OPS_READ_KEY）から直近7日の要約
//   2) 掃除: status.mjs --check の警告（古い文書・放置タスクなど）と、大きなファイルの上位（structure-baseline.json）
//
//   node scripts/ops-report.mjs           … 手元で全部を表示（エラーの文面・場所・版まで）。鍵は OPS_READ_KEY か、
//                                           クラウドのセッションではネットワークの秘密（X-Ops-Key を proxy が足す）
//   node scripts/ops-report.mjs --issue   … label ops-report の issue 1件を書き換える（.github/workflows/ops-report.yml が毎日）
//
// **リポジトリは公開**。issue と job summary にはエラーの件数だけを書き、文面・場所・版は書かない
// （エラーの記録は運営だけが読む → D-057・プライバシーポリシー「外部のエラー収集サービスには送りません」）。
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const BASE = process.env.OPS_BASE_URL || 'https://inventory-sync.yuya-takaki.workers.dev'
const LABEL = 'ops-report'
const TITLE = '運用の報告（本番のエラー・掃除）'
const STATE_RE = /<!-- ops-report-state: (\[.*?\]) -->/
const DAYS = 7
const now = new Date().toISOString().slice(0, 16).replace('T', ' ')
const cell = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 140)

const ISSUE = process.argv.includes('--issue')
async function errors() {
  // 手元（クラウドのセッション）では proxy が本物の鍵に差し替える。仮の値を送る
  const key = process.env.OPS_READ_KEY || (ISSUE ? '' : 'set-by-proxy')
  if (!key) return { note: '鍵 `OPS_READ_KEY` が無いので読めない（GitHub の secret と Worker の secret に同じ値を入れる → docs/ci-cd.md）', rows: [] }
  try {
    const res = await fetch(`${BASE}/ops/errors?days=${DAYS}`, { headers: { 'X-Ops-Key': key, 'user-agent': 'pantops-ops-report' } })
    if (res.status === 404) return { note: '本番の Worker に読む口がまだ無い（Production Backend の apply 後に読める）', rows: [] }
    if (res.status === 401) return { note: '鍵が違う（OPS_READ_KEY・クラウドのセッションならネットワークの秘密 X-Ops-Key）', rows: [] }
    if (!res.ok) return { note: `読めなかった（${res.status}）`, rows: [] }
    return { note: '', rows: (await res.json()).rows ?? [] }
  } catch (e) {
    return { note: `読めなかった（${e.message}）`, rows: [] }
  }
}

function housekeeping() {
  let warn = ''
  try { warn = execFileSync('node', ['scripts/status.mjs', '--check'], { cwd: root, encoding: 'utf8', env: process.env }).trim() } catch (e) { warn = `${e.stdout ?? ''}${e.stderr ?? ''}`.trim() }
  const big = Object.entries(JSON.parse(readFileSync(join(root, 'scripts/structure-baseline.json'), 'utf8')))
  return { warn, big }
}

function render(err, hk) {
  const out = [`# ${TITLE}`, '', `${now} UTC 時点。毎日書き換える（\`scripts/ops-report.mjs\`）。対応が要るものは task-list へ積む。`, '']
  out.push(`## 本番のエラー（直近${DAYS}日・回数の多い順）`, '')
  if (err.note) out.push(err.note)
  else if (!err.rows.length) out.push('なし')
  else if (ISSUE) {
    const total = err.rows.reduce((a, r) => a + (r.n ?? 0), 0)
    out.push(`${err.rows.length}種類・合計${total}回（上位${err.rows.length}種類まで）。中身はここに書かない（公開リポジトリ）。`,
      '読む: `node scripts/ops-report.mjs`（鍵 OPS_READ_KEY か、クラウドのセッションのネットワークの秘密）')
  } else {
    out.push('| 回数 | 店 | 種類 | 文面 | 場所 | 版 | 最後 |', '|---:|---:|---|---|---|---|---|')
    for (const r of err.rows) out.push(`| ${r.n} | ${r.shops} | ${r.source}/${r.kind} | ${cell(r.message)} | ${cell(r.path)} | ${cell(r.version)} | ${cell(r.last).slice(0, 16)} |`)
  }
  out.push('', '## 掃除', '', '### 文書とタスクの鮮度（`node scripts/status.mjs --check`）', '', '```', hk.warn || '（出力なし）', '```')
  out.push('', `### 大きなファイル（500行超え ${hk.big.length}件の上位10。増やさず、触るついでに分ける）`, '')
  for (const [p, n] of hk.big.slice(0, 10)) out.push(`- \`${p}\` ${n}行`)
  return out
}

async function gh(method, url, data) {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${url}`, {
    method,
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'pantops-ops-report', 'content-type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  })
  if (!res.ok && !(method === 'POST' && url === '/labels' && res.status === 422)) throw new Error(`${method} ${url}: ${res.status} ${await res.text()}`)
  return res.status === 204 ? null : res.json()
}

const err = await errors()
const lines = render(err, housekeeping())
const keys = err.rows.map((r) => r.fingerprint).filter(Boolean).sort()

if (ISSUE) {
  if (!process.env.GITHUB_TOKEN || !process.env.GITHUB_REPOSITORY) { console.error('GITHUB_TOKEN と GITHUB_REPOSITORY が要る'); process.exit(2) }
  await gh('POST', '/labels', { name: LABEL, color: 'fbca04', description: '運用の報告（scripts/ops-report.mjs）' })
  const issue = (await gh('GET', `/issues?state=open&labels=${LABEL}&per_page=10`)).find((i) => !i.pull_request)
  const before = issue ? JSON.parse(issue.body?.match(STATE_RE)?.[1] ?? '[]') : []
  // 読めなかった日は前の印を残す（次に読めた日に、もう知らせたエラーをまた知らせない）
  const state = err.note ? before : [...new Set([...before.slice(-500), ...keys])]
  const body = [...lines, '', `<!-- ops-report-state: ${JSON.stringify(state)} -->`].join('\n')
  let number = issue?.number
  if (issue) await gh('PATCH', `/issues/${number}`, { body })
  else number = (await gh('POST', '/issues', { title: TITLE, body, labels: [LABEL] })).number
  const fresh = err.rows.filter((r) => r.fingerprint && !before.includes(r.fingerprint))
  if (fresh.length) {
    await gh('POST', `/issues/${number}/comments`, {
      body: `## 新しいエラー ${fresh.length}種類（合計${fresh.reduce((a, r) => a + (r.n ?? 0), 0)}回）\n\n中身は \`node scripts/ops-report.mjs\` で読む（公開リポジトリなので文面はここに書かない）。`,
    })
  }
  console.log(`issue #${number}: エラー ${err.rows.length}件（新しく ${fresh.length}件）${err.note ? '・' + err.note : ''}`)
} else {
  console.log(lines.join('\n'))
}
