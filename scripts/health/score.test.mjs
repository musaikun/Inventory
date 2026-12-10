// 採点の固定データのテスト（HEALTH-001 Phase 1 の完了の条件）。node --test scripts/health/*.test.mjs
// 同じ入力で同じ点・欠測が合格にならない・既知の違反／欠測／有効な受容がゲートに正しく出る
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { score, typeScore, selectEvidence } from './score.mjs'
import { checkRubric } from './check-rubric.mjs'

const rubric = JSON.parse(readFileSync(new URL('../../quality/rubric.json', import.meta.url), 'utf8'))
const accepted = JSON.parse(readFileSync(new URL('../../quality/accepted-risks.json', import.meta.url), 'utf8'))
const SHA = 'a'.repeat(40)
const AS_OF = '2026-12-11T00:00:00Z'
const T0 = '2026-12-10T23:00:00Z'
const ev = (part, value, o = {}) => ({ part, sha: SHA, collected_at: T0, provenance: 'run', status: 'ok', value, ...o })
const run = (evidence, o = {}) => score({ rubric, context: 'daily', as_of: AS_OF, target: { sha: SHA }, evidence, collected: evidence.map((e) => e.part), acceptedRisks: accepted, ...o })
const item = (r, id) => r.items.find((i) => i.id === id)
const gate = (r, id) => r.gates.find((g) => g.id === id)
const PDF = { advisory: 'GHSA-hq66-cqwq-w95j', package: 'pdfjs-dist', version: '5.6.205', severity: 'high' }
const MIT = { 'app:src/utils/pdfjsOptions.test.js': true }

test('基準そのものの検査が通る', () => {
  assert.deepEqual(checkRubric(rubric, { acceptedRisks: accepted }).errors, [])
})

test('同じ入力なら同じ結果（証拠の並び順によらない）', () => {
  const list = [ev('SDD-01.push', { pass: true }), ev('UX-02.push', { pass: false }), ev('CODE-01.push', { pass: true })]
  const a = run(list), b = run([...list].reverse())
  assert.deepEqual(a, b)
  assert.equal(a.fingerprint, b.fingerprint)
  // 時刻だけ同じで来歴の違う候補が2つあっても、選ぶ1つは決まる
  const twins = [ev('SDD-01.push', { pass: true }, { run_id: 1 }), ev('SDD-01.push', { pass: true }, { run_id: 2 })]
  assert.deepEqual(run(twins), run([...twins].reverse()))
})

test('欠測は合格にならない（unknown・0点・分母に残る）', () => {
  const r = run([])
  assert.equal(item(r, 'SDD-01').status, 'unknown')
  assert.equal(item(r, 'SDD-01').reason, 'not_implemented')
  assert.equal(r.overall.confirmed, 0)
  assert.equal(r.overall.upper, 100)
  assert.equal(r.overall.coverage, 0)
  assert.equal(r.overall.confidence, null) // 確かめた項目が0なら算出不可
  // 集めようとして無い → not_run
  const r2 = score({ rubric, context: 'daily', as_of: AS_OF, target: { sha: SHA }, evidence: [], collected: ['SDD-01.push'] })
  assert.equal(item(r2, 'SDD-01').reason, 'not_run')
})

test('per_sha は別の SHA の証拠を使わない・periodic は期限を見る・as_of より後は使わない', () => {
  assert.equal(item(run([ev('SDD-01.push', { pass: true }, { sha: 'b'.repeat(40) })]), 'SDD-01').reason, 'stale')
  const old = ev('SUPP-04.weekly', { num: 44, den: 44 }, { collected_at: '2026-12-01T00:00:00Z' }) // 10日前 > 8日
  assert.equal(item(run([old]), 'SUPP-04').reason, 'stale')
  const future = ev('SUPP-04.weekly', { num: 44, den: 44 }, { collected_at: '2026-12-12T00:00:00Z' })
  assert.equal(item(run([future]), 'SUPP-04').status, 'unknown')
  const part = rubric.items.find((i) => i.id === 'SUPP-04').evidence_parts[0]
  const a = ev(part.id, { num: 1, den: 2 }, { collected_at: '2026-12-10T01:00:00Z' }), b = ev(part.id, { num: 2, den: 2 }, { collected_at: '2026-12-10T02:00:00Z' })
  assert.equal(selectEvidence(part, [a, b], { context: 'daily', as_of: AS_OF, target: { sha: SHA }, maxAgeDays: 8 })[0], b) // 新しい方
})

test('検査が落ちた証拠は unknown（error）で、点を付けない', () => {
  assert.equal(item(run([ev('SDD-01.push', { pass: true }, { status: 'error' })]), 'SDD-01').reason, 'error')
})

test('採点の種類の式（境界を含む）', () => {
  const T = { scoring: { type: 'T', better: 'higher', full: 80, half: 60 } }
  assert.equal(typeScore(T, { v: 80 }), 1)
  assert.equal(typeScore(T, { v: 79.9 }), 0.5)
  assert.equal(typeScore(T, { v: 60 }), 0.5)
  assert.equal(typeScore(T, { v: 59 }), 0)
  const L = { scoring: { type: 'T', better: 'lower', full: 400, half: 500 } }
  assert.equal(typeScore(L, { v: 400 }), 1)
  assert.equal(typeScore(L, { v: 401 }), 0.5)
  const R = { scoring: { type: 'R', floor: 0.5, full_at: 1, on_empty: 'n_a' } }
  assert.equal(typeScore(R, { num: 3, den: 4 }), 0.5)
  assert.equal(typeScore(R, { num: 1, den: 4 }), 0)
  assert.equal(typeScore(R, { num: 0, den: 0 }), 'n_a')
  assert.equal(typeScore({ scoring: { type: 'C', step: 0.25 } }, { n: 2 }), 0.5)
  assert.equal(typeScore({ scoring: { type: 'C', step: 0.25 } }, { n: 9 }), 0)
})

test('参考（info・provisional）は点にも分母にも入らない', () => {
  const r = run([ev('CICD-11.weekly', { v: 22 }), ev('QA-02.weekly', { v: 3 })])
  assert.equal(item(r, 'CICD-11').status, 'info')
  assert.equal(item(r, 'QA-02').status, 'info') // provisional
  assert.deepEqual(r.overall, run([]).overall)
})

test('合格と不合格で点が動き、確認率が上がる', () => {
  const r = run([ev('SDD-01.push', { pass: true }), ev('UX-02.push', { pass: false })])
  assert.equal(item(r, 'SDD-01').status, 'pass')
  assert.equal(item(r, 'UX-02').status, 'fail')
  assert.ok(r.overall.confirmed > 0 && r.overall.confirmed < r.overall.upper)
  assert.ok(r.overall.coverage > 0)
  assert.equal(r.overall.upper < 100, true) // 確かめた不合格は上限からも引く
})

test('G-SEC-2: 受容の外の違反は fail・受容だけなら accepted_exception・成果物が欠ければ unknown', () => {
  const app = (findings, mitigation = MIT) => ev('SUPP-01.audit', { findings, mitigation }, { artifact: 'app-pages' })
  const worker = ev('SUPP-01.audit', { findings: [] }, { artifact: 'worker' })
  assert.equal(gate(run([app([PDF]), worker]), 'G-SEC-2').state, 'accepted_exception')
  assert.equal(gate(run([app([PDF, { advisory: 'GHSA-x', package: 'dompurify', version: '3.4.16', severity: 'high' }]), worker]), 'G-SEC-2').state, 'fail')
  assert.equal(gate(run([app([PDF])]), 'G-SEC-2').state, 'unknown') // Worker が欠測
  assert.equal(gate(run([app([PDF], {}), worker]), 'G-SEC-2').state, 'fail') // 緩和のテストが緑でない → 受容は効かない
  const expired = score({ rubric, context: 'daily', as_of: '2027-03-11T00:00:00Z', target: { sha: SHA }, evidence: [{ ...app([PDF]), collected_at: '2027-03-10T23:00:00Z' }, { ...worker, collected_at: '2027-03-10T23:00:00Z' }], acceptedRisks: accepted })
  assert.equal(gate(expired, 'G-SEC-2').state, 'fail') // 期限切れ
  // 項目 SUPP-01 は受容を除いて合格
  assert.equal(item(run([app([PDF]), worker]), 'SUPP-01').status, 'pass')
})

test('受容を許さないゲートでは、確かめた違反は fail・欠測は unknown', () => {
  const r = run([ev('CICD-01.ruleset', { pass: false })])
  assert.equal(gate(r, 'G-CHG-1').state, 'fail') // 他の部分が欠けても、確かめた違反が先
  assert.equal(gate(run([ev('CICD-01.ruleset', { pass: true })]), 'G-CHG-1').state, 'unknown')
  assert.equal(gate(run([]), 'G-SEC-4').state, 'unknown') // 台帳が無い
  assert.equal(item(r, 'CICD-01').status, 'unknown') // T は部分がそろうまで点を付けない
  assert.equal(r.readiness.state, '公開保留')
})

test('G-SEC-1 の push protection は設定の欄で見る・欄が無ければ unknown', () => {
  const base = [ev('SEC-09.diff', { pass: true }), ev('SEC-09.history', { pass: true }), ev('SEC-09.alerts', { pass: true })]
  assert.equal(gate(run([...base, ev('SEC-10.settings', { push_protection: true })]), 'G-SEC-1').state, 'pass')
  assert.equal(gate(run([...base, ev('SEC-10.settings', { push_protection: false })]), 'G-SEC-1').state, 'fail')
  assert.equal(gate(run([...base, ev('SEC-10.settings', { codeql: true })]), 'G-SEC-1').state, 'unknown')
})

test('公開時はゲートだけ（項目は判定しない）・日次は公開時だけのゲートを判定しない', () => {
  const rel = score({ rubric, context: 'release', as_of: AS_OF, target: { sha: SHA, env: 'production' }, evidence: [], acceptedRisks: accepted })
  assert.equal(rel.overall, null)
  assert.ok(rel.items.every((i) => i.status === 'not_judged'))
  assert.equal(gate(rel, 'G-DATA-3').state, 'unknown')
  assert.equal(gate(run([]), 'G-DATA-3').state, 'not_judged')
})

test('全項目が対象外の領域は外し、重みを残りに配る', () => {
  const mini = { ...rubric, domains: [{ id: 'X', name: 'x', weight: 0.5 }, { id: 'Y', name: 'y', weight: 0.5 }],
    items: [{ id: 'SDD-01', domain: 'X', name: 'a', points: 6, severity: 'high', kind: ['machine'], scoring: { type: 'B', pass_when: 'x' }, evidence_parts: [{ id: 'SDD-01.push', frequency: 'push', freshness: 'per_sha', subject: 'sha', contexts: ['daily', 'release'] }] }],
    views: [], gates: [] }
  const r = score({ rubric: mini, context: 'daily', as_of: AS_OF, target: { sha: SHA }, evidence: [ev('SDD-01.push', { pass: true })] })
  assert.equal(r.domains.find((d) => d.id === 'Y').na, true)
  assert.equal(r.overall.confirmed, 100)
})
