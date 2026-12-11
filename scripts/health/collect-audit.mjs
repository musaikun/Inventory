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

export function collectAudit({ root, sha, now, rubric, acceptedRisks }) {
  const out = []
  for (const a of rubric.artifacts) {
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
      out.push(evidence('SUPP-01.audit', { findings, mitigation, scope: 'npm-audit-omit-dev' }, { sha, now, provenance: 'run', artifact: a.id }))
    } catch (e) {
      out.push(evidence('SUPP-01.audit', { why: String(e.message ?? e).slice(0, 200) }, { sha, now, status: 'error', artifact: a.id }))
    }
  }
  return { evidence: out, collected: ['SUPP-01.audit'] }
}
