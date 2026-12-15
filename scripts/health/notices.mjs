// 品質の測定: 点にしない通知の項目（KM-02・REQ-04・SEC-15・ARCH-03・OBS-04・AGENT-03）。HEALTH-001。
// 止まっているもの・待たせているものを件数と日数で出すだけ。触れば消えるので点にしない（rubric の info）。
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const DAY = 86400000
const TASK_LIST = 'docs/quality-foundation/task-list.md'
const TASKS_DIR = 'docs/quality-foundation/tasks'
const SEC_REVIEW = 'docs/security-review.md'
const BASELINE = 'scripts/structure-baseline.json'

const git = (root, args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 << 20 })
  return r.status === 0 ? r.stdout : null
}
const days = (now, ms) => Math.floor((Date.parse(now) - ms) / DAY)
const lastChange = (root, file) => Number(git(root, ['log', '-1', '--format=%ct', '--', file])?.trim() || 0) * 1000
// その行を最後に変えた時刻（git blame）。行の状態がその時からだと見なす
const lineTime = (root, file, n) => Number(git(root, ['blame', '--porcelain', '-L', `${n},${n}`, '--', file])?.match(/^author-time (\d+)/m)?.[1] ?? 0) * 1000

export function taskRows(text) {
  const rows = []
  text.split('\n').forEach((line, i) => {
    const c = line.split('|').map((s) => s.trim())
    if (c.length >= 5 && /^[A-Z][A-Z0-9]*-[0-9A-Z]+$/.test(c[1])) rows.push({ id: c[1], state: c[3], line: i + 1 })
  })
  return rows
}

// KM-02: 進行中なのに作業記録（tasks/<ID>.md）が30日動いていない（status.mjs と同じ決まり）
export function stalledTasks(root, now, limit = 30) {
  const ids = []
  for (const t of taskRows(readFileSync(join(root, TASK_LIST), 'utf8')).filter((t) => t.state === '進行中')) {
    const f = `${TASKS_DIR}/${t.id}.md`
    if (!existsSync(join(root, f))) continue
    const d = days(now, lastChange(root, f))
    if (d >= limit) ids.push({ id: t.id, days: d })
  }
  return { v: ids.length, ids }
}

// REQ-04: User 待ち（レビュー待ち）の件数と最長の日数。作業記録があればその最後の変更、無ければ task-list の行の最後の変更から
export function userWaiting(root, now) {
  const items = taskRows(readFileSync(join(root, TASK_LIST), 'utf8')).filter((t) => t.state === 'レビュー待ち').map((t) => {
    const f = `${TASKS_DIR}/${t.id}.md`
    const at = existsSync(join(root, f)) ? lastChange(root, f) : lineTime(root, TASK_LIST, t.line)
    return { id: t.id, days: days(now, at) }
  }).sort((a, b) => b.days - a.days)
  return { v: items.length, max_days: items[0]?.days ?? 0, items }
}

// SEC-15: security-review.md の表の P0・P1 の行。経過日数はその行を最後に変えた日から
export function securityBacklog(root, now) {
  const rows = []
  readFileSync(join(root, SEC_REVIEW), 'utf8').split('\n').forEach((line, i) => {
    const m = line.match(/^\|\s*(P0|P1)\s*\|/)
    if (m) rows.push({ p: m[1], days: days(now, lineTime(root, SEC_REVIEW, i + 1)) })
  })
  return { v: rows.length, p0: rows.filter((r) => r.p === 'P0').length, p1: rows.filter((r) => r.p === 'P1').length, max_days: Math.max(0, ...rows.map((r) => r.days)) }
}

// ARCH-03: 記録した大きいファイルの総行数と、30日前の記録との差
export function bigFilesTrend(root, now) {
  const sum = (json) => Object.values(JSON.parse(json)).reduce((a, n) => a + n, 0)
  const v = sum(readFileSync(join(root, BASELINE), 'utf8'))
  const before = git(root, ['rev-list', '-1', `--before=${new Date(Date.parse(now) - 30 * DAY).toISOString()}`, 'HEAD'])?.trim()
  const old = before ? git(root, ['show', `${before}:${BASELINE}`]) : null
  const prev = old ? sum(old) : null
  return { v, prev, delta: prev == null ? null : v - prev }
}

// OBS-04: 運用の報告（label ops-report）の「新しいエラー」の知らせのうち、反応（リアクション・後の人のコメント）が無いもの
export function opsBacklog({ repo, api, now }) {
  const issues = api(`repos/${repo}/issues?labels=ops-report&state=open&per_page=5`).filter((i) => !i.pull_request)
  const open = []
  for (const i of issues) {
    const comments = []
    for (let page = 1; page <= 10; page++) {
      const got = api(`repos/${repo}/issues/${i.number}/comments?per_page=100&page=${page}`)
      comments.push(...got)
      if (got.length < 100) break
    }
    const human = comments.filter((c) => c.user?.type !== 'Bot' && !/\[bot\]$/.test(c.user?.login ?? ''))
    for (const c of comments.filter((c) => c.body?.startsWith('## 新しいエラー'))) {
      const answered = (c.reactions?.total_count ?? 0) > 0 || human.some((h) => Date.parse(h.created_at) > Date.parse(c.created_at))
      if (!answered) open.push(days(now, Date.parse(c.created_at)))
    }
  }
  return { v: Math.max(0, ...open), unanswered: open.length, issues: issues.length }
}

// AGENT-03: 四半期の評価（5軸）の記録 docs/quality-foundation/assessments/<YYYY>-Q<n>.md の先頭の assessed_at・assessor。
// docs に置くので、Docs to Obsidian が R2（Obsidian）へも写す。前回からの日数と、次の期限（今の四半期の終わり）を出す
export const ASSESSMENTS = 'docs/quality-foundation/assessments'
export function quarterlyDue(root, now) {
  const d = new Date(now), q = Math.floor(d.getUTCMonth() / 3)
  const due = new Date(Date.UTC(d.getUTCFullYear(), q * 3 + 3, 0)).toISOString().slice(0, 10)
  const dir = join(root, ASSESSMENTS)
  const recs = existsSync(dir) ? readdirSync(dir).filter((n) => /^\d{4}-Q[1-4]\.md$/.test(n)).map((n) => {
    const head = readFileSync(join(dir, n), 'utf8').slice(0, 600)
    return { file: n, at: head.match(/^assessed_at:\s*(\d{4}-\d{2}-\d{2})/m)?.[1], by: head.match(/^assessor:\s*(.+)$/m)?.[1]?.trim() }
  }).filter((r) => r.at).sort((a, b) => b.at.localeCompare(a.at)) : []
  if (!recs.length) return { v: null, none: true, due }
  return { v: days(now, Date.parse(recs[0].at)), last: recs[0].file, assessor: recs[0].by ?? null, due }
}
