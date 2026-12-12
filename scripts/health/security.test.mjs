// 安全の検査の証拠のテスト（SEC-01・SEC-09・SEC-10・CICD-06。HEALTH-001 Phase 2）。偽の API と固定の結果で。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { codeScanningEvidence, splitLeaks, attestationEvidence } from './collect-security.mjs'
import { collectGithub } from './collect-github.mjs'

const rubric = JSON.parse(readFileSync(new URL('../../quality/rubric.json', import.meta.url), 'utf8'))
const SHA = 'c'.repeat(40), OLD = 'd'.repeat(40)
const alert = (number, sev, sha, created) => ({ number, rule: { security_severity_level: sev }, most_recent_instance: { commit_sha: sha }, created_at: created })
const api = ({ analyses = [], alerts = [], fail } = {}) => (path) => {
  if (fail && path.includes('code-scanning')) throw new Error(fail)
  if (path.includes('/code-scanning/analyses')) return analyses
  if (path.includes('/code-scanning/alerts')) return path.includes('page=1') ? alerts : []
  throw new Error(`no fake: ${path}`)
}

test('SEC-01: 開いた critical・high を数え、その SHA の解析で新しく出たものを分ける（medium は数えない）', () => {
  const r = codeScanningEvidence({ repo: 'o/r', sha: SHA, api: api({
    analyses: [{ commit_sha: SHA, created_at: '2026-12-11T01:00:00Z' }, { commit_sha: OLD, created_at: '2026-12-10T01:00:00Z' }],
    alerts: [alert(1, 'high', OLD, '2026-12-01T00:00:00Z'), alert(2, 'critical', SHA, '2026-12-11T01:00:30Z'), alert(3, 'medium', SHA, '2026-12-11T01:00:30Z')],
  }) })
  assert.deepEqual(r.open.value, { pass: false, n: 2, alerts: [1, 2] })
  assert.deepEqual(r.diff.value, { pass: false, new: 1, alerts: [2], analyses: 1 })
  assert.deepEqual(r.rest.value, { n: 1, alerts: [3] }, 'SEC-02 は medium 以下')
})

test('SEC-01: その SHA の解析がまだ無ければ差分の証拠は出さない（未完了を合格と読まない）', () => {
  const r = codeScanningEvidence({ repo: 'o/r', sha: SHA, api: api({ analyses: [{ commit_sha: OLD, created_at: '2026-12-10T01:00:00Z' }] }) })
  assert.equal(r.diff, undefined)
  assert.equal(r.open.value.pass, true)
})

test('SEC-01: CodeQL が無い・権限が無い → error の証拠（0件と読まない）', () => {
  const r = collectGithub({ repo: 'o/r', sha: SHA, now: '2026-12-11T02:00:00Z', api: (p) => {
    if (p.includes('code-scanning')) throw new Error('gh api code-scanning: no analysis found (HTTP 404)')
    if (p === 'repos/o/r') return { private: false }
    if (p.includes('/rules/branches/')) return []
    if (p.includes('/issues')) return []
    return { workflow_runs: [], jobs: [] }
  } })
  const sec = r.evidence.filter((e) => e.part.startsWith('SEC-01.'))
  assert.deepEqual(sec.map((e) => [e.part, e.status]).sort(), [['SEC-01.diff', 'error'], ['SEC-01.open', 'error']])
})

test('SEC-09: 履歴の全件と直近の commit（差分）に分け、中身は残さない', () => {
  const found = [
    { RuleID: 'generic-api-key', Commit: OLD, Secret: 'REDACTED', Match: 'x' },
    { RuleID: 'aws-access-token', Commit: SHA, Secret: 'REDACTED', Match: 'y' },
    { RuleID: 'aws-access-token', Commit: SHA, Secret: 'REDACTED', Match: 'z' },
  ]
  const r = splitLeaks(found, { sha: SHA, recent: new Set() })
  assert.deepEqual(r.history, { pass: false, n: 2, found: [{ rule: 'aws-access-token', commit: 'cccccccc' }, { rule: 'generic-api-key', commit: 'dddddddd' }] })
  assert.deepEqual(r.diff, { pass: false, n: 1, found: [{ rule: 'aws-access-token', commit: 'cccccccc' }] })
  assert.equal(JSON.stringify(r).includes('Match'), false)
  assert.deepEqual(splitLeaks([], { sha: SHA, recent: new Set() }).diff, { pass: true, n: 0, found: [] })
})

test('人の確認: 形の合うものだけ証拠にし、基準に無い部分・欠けた記録は error', () => {
  const ev = attestationEvidence({ rubric, attestations: { attestations: [
    { part: 'SEC-10.settings', value: { pass: true, push_protection: true }, by: 'User', at: '2026-12-11T00:00:00Z', ref: 'session' },
    { part: 'SEC-10.settings', value: { pass: true }, at: '2026-12-11T00:00:00Z', ref: 'x' },
    { part: 'NOPE-1.x', value: {}, by: 'User', at: '2026-12-11T00:00:00Z', ref: 'x' },
  ] } })
  assert.deepEqual(ev.map((e) => [e.part, e.status, e.provenance]), [['SEC-10.settings', 'ok', 'attest'], ['SEC-10.settings', 'error', 'read'], ['NOPE-1.x', 'error', 'read']])
})
