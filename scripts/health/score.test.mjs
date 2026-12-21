// 採点の固定データのテスト（HEALTH-001 Phase 1 の完了の条件）。node --test scripts/health/*.test.mjs
// 同じ入力で同じ点・欠測が合格にならない・既知の違反／欠測／有効な受容がゲートに正しく出る
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { score, typeScore, selectEvidence } from './score.mjs'
import { checkRubric } from './check-rubric.mjs'

const rubric = JSON.parse(readFileSync(new URL('../../quality/rubric.json', import.meta.url), 'utf8'))
const realAccepted = JSON.parse(readFileSync(new URL('../../quality/accepted-risks.json', import.meta.url), 'utf8'))
// 受容の見本。2026-12-10〜12-21 に実際に受容していた pdfjs-dist 5.6.205 の1件（6.5.438 へ上げて外した）を、採点の試験のために残す
const accepted = {
  "risks": [
    {
      "type": "dependency",
      "gate": "G-SEC-2",
      "item": "SUPP-01",
      "match": {
        "advisory": "GHSA-hq66-cqwq-w95j",
        "artifact": "app-pages",
        "package": "pdfjs-dist",
        "versions": [
          "5.6.205"
        ]
      },
      "fixed_in": "6.2.108",
      "reason": "前提（PDF 内のスクリプトを有効にした注釈レイヤーと、スクリプトを許す CSP）に App は当たらない。6 系は対応ブラウザが狭まるため、上げる時期は User 判断",
      "mitigation": {
        "tests": [
          {
            "id": "app:src/utils/pdfjsOptions.test.js",
            "runner": "vitest",
            "package": "app"
          }
        ],
        "must_pass_on": "candidate_sha"
      },
      "ref": "docs/security-review.md（P2 の行）",
      "approved_by": "User",
      "decision": "D-072",
      "accepted_utc": "2026-12-10T00:00:00Z",
      "expires_utc": "2027-03-10T00:00:00Z"
    }
  ]
}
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
  assert.deepEqual(checkRubric(rubric, { acceptedRisks: realAccepted }).errors, [])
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

// ---- Codex の依頼（2026-12-10）: 証拠が混ざるときの採点と、台帳の欠けを固定する ----
const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])))
const domain = (r, id) => r.domains.find((d) => d.id === id)

test('複数の部分の B: 既知の違反＋欠測は fail（確認済み・上限も下がる）、合格＋欠測は unknown（欠けた部分を残す）', () => {
  const failPlusMissing = [ev('SEC-09.diff', { pass: false }), ev('SEC-09.history', { pass: true })]
  const r = run(failPlusMissing)
  assert.equal(item(r, 'SEC-09').status, 'fail')
  assert.equal(item(r, 'SEC-09').s, 0)
  const d = domain(r, 'D08'), none = domain(run([]), 'D08')
  assert.ok(d.coverage > none.coverage) // fail は確かめた側に数える
  assert.ok(d.upper < none.upper) // 上限から外れる
  assert.equal(d.confirmed, 0)

  const passPlusMissing = run([ev('SEC-09.diff', { pass: true }), ev('SEC-09.history', { pass: true })])
  const u = item(passPlusMissing, 'SEC-09')
  assert.equal(u.status, 'unknown')
  assert.equal(u.s, 0)
  assert.deepEqual(u.missing, [{ part: 'SEC-09.alerts', reason: 'not_implemented' }])
  assert.equal(domain(passPlusMissing, 'D08').upper, 100) // 合格の見込みは残る
  assert.equal(domain(passPlusMissing, 'D08').coverage, 0)

  // 並び順を全部変えても同じ（3つの部分 × 違反・合格・欠測の組）
  const set = [ev('SEC-09.diff', { pass: false }), ev('SEC-09.history', { pass: true }), ev('SDD-01.push', { pass: true })]
  const first = run(set)
  for (const p of perms(set)) assert.deepEqual(run(p), first)
})

test('T の CICD-01: ①の違反＋②の欠測は unknown（点はゲート G-CHG-1 の fail で見せる）', () => {
  const r = run([ev('CICD-01.ruleset', { pass: false })])
  assert.equal(item(r, 'CICD-01').status, 'unknown')
  assert.deepEqual(item(r, 'CICD-01').missing.map((m) => m.part), ['CICD-01.detector', 'CICD-01.events', 'CICD-01.trial'])
  assert.equal(gate(r, 'G-CHG-1').state, 'fail')
})

// 仮の台帳（Phase 1 の固定データ）。expected = 台帳の外から数えたあるべきケース、cases = 台帳に載ったケース
const AUTHZ = 'quality/authz-cases.json', DATA = 'quality/data-cases.json'
const fullLedgers = () => ({
  [AUTHZ]: {
    expected: { read: ['r1', 'r2'], write: ['w1'], websocket: ['ws1'], store_boundary: ['b1'], revocation: ['v1'] },
    cases: { read: ['r2', 'r1'], write: ['w1'], websocket: ['ws1'], store_boundary: ['b1'], revocation: ['v1'] },
  },
  [DATA]: { expected: { tamper: ['t1'], deletion: ['d1'], finalize: ['f1'] }, cases: { tamper: ['t1'], deletion: ['d1'], finalize: ['f1'] } },
})
const green = (ids) => ({ cases: Object.fromEntries(ids.map((i) => [i, 'pass'])) })
const authzRuns = () => [ev('SEC-04.run', green(['r1', 'r2', 'w1', 'ws1'])), ev('SEC-16.run', green(['b1', 'v1'])), ev('SEC-04.ledger', { pass: true })]
const dataRuns = () => [ev('DATA-02.run', green(['t1'])), ev('DATA-03.run', green(['d1'])), ev('DATA-10.run', green(['f1']))]
const res = (r, g, id) => gate(r, g).results.find((x) => x.id === id)

test('台帳: 無い → unknown・ケースの欠けが確かめられた → fail・台帳は完全で実行の証拠が無い → unknown', () => {
  // 1. 台帳がまだ無い（テストが全部緑でも合格にしない）
  const noLedger = run([...authzRuns(), ...dataRuns()])
  assert.equal(gate(noLedger, 'G-SEC-4').state, 'unknown')
  assert.equal(res(noLedger, 'G-SEC-4', 'G-SEC-4.R1').missing, 'ledger')
  assert.equal(gate(noLedger, 'G-DATA-2').state, 'unknown')

  // 2. 台帳から必須ケースが抜けた → 残りが全部緑でも fail。実行の証拠が無くても fail が先
  const holed = fullLedgers()
  holed[AUTHZ].cases.read = ['r1']
  holed[DATA].cases.deletion = []
  const a = run([...authzRuns(), ...dataRuns()], { ledgers: holed })
  assert.equal(gate(a, 'G-SEC-4').state, 'fail')
  assert.deepEqual(res(a, 'G-SEC-4', 'G-SEC-4.R1').absent_cases, ['r2'])
  assert.equal(gate(a, 'G-DATA-2').state, 'fail')
  assert.deepEqual(res(a, 'G-DATA-2', 'G-DATA-2.R2').absent_cases, ['d1'])
  assert.equal(gate(run([], { ledgers: holed }), 'G-SEC-4').state, 'fail')

  // 3. 台帳は完全だが、実行の証拠が無い・ケースの結果が欠ける → unknown
  const noRun = run([ev('SEC-04.ledger', { pass: true })], { ledgers: fullLedgers() })
  assert.equal(gate(noRun, 'G-SEC-4').state, 'unknown')
  assert.equal(res(noRun, 'G-SEC-4', 'G-SEC-4.R1').missing, 'run')
  const partial = run([ev('SEC-04.run', green(['r1', 'w1', 'ws1'])), ev('SEC-16.run', green(['b1', 'v1'])), ev('SEC-04.ledger', { pass: true })], { ledgers: fullLedgers() })
  assert.equal(gate(partial, 'G-SEC-4').state, 'unknown')
  assert.deepEqual(res(partial, 'G-SEC-4', 'G-SEC-4.R1').not_run_cases, ['r2'])

  // 台帳が完全で全ケースが緑 → pass。1件 fail → fail
  const ok = run([...authzRuns(), ...dataRuns()], { ledgers: fullLedgers() })
  assert.equal(gate(ok, 'G-SEC-4').state, 'pass')
  assert.equal(gate(ok, 'G-DATA-2').state, 'pass')
  const broken = run([...authzRuns().slice(1), ev('SEC-04.run', { cases: { ...green(['r1', 'r2', 'ws1']).cases, w1: 'fail' } }), ...dataRuns()], { ledgers: fullLedgers() })
  assert.deepEqual(res(broken, 'G-SEC-4', 'G-SEC-4.R1'), { id: 'G-SEC-4.R1', state: 'fail', failed_cases: ['w1'] })

  // 台帳は指紋に入り、証拠の並び順では変わらない
  assert.notEqual(ok.fingerprint, run([...authzRuns(), ...dataRuns()], { ledgers: holed }).fingerprint)
  const list = [...authzRuns(), ...dataRuns()]
  for (const p of perms(list.slice(0, 4))) assert.deepEqual(run([...p, ...list.slice(4)], { ledgers: fullLedgers() }), ok)
})

test('SEC-04 は run の経路の数で採点し、台帳の部分が欠ければ採点しない', () => {
  const r = (ledger) => item(run([ev('SEC-04.run', { num: 60, den: 65, cases: {} }), ...(ledger ? [ev('SEC-04.ledger', ledger)] : [])]), 'SEC-04')
  const full = r({ pass: true, absent: [] })
  assert.equal(full.status, 'partial')
  assert.ok(Math.abs(full.s - (60 / 65 - 0.8) / 0.2) < 1e-9)
  assert.equal(item(run([ev('SEC-04.run', { num: 65, den: 65 }), ev('SEC-04.ledger', { pass: false, absent: ['x'] })]), 'SEC-04').status, 'partial', '台帳から抜けた経路は通ったと数えない')
  assert.equal(r(null).status, 'unknown')
})

test('測定の成否は点と別に出す（取れた・検査の失敗・証拠なし）', () => {
  const r = score({ rubric, context: 'daily', as_of: AS_OF, target: { sha: SHA }, acceptedRisks: accepted,
    evidence: [ev('SDD-01.push', { pass: true }), ev('UX-02.push', { why: 'x' }, { status: 'error' })],
    collected: ['SDD-01.push', 'UX-02.push', 'DATA-07.push'] })
  assert.deepEqual(r.collection, { attempted: 3, ok: 1, error: ['UX-02.push'], none: ['DATA-07.push'] })
  assert.equal(item(r, 'UX-02').reason, 'error')
  assert.equal(item(r, 'DATA-07').reason, 'not_run')
})

// ---- Codex の依頼（2026-12-11）: 正式公開の誤合格と、指紋の取りこぼし ----
test('正式公開: 8ゲートが通っても、復旧訓練・バックアップ（release_requires）の証拠が無ければ公開保留', () => {
  // 公開時の全ゲートを通す固定データ
  const L = fullLedgers()
  const cand = (artifact) => ev('SUPP-01.candidate', { findings: [], mitigation: {} }, { artifact, env: 'prod' })
  const gatesOk = [
    ev('CICD-01.ruleset', { pass: true }), ev('CICD-01.detector', { pass: true }), ev('CICD-01.events', { pass: true }), ev('CICD-01.trial', { pass: true }),
    ...rubric.gates.flatMap((g) => g.required.filter((q) => q.contexts.includes('release') && !q.ledger && !q.per_artifact).map((q) => ev(q.part, q.field ? { [q.field]: true } : { pass: true }, { env: 'prod' }))),
    cand('app-pages'), cand('worker'), ...authzRuns(), ...dataRuns(),
  ]
  const rel = (evidence) => score({ rubric, context: 'release', as_of: AS_OF, target: { sha: SHA, env: 'prod' }, evidence, collected: evidence.map((e) => e.part), acceptedRisks: accepted, ledgers: L })
  const r = rel(gatesOk)
  assert.ok(r.gates.filter((g) => g.state !== 'not_judged').every((g) => g.state === 'pass'), JSON.stringify(r.gates.map((g) => [g.id, g.state])))
  assert.equal(r.readiness.state, '公開保留')
  assert.deepEqual(r.readiness.requires.map((x) => [x.id, x.state]), [['SRE-03', 'unknown'], ['SRE-06', 'unknown']])
  // 復旧訓練とバックアップの証拠がそろえば準備済み。片方が不合格なら公開保留
  const sre = [ev('SRE-03.half-yearly', { pass: true }), ev('SRE-06.backup', { pass: true }), ev('SRE-06.restore', { pass: true })]
  assert.equal(rel([...gatesOk, ...sre]).readiness.state, '準備済み')
  assert.equal(rel([...gatesOk, ...sre.slice(0, 2), ev('SRE-06.restore', { pass: false })]).readiness.state, '公開保留')
  // 日次は今までどおりゲートだけ（requires は出さない）
  assert.equal(run([]).readiness.requires, undefined)
})

test('指紋は「集めようとした部分」も含む（欠測の理由と測定の成否が変わるので）', () => {
  const evs = [ev('SDD-01.push', { pass: true })]
  const a = score({ rubric, context: 'daily', as_of: AS_OF, target: { sha: SHA }, evidence: evs, collected: ['SDD-01.push'], acceptedRisks: accepted })
  const b = score({ rubric, context: 'daily', as_of: AS_OF, target: { sha: SHA }, evidence: evs, collected: ['SDD-01.push', 'UX-02.push'], acceptedRisks: accepted })
  assert.equal(item(a, 'UX-02').reason, 'not_implemented')
  assert.equal(item(b, 'UX-02').reason, 'not_run')
  assert.notEqual(a.fingerprint, b.fingerprint)
})
