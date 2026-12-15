// 品質の測定: 安全の検査の証拠（HEALTH-001 Phase 2）。公開リポジトリなので、証拠に残すのは件数・規則の ID・alert の番号だけ（D-057）。
//   SEC-01 … CodeQL（GitHub の code scanning を API で読む。Actions の token に security-events: read が要る）
//   SEC-09 … gitleaks（全履歴を1回だけ走らせ、直近 48時間の commit を差分として分ける。--redact で中身を残さない）
//   CICD-06 … actionlint（shellcheck・pyflakes との連携は切る。入っている環境ごとに結果が変わらないように）
//   人の確認 … quality/attestations.json（API で見えない設定など。SEC-10）
// gitleaks・actionlint は PATH に無ければ error（測れない）にする。Actions では quality-measure.yml が版を固定して入れる
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run, evidence } from './collect-repo.mjs'

const SEVERE = new Set(['critical', 'high'])
const why = (r) => r.out.trim().split('\n').pop()?.slice(0, 160) ?? ''

// CodeQL: その SHA の解析と、開いた critical・high（新しく出たもの・全件）
export function codeScanningEvidence({ repo, sha, api }) {
  const analyses = api(`repos/${repo}/code-scanning/analyses?ref=refs/heads/develop&per_page=100`).filter((a) => a.commit_sha === sha)
  const alerts = []
  for (let page = 1; page <= 5; page++) {
    const got = api(`repos/${repo}/code-scanning/alerts?state=open&ref=refs/heads/develop&per_page=100&page=${page}`)
    alerts.push(...got)
    if (got.length < 100) break
  }
  const severe = alerts.filter((a) => SEVERE.has(a.rule?.security_severity_level)).sort((a, b) => a.number - b.number)
  const rest = alerts.filter((a) => !SEVERE.has(a.rule?.security_severity_level)).sort((a, b) => a.number - b.number)
  // rest = SEC-02（medium 以下と、重大度の無い品質の規則）。alert の番号だけ
  const out = { open: { value: { pass: severe.length === 0, n: severe.length, alerts: severe.map((a) => a.number) } }, rest: { value: { n: rest.length, alerts: rest.map((a) => a.number) } } }
  // その SHA の解析が終わっていなければ差分の証拠は無い（未完了を合格と読まない）
  if (analyses.length) {
    const since = Math.min(...analyses.map((a) => Date.parse(a.created_at))) - 60_000
    const fresh = severe.filter((a) => a.most_recent_instance?.commit_sha === sha && Date.parse(a.created_at) >= since)
    out.diff = { value: { pass: fresh.length === 0, new: fresh.length, alerts: fresh.map((a) => a.number), analyses: analyses.length } }
  }
  return out
}

// gitleaks の結果（JSON の配列）→ 履歴の全件と、直近の commit（差分）に分ける。規則の ID と commit の頭だけを残す
export function splitLeaks(found, { sha, recent }) {
  const brief = (f) => ({ rule: f.RuleID, commit: String(f.Commit).slice(0, 8) })
  const key = (f) => `${f.rule}|${f.commit}`
  const all = [...new Map(found.map(brief).map((f) => [key(f), f])).values()].sort((a, b) => (key(a) < key(b) ? -1 : 1))
  const inDiff = found.filter((f) => recent.has(f.Commit) || f.Commit === sha)
  const diff = [...new Map(inDiff.map(brief).map((f) => [key(f), f])).values()]
  return { history: { pass: all.length === 0, n: all.length, found: all }, diff: { pass: diff.length === 0, n: diff.length, found: diff } }
}

export function gitleaks({ root, sha }) {
  const dir = mkdtempSync(join(tmpdir(), 'gitleaks-'))
  try {
    const report = join(dir, 'r.json')
    const r = run('gitleaks', ['git', '--redact', '--no-banner', '--log-level', 'warn', '--report-format', 'json', '--report-path', report, '--exit-code', '0', '.'], root)
    if (r.code !== 0) throw new Error(`gitleaks が動かない（${why(r)}）`)
    const found = JSON.parse(readFileSync(report, 'utf8'))
    const recent = new Set(run('git', ['log', '--since=48 hours ago', '--format=%H'], root).stdout.split('\n').filter(Boolean))
    return splitLeaks(found, { sha, recent })
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

export function actionlint({ root }) {
  const r = run('actionlint', ['-shellcheck=', '-pyflakes=', '-format', '{{json .}}'], root)
  if (r.code === null || ![0, 1].includes(r.code)) throw new Error(`actionlint が動かない（${why(r)}）`)
  const found = JSON.parse(r.stdout || '[]')
  const n = (k) => found.filter((e) => e.kind === k).length
  return { pass: found.length === 0, n: found.length, kinds: Object.fromEntries([...new Set(found.map((e) => e.kind))].sort().map((k) => [k, n(k)])) }
}

// 人の確認: 1件 = { part, value, by, at, ref }。基準に無い部分・形の違うものは error にする（黙って捨てない）
export function attestationEvidence({ rubric, attestations }) {
  const parts = new Set(rubric.items.flatMap((i) => i.evidence_parts.map((p) => p.id)))
  return (attestations?.attestations ?? []).map((a) => {
    const ok = parts.has(a.part) && a.value && typeof a.value === 'object' && a.by && Number.isFinite(Date.parse(a.at)) && a.ref
    return ok
      ? evidence(a.part, a.value, { sha: null, now: a.at, provenance: 'attest' })
      : evidence(a.part ?? 'unknown', { why: '人の確認の形が違う（part・value・by・at・ref）' }, { sha: null, now: a.at ?? new Date(0).toISOString(), status: 'error' })
  })
}

export function collectSecurity({ root, sha, now, rubric, attestations }) {
  const out = [], collected = []
  const fail = (part, e) => out.push(evidence(part, { why: String(e.message ?? e).slice(0, 200) }, { sha, now, status: 'error' }))
  collected.push('SEC-09.diff', 'SEC-09.history')
  try {
    const g = gitleaks({ root, sha })
    out.push(evidence('SEC-09.diff', g.diff, { sha, now, provenance: 'run' }), evidence('SEC-09.history', g.history, { sha, now, provenance: 'run' }))
  } catch (e) { fail('SEC-09.diff', e); fail('SEC-09.history', e) }
  collected.push('CICD-06.push')
  try { out.push(evidence('CICD-06.push', actionlint({ root }), { sha, now, provenance: 'run' })) } catch (e) { fail('CICD-06.push', e) }
  // 人の確認が要る部分は、記録が無くても「集めようとした」に入れる（欠測の理由を「未実装」にしない）
  const att = attestationEvidence({ rubric, attestations })
  out.push(...att)
  collected.push(...new Set(['SEC-10.settings', ...att.map((e) => e.part)]))
  return { evidence: out, collected }
}
