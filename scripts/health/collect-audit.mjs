// 品質の測定: 配る依存の脆弱性（SUPP-01.audit・G-SEC-2。HEALTH-001 Phase 1）。
// 成果物ごとに `npm audit --omit=dev` を読み、受容の緩和のテストをその SHA で走らせる。
// 注: 基準の deps_scope（build の出力に実際に入った module）の近似。Phase 2 で build の manifest と照らす（docs/health-assessment.md）
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { run, evidence } from './collect-repo.mjs'

// npm audit の出力を確かめる。起動できない・空・形が違う → 例外（「0件」と読まない）
export function parseAudit(r) {
  if (r.code === null || !r.stdout.trim()) throw new Error(`npm audit が動かない（${String(r.out).trim().split('\n').pop()?.slice(0, 120) ?? ''}）`)
  const json = JSON.parse(r.stdout)
  if (json.error) throw new Error(json.error.summary ?? 'npm audit が失敗')
  if (!(json.auditReportVersion >= 2) || typeof json.vulnerabilities !== 'object' || typeof json.metadata?.vulnerabilities !== 'object') throw new Error('npm audit の出力の形が違う')
  return json
}

// npm audit --json（v7 以降）→ 1件 = { advisory, package, version, severity }
export function auditFindings(json, lock) {
  const out = []
  for (const [name, v] of Object.entries(json.vulnerabilities ?? {})) {
    const version = lock.packages?.[`node_modules/${name}`]?.version ?? null
    for (const via of v.via ?? []) {
      if (typeof via !== 'object') continue
      const advisory = String(via.url ?? '').match(/GHSA-[\w-]+/)?.[0] ?? (via.source != null ? `npm-${via.source}` : null)
      out.push({ advisory, package: name, version, severity: via.severity })
    }
  }
  const key = (f) => `${f.advisory}|${f.package}|${f.version}`
  return [...new Map(out.map((f) => [key(f), f])).values()].sort((a, b) => (key(a) < key(b) ? -1 : 1))
}

// part・env・artifacts を渡すと、本番の反映前（preflight）の候補の audit（SUPP-01.candidate）として出す
export function collectAudit({ root, sha, now, rubric, acceptedRisks, part = 'SUPP-01.audit', env, artifacts }) {
  const out = []
  for (const a of rubric.artifacts.filter((x) => !artifacts || artifacts.includes(x.id))) {
    try {
      const json = parseAudit(run('npm', ['audit', '--omit=dev', '--json'], join(root, a.dir)))
      const lock = JSON.parse(readFileSync(join(root, a.lockfile), 'utf8'))
      const findings = auditFindings(json, lock)
      // 受容の緩和のテスト（この成果物の受容に書いたもの）をこの SHA で走らせる
      const mitigation = {}
      for (const risk of (acceptedRisks?.risks ?? []).filter((x) => x.match.artifact === a.id)) {
        for (const t of risk.mitigation.tests) {
          if (t.id in mitigation) continue
          const file = t.id.split(':')[1]
          mitigation[t.id] = t.runner === 'vitest' && run('npx', ['vitest', 'run', file], join(root, t.package)).code === 0
        }
      }
      out.push(evidence(part, { findings, mitigation, scope: 'npm-audit-omit-dev' }, { sha, now, provenance: 'run', artifact: a.id, env }))
    } catch (e) {
      out.push(evidence(part, { why: String(e.message ?? e).slice(0, 200) }, { sha, now, status: 'error', artifact: a.id, env }))
    }
  }
  return { evidence: out, collected: [part] }
}

// SUPP-02: 開発の依存も含めた critical の数（package-lock を持つフォルダごと。lockfile だけで読める）
export const DEV_AUDIT_DIRS = ['app', 'worker', 'e2e']
export function collectDevAudit({ root, sha, now, exec = run }) {
  const part = 'SUPP-02.weekly'
  try {
    const by = {}
    for (const d of DEV_AUDIT_DIRS) by[d] = parseAudit(exec('npm', ['audit', '--json'], join(root, d))).metadata.vulnerabilities.critical ?? 0
    const n = Object.values(by).reduce((a, b) => a + b, 0)
    return { evidence: [evidence(part, { pass: n === 0, n, by }, { sha, now, provenance: 'run' })], collected: [part] }
  } catch (e) {
    return { evidence: [evidence(part, { why: String(e.message ?? e).slice(0, 200) }, { sha, now, status: 'error' })], collected: [part] }
  }
}
