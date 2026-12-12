// 品質の測定: 本番の画面に出す道の実測（QA-02・DX-04・CICD-02〜05）。HEALTH-001。
// develop への push ごとの関門（develop-preview.yml）の実行の記録と、git の履歴だけを読む。
// どれも rubric では provisional か info（標本がそろうまで点にしない）。値と件数を並べて出す。
import { spawnSync } from 'node:child_process'

const DAY = 86400000
const median = (xs) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10)
const round2 = (x) => (x == null ? null : Math.round(x * 100) / 100)
const pct = (a, b) => (b ? round1((100 * a) / b) : null)

// 依存のない手順の失敗は「基盤の失敗」（テストの不安定と分けて数える）
const INFRA_STEP = /^(Set up job|Checkout|Setup Node|Install|Get the built app|Checkout the Wrangler lockfile|Wrangler version)/

// 直し目的の commit（CICD-05 の近似）。件名の頭か、日本語の「直す」「修正」
export const isFix = (subject) => /^(fix|revert|hotfix)\b|^Revert "/i.test(subject) || /修正|直す|直した|直し/.test(subject.split(/[:：]/)[0] ?? '')

export const gitRunner = (root) => (args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 })
  return r.status === 0 ? r.stdout : null
}

export function gateRuns({ repo, api, gate, since }) {
  const runs = []
  for (let page = 1; page <= 10; page++) {
    const got = api(`repos/${repo}/actions/workflows/${gate}/runs?branch=develop&event=push&status=completed&created=>=${since}&per_page=100&page=${page}`).workflow_runs ?? []
    runs.push(...got)
    if (got.length < 100) break
  }
  return runs.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
}

// QA-02: 直近50回の初回の attempt。再実行で緑になった失敗 = 不安定、再実行しなかった失敗 = 未判定、
// 依存の手順で落ちた失敗 = 基盤。取り消し（次の push で止めた回）は母数に入れない
export function flakiness({ repo, api, runs, n = 50 }) {
  const last = runs.slice(-n)
  let flaky = 0, undecided = 0, infra = 0, failed = 0, cancelled = 0
  for (const r of last) {
    const first = r.run_attempt > 1 ? api(`repos/${repo}/actions/runs/${r.id}/attempts/1`).conclusion : r.conclusion
    if (first === 'cancelled') { cancelled++; continue }
    if (first !== 'failure' && first !== 'timed_out') continue
    failed++
    const jobs = api(`repos/${repo}/actions/runs/${r.id}/attempts/1/jobs?per_page=50`).jobs ?? []
    const steps = jobs.filter((j) => j.conclusion === 'failure').flatMap((j) => (j.steps ?? []).filter((s) => s.conclusion === 'failure'))
    if (steps.length && steps.every((s) => INFRA_STEP.test(s.name))) infra++
    else if (r.run_attempt > 1 && r.conclusion === 'success') flaky++
    else undecided++
  }
  const den = last.length - cancelled - infra
  return { v: pct(flaky, den), flaky, undecided, infra, failed, cancelled, runs: last.length }
}

// 成功した回の deploy の job が終わった時刻（DX-04・CICD-03 は直近 n 回だけ job を読む）
function deployTimes({ repo, api, ok, n }) {
  const out = new Map()
  for (const r of ok.slice(-n)) {
    const jobs = api(`repos/${repo}/actions/runs/${r.id}/jobs?per_page=50`).jobs ?? []
    const d = jobs.find((j) => /^Deploy/.test(j.name) && j.conclusion === 'success')
    if (d?.completed_at) out.set(r.id, Date.parse(d.completed_at))
  }
  return out
}

// 各 deploy が初めて本番に出した commit（前の成功した deploy の SHA からの差分）
function shippedCommits(ok, git) {
  const out = []
  for (let i = 0; i < ok.length; i++) {
    const range = i ? `${ok[i - 1].head_sha}..${ok[i].head_sha}` : `${ok[i].head_sha}^!`
    const log = git(['log', '--format=%H%x09%ct%x09%s%x1f%b%x1e', range])
    if (log == null) { out.push(null); continue }
    out.push(log.split('\x1e').map((c) => c.trim()).filter(Boolean).map((c) => {
      const [head, body = ''] = c.split('\x1f')
      const [sha, ct, subject = ''] = head.split('\t')
      return { sha, time: Number(ct) * 1000, subject, body }
    }))
  }
  return out
}

export function deliveryEvidence({ repo, api, git, now, gate = 'develop-preview.yml', days = 30, sample = 30 }) {
  const tn = Date.parse(now)
  const runs = gateRuns({ repo, api, gate, since: new Date(tn - 90 * DAY).toISOString().slice(0, 10) })
  const ok = runs.filter((r) => r.conclusion === 'success')
  const inWindow = (t) => tn - t <= days * DAY
  const out = {}

  out['QA-02.weekly'] = flakiness({ repo, api, runs })

  const done = deployTimes({ repo, api, ok, n: sample })
  const recent = ok.filter((r) => done.has(r.id))
  out['DX-04.weekly'] = { v: round1(median(recent.map((r) => (done.get(r.id) - Date.parse(r.created_at)) / 60000))), n: recent.length }

  const shipped = shippedCommits(ok, git)
  const unknownRange = shipped.filter((s) => s == null).length
  const lead = []
  recent.forEach((r) => {
    const cs = shipped[ok.indexOf(r)] ?? []
    for (const c of cs) lead.push((done.get(r.id) - c.time) / 3600000)
  })
  out['CICD-03.weekly'] = { v: round2(median(lead)), commits: lead.length, deploys: recent.length }

  // CICD-02: 24時間以内に revert か、その deploy の commit の SHA を書いた commit が続いた deploy を失敗とする
  const owner = new Map()
  shipped.forEach((cs, i) => cs?.forEach((c) => owner.set(c.sha, i)))
  const shas = [...owner.keys()]
  const failedAt = new Map() // deploy の添字 → 直した commit の SHA
  shipped.forEach((cs) => cs?.forEach((c) => {
    const text = `${c.subject}\n${c.body}`
    for (const m of text.match(/\b[0-9a-f]{7,40}\b/g) ?? []) {
      // 数字だけの語（run の ID・日付）は SHA と見なさない
      const full = /[a-f]/.test(m) && shas.find((s) => s.startsWith(m))
      if (!full || full === c.sha) continue
      const i = owner.get(full), t = Date.parse(ok[i].updated_at)
      if (c.time >= t - 3600000 && c.time - t <= DAY && !failedAt.has(i)) failedAt.set(i, c.sha)
    }
  }))
  const judged = ok.map((r, i) => ({ r, i })).filter(({ r }) => inWindow(Date.parse(r.updated_at)) && tn - Date.parse(r.updated_at) >= DAY)
  const observing = ok.filter((r) => tn - Date.parse(r.updated_at) < DAY).length
  const failures = judged.filter(({ i }) => failedAt.has(i))
  out['CICD-02.weekly'] = judged.length
    ? { v: pct(failures.length, judged.length), failed: failures.length, deploys: judged.length, observing, unknown_range: unknownRange, failed_shas: failures.map(({ r }) => r.head_sha.slice(0, 8)) }
    : { v: null, none: true, observing, why: `直近${days}日に判定できる反映が無い` }

  // CICD-04: 失敗とした deploy から、直した commit を出した deploy が成功するまで（直近90日）
  const restore = [...failedAt].map(([i, fix]) => {
    const j = owner.get(fix)
    return j == null ? null : (Date.parse(ok[j].updated_at) - Date.parse(ok[i].updated_at)) / 3600000
  }).filter((x) => x != null && x >= 0)
  out['CICD-04.weekly'] = { v: round2(median(restore)), samples: restore.length }

  // CICD-05: 直近30日の deploy のうち、直し目的の commit を含むものの割合
  const win = ok.map((r, i) => ({ r, cs: shipped[i] })).filter(({ r, cs }) => cs && inWindow(Date.parse(r.updated_at)))
  const rework = win.filter(({ cs }) => cs.some((c) => isFix(c.subject))).length
  out['CICD-05.weekly'] = { v: pct(rework, win.length), rework, deploys: win.length }
  return out
}
