// 品質の測定: GitHub の API で読む証拠（HEALTH-001 Phase 1）。gh CLI を使う（Actions では GH_TOKEN）。読むだけ。
import { run, evidence } from './collect-repo.mjs'
import { gateChanges, isGateFile } from './gate-files.mjs'
import { codeScanningEvidence } from './collect-security.mjs'
import { WEEKLY_PARTS } from './weekly.mjs'
import { collect as apiContract } from '../check-api-contract.mjs'
import { SYNC_LEDGER, e2eCaseResults, readLedger, syncParts } from './ledgers.mjs'
import { obsidianEvidence } from './obsidian.mjs'
import { deliveryEvidence, gitRunner } from './delivery.mjs'
import { opsBacklog } from './notices.mjs'
import { prodErrorsEvidence } from './prodErrors.mjs'
import { secretAlertsEvidence } from './secretAlerts.mjs'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const DAY = 86400000
// 新しい gh は端末の制御文字を含む応答（job の記録）を拒むので、使える版では許す（古い版はこの flag を知らない）
let escFlag
const allowEsc = () => (escFlag ??= run('gh', ['api', '--help'], process.cwd()).out.includes('--allow-escape-sequences') ? ['--allow-escape-sequences'] : [])
export function gh(path, { raw = false } = {}) {
  const r = run('gh', ['api', '-H', 'Accept: application/vnd.github+json', ...(raw ? allowEsc() : []), path], process.cwd())
  if (r.code !== 0) throw new Error(`gh api ${path.split('?')[0]}: ${r.out.trim().split('\n').pop()?.slice(0, 160)}`)
  return raw ? r.stdout : JSON.parse(r.stdout)
}

// 関門の E2E の job の記録から、1つの spec が全部緑か（✓ があり ✘ が無い）
export function specGreen(log, spec) {
  const lines = log.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').split('\n').filter((l) => l.includes(`tests/core/${spec}`) || l.includes(`tests/smoke/${spec}`))
  const ok = lines.filter((l) => /✓/.test(l)).length
  const bad = lines.filter((l) => /✘|×/.test(l)).length
  return { pass: ok > 0 && bad === 0, ok, bad }
}

// CICD-01 ②: 検知器が生きているか・変更が24時間以内に届いたか・試しの入力が届いたか（gate-watch.mjs と同じ issue を読む）
export function gateWatchEvidence({ repo, now, api, changes }) {
  const out = {}
  const runs = api(`repos/${repo}/actions/workflows/gate-watch.yml/runs?status=success&per_page=1`).workflow_runs ?? []
  // 検知器の最後の成功の時刻を証拠の時刻にする（2日を超えれば採点で stale → unknown）
  const self = ['.github/workflows/gate-watch.yml', 'scripts/health/gate-watch.mjs', 'scripts/health/gate-files.mjs'].every(isGateFile)
  if (runs[0]) out.detector = { at: runs[0].updated_at, run_id: runs[0].id, value: { pass: self, last_success: runs[0].updated_at, watches_itself: self } }
  const issues = api(`repos/${repo}/issues?labels=gate-change&state=all&per_page=5`).filter((i) => !i.pull_request)
  if (!issues.length) return out
  const first = issues.reduce((a, b) => (Date.parse(a.created_at) < Date.parse(b.created_at) ? a : b))
  const comments = []
  for (const i of issues) for (let page = 1; page <= 20; page++) {
    const got = api(`repos/${repo}/issues/${i.number}/comments?per_page=100&page=${page}`)
    comments.push(...got)
    if (got.length < 100) break
  }
  const trial = comments.filter((c) => c.body.includes('<!-- gate-watch-trial -->')).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0]
  if (trial) out.trial = { at: trial.created_at, value: { pass: true, at: trial.created_at } }
  // 検知器より前（最初の issue の前）の変更は数えない。24時間たっていない変更は観測中
  const DAY = 86400000, t0 = Date.parse(first.created_at), tn = Date.parse(now)
  const target = changes.filter((c) => Date.parse(c.time) >= t0 && tn - Date.parse(c.time) >= DAY)
  const firstSeen = (sha) => Math.min(...comments.filter((c) => c.body.includes(sha)).map((c) => Date.parse(c.created_at)))
  const missing = [], late = []
  for (const c of target) {
    const t = firstSeen(c.sha)
    if (!Number.isFinite(t)) missing.push(c.sha.slice(0, 8))
    else if (t - Date.parse(c.time) > DAY) late.push(c.sha.slice(0, 8))
  }
  out.events = { at: now, value: { pass: !missing.length && !late.length, checked: target.length, observing: changes.filter((c) => tn - Date.parse(c.time) < DAY && Date.parse(c.time) >= t0).length, missing, late } }
  return out
}

// OBS-01: 死活の確認（health-check.yml・6時間ごと）の直近30日の成功率。失敗は本番の異常、取り消し・来なかった回は欠測として別に数える
// （GitHub の定時は遅れたり飛ばされたりするので、欠測は分母に入れない）。対象（本番・Pro Review の Worker と CORS）はまとめて1回
export function uptimeEvidence({ repo, now, api, days = 30, perDay = 4 }) {
  const since = new Date(Date.parse(now) - days * DAY).toISOString().slice(0, 10)
  const runs = []
  for (let page = 1; page <= 5; page++) {
    const got = api(`repos/${repo}/actions/workflows/health-check.yml/runs?status=completed&created=>=${since}&per_page=100&page=${page}`).workflow_runs ?? []
    runs.push(...got)
    if (got.length < 100) break
  }
  const success = runs.filter((r) => r.conclusion === 'success').length
  const failure = runs.filter((r) => r.conclusion === 'failure' || r.conclusion === 'timed_out').length
  const judged = success + failure
  return { value: { v: judged ? Math.round((1000 * success) / judged) / 10 : null, success, failure, missing: Math.max(0, days * perDay - judged), since } }
}

// 週1の測定（quality-weekly.yml）の最後の成功の artifact を読む。証拠の時刻はその run の時刻のまま（古ければ採点で stale）
const ghDownload = (repo, id) => {
  const dir = mkdtempSync(join(tmpdir(), 'weekly-'))
  try {
    const r = run('gh', ['run', 'download', String(id), '-R', repo, '-n', 'weekly-evidence', '-D', dir], process.cwd())
    if (r.code !== 0) throw new Error(`gh run download: ${r.out.trim().split('\n').pop()?.slice(0, 160)}`)
    return JSON.parse(readFileSync(join(dir, 'weekly-evidence.json'), 'utf8'))
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
export function weeklyEvidence({ repo, api, download = ghDownload }) {
  const runs = api(`repos/${repo}/actions/workflows/quality-weekly.yml/runs?status=success&branch=develop&per_page=1`).workflow_runs ?? []
  if (!runs[0]) throw new Error('週1の測定の成功した run が無い')
  const got = download(repo, runs[0].id)
  // 週1の部分だけを受け取る（artifact が他の部分の証拠を混ぜても使わない）
  return (got.evidence ?? []).filter((e) => WEEKLY_PARTS.includes(e.part)).map((e) => ({ ...e, run_id: e.run_id ?? runs[0].id }))
}

export function liveContractEvidence({ repo, api, gate = 'develop-preview.yml', contract = apiContract }) {
  const runs = (wf, n) => api(`repos/${repo}/actions/workflows/${wf}/runs?branch=develop&status=success&per_page=${n}`).workflow_runs ?? []
  const worker = runs('production-backend.yml', 50).find((r) => /apply/.test(r.display_title ?? ''))?.head_sha
  const app = runs(gate, 1)[0]?.head_sha
  if (!worker || !app) return { status: 'error', value: { why: `本番の ${worker ? '画面' : 'Worker'} の commit が分からない` } }
  const { missing } = contract({ appRef: app, workerRef: worker })
  return { value: { pass: missing.length === 0, n: missing.length, app: app.slice(0, 8), worker: worker.slice(0, 8) } }
}

export function collectGithub({ repo, sha, now, root, gate = 'develop-preview.yml', api = gh, download, contract = apiContract }) {
  const out = [], collected = []
  const add = (part, f) => {
    collected.push(part)
    try {
      const r = f()
      if (r) out.push(evidence(part, r.value, { sha, now, provenance: r.provenance ?? 'read', status: r.status, run_id: r.run_id }))
    } catch (e) {
      out.push(evidence(part, { why: String(e.message ?? e).slice(0, 200) }, { sha, now, status: 'error' }))
    }
  }

  // 前提 A-1: リポジトリが公開
  let assumption
  try { assumption = { 'A-1': { holds: api(`repos/${repo}`).private === false } } } catch { assumption = { 'A-1': { holds: null } } }

  // CICD-01 ①: develop のルールセット（force push と削除の禁止）
  add('CICD-01.ruleset', () => {
    const types = new Set(api(`repos/${repo}/rules/branches/develop`).map((r) => r.type))
    return { value: { pass: types.has('non_fast_forward') && types.has('deletion'), types: [...types].sort() } }
  })

  // CICD-01 ②: 関門の定義の変更の事後検知（検知器・時刻の照合・試し）
  collected.push('CICD-01.detector', 'CICD-01.events', 'CICD-01.trial')
  try {
    const changes = root ? gateChanges(root, { since: '30 days ago' }) : []
    const w = gateWatchEvidence({ repo, now, api, changes })
    for (const [name, e] of Object.entries(w)) out.push(evidence(`CICD-01.${name}`, e.value, { sha, now: e.at, provenance: 'read', run_id: e.run_id }))
  } catch (e) {
    for (const name of ['detector', 'events', 'trial']) out.push(evidence(`CICD-01.${name}`, { why: String(e.message ?? e).slice(0, 200) }, { sha, now, status: 'error' }))
  }

  // SEC-01: CodeQL の開いた critical・high（全件と、その SHA の解析で新しく出たもの）。有効でない・権限が無いときは error
  // SEC-02: 同じ alert のうち medium 以下の件数
  const CS = { open: 'SEC-01.open', diff: 'SEC-01.diff', rest: 'SEC-02.weekly' }
  collected.push(...Object.values(CS))
  try {
    const c = codeScanningEvidence({ repo, sha, api })
    for (const [name, e] of Object.entries(c)) out.push(evidence(CS[name], e.value, { sha, now, provenance: 'read' }))
  } catch (e) {
    for (const part of Object.values(CS)) out.push(evidence(part, { why: String(e.message ?? e).slice(0, 200) }, { sha, now, status: 'error' }))
  }

  // その SHA の関門（develop-preview）の run
  let gateRun
  const runFor = () => (gateRun ??= (api(`repos/${repo}/actions/workflows/${gate}/runs?head_sha=${sha}&event=push&per_page=10`).workflow_runs ?? [])
    .sort((a, b) => b.run_attempt - a.run_attempt || Date.parse(b.created_at) - Date.parse(a.created_at))[0] ?? null)

  // QA-01（参考）: 関門の最新の結果
  add('QA-01.merge', () => {
    const r = runFor()
    if (!r) return null
    return { run_id: r.id, value: { status: r.status, conclusion: r.conclusion, attempt: r.run_attempt } }
  })

  // DATA-07・PERF-04: 関門の E2E の job の記録で、その spec が緑か（job が終わっていなければ証拠なし）
  let e2eLog
  const e2e = () => {
    if (e2eLog !== undefined) return e2eLog
    const r = runFor()
    const job = r && (api(`repos/${repo}/actions/runs/${r.id}/jobs?per_page=50`).jobs ?? []).find((j) => /^E2E gate/.test(j.name))
    if (!job || job.status !== 'completed') return (e2eLog = null)
    return (e2eLog = { run_id: r.id, conclusion: job.conclusion, log: api(`repos/${repo}/actions/jobs/${job.id}/logs`, { raw: true }) })
  }
  for (const [part, spec] of [['DATA-07.push', 'export.spec.js'], ['PERF-04.push', 'capacity.spec.js']]) {
    add(part, () => {
      const j = e2e()
      if (!j) return null
      const g = specGreen(j.log, spec)
      return { provenance: 'run', run_id: j.run_id, value: { ...g, pass: g.pass && j.conclusion === 'success', job: j.conclusion } }
    })
  }

  // DATA-08・DATA-09: 同期の台帳（quality/sync-cases.json）のケースを、関門の E2E の記録で名前ごとに読む
  for (const part of ['DATA-08.push', 'DATA-09.push']) {
    add(part, () => {
      const L = readLedger(root, SYNC_LEDGER)
      if (!L) return { status: 'error', value: { why: `${SYNC_LEDGER} が無い` } }
      const j = e2e()
      if (!j) return null
      return { provenance: 'run', run_id: j.run_id, value: syncParts(L, e2eCaseResults(L, j.log))[part] }
    })
  }

  // CICD-11（参考）: 直近30日の develop への push の関門の、初回の attempt の失敗率
  add('CICD-11.weekly', () => {
    const since = new Date(Date.parse(now) - 30 * DAY).toISOString().slice(0, 10)
    const runs = []
    for (let page = 1; page <= 5; page++) {
      const got = api(`repos/${repo}/actions/workflows/${gate}/runs?branch=develop&event=push&status=completed&created=>=${since}&per_page=100&page=${page}`).workflow_runs ?? []
      runs.push(...got)
      if (got.length < 100) break
    }
    const first = runs.map((r) => (r.run_attempt > 1 ? api(`repos/${repo}/actions/runs/${r.id}/attempts/1`).conclusion : r.conclusion))
    const failed = first.filter((c) => c === 'failure' || c === 'timed_out').length
    const cancelled = first.filter((c) => c === 'cancelled').length
    const judged = first.length - cancelled
    return { value: { rate: judged ? Math.round((1000 * failed) / judged) / 10 : null, failed, cancelled, total: first.length, since } }
  })

  add('OBS-01.daily', () => {
    const r = uptimeEvidence({ repo, now, api })
    return r.value.v == null ? { status: 'error', value: { why: '直近30日に終わった死活の確認が無い', ...r.value } } : r
  })

  // CICD-08: 本番の画面（関門の最後の成功の commit）が呼ぶ経路が、本番 Worker（Production Backend の最後の apply の commit）に全部あるか
  add('CICD-08.daily', () => liveContractEvidence({ repo, api, gate, contract }))
  // KM-06: Docs to Obsidian が最後の docs の変更まで届け、バケットの STATUS.md がその commit（obsidian.mjs）
  add('KM-06.daily', () => obsidianEvidence({ repo, api, root, now }))

  // OBS-02: 重大な本番エラー（prodErrors.mjs）。要約は鍵のある前の step が file に書く。収集が古い・読めなければ unknown
  add('OBS-02.daily', () => prodErrorsEvidence({ repo, api, now }))

  // SEC-09.alerts: GitHub secret scanning の開いた alert（secretAlerts.mjs）。鍵のある前の step が件数・番号・種類だけを file に書く。読めなければ unknown
  add('SEC-09.alerts', () => secretAlertsEvidence())

  // OBS-04（通知）: 運用の報告の「新しいエラー」に反応が無い日数
  add('OBS-04.weekly', () => ({ value: opsBacklog({ repo, api, now }) }))

  // QA-02・DX-04・CICD-02〜05: 関門の実行の記録と git の履歴（delivery.mjs）
  const DELIVERY = ['QA-02.weekly', 'DX-04.weekly', 'CICD-02.weekly', 'CICD-03.weekly', 'CICD-04.weekly', 'CICD-05.weekly']
  collected.push(...DELIVERY)
  try {
    const d = deliveryEvidence({ repo, api, git: gitRunner(root ?? process.cwd()), now, gate })
    for (const part of DELIVERY) out.push(evidence(part, d[part], { sha, now, provenance: 'read' }))
  } catch (e) {
    for (const part of DELIVERY) out.push(evidence(part, { why: String(e.message ?? e).slice(0, 200) }, { sha, now, status: 'error' }))
  }

  // UX-01・UX-06・PERF-02・PERF-03・QA-03: 週1の測定の結果
  collected.push(...WEEKLY_PARTS)
  try {
    out.push(...weeklyEvidence({ repo, api, download }))
  } catch (e) {
    for (const part of WEEKLY_PARTS) out.push(evidence(part, { why: String(e.message ?? e).slice(0, 200) }, { sha, now, status: 'error' }))
  }

  return { evidence: out, collected, assumptions: assumption }
}
