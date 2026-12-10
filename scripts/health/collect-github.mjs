// 品質の測定: GitHub の API で読む証拠（HEALTH-001 Phase 1）。gh CLI を使う（Actions では GH_TOKEN）。読むだけ。
import { run, evidence } from './collect-repo.mjs'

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

export function collectGithub({ repo, sha, now, gate = 'develop-preview.yml', api = gh }) {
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

  return { evidence: out, collected, assumptions: assumption }
}
