// 証拠の集め方のテスト（HEALTH-001 Phase 1）。固定のファイルと偽の API で、見つけるべきものを見つけるか。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { collectRepo, topBlock } from './collect-repo.mjs'
import { findCycles } from './cycles.mjs'
import { collectGithub, specGreen, gateWatchEvidence, liveContractEvidence } from './collect-github.mjs'
import { isGateFile } from './gate-files.mjs'
import { auditFindings, parseAudit, collectDevAudit } from './collect-audit.mjs'

const now = '2026-12-10T00:00:00Z'
const fixture = (files) => {
  const root = mkdtempSync(join(tmpdir(), 'health-'))
  for (const [p, t] of Object.entries(files)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), t) }
  return root
}
const value = (r, part) => r.evidence.find((e) => e.part === part).value

test('QA-09: 許可の外の skip・only・fixme を見つけ、期限内の許可は除く', () => {
  const root = fixture({
    'quality/test-skips.json': JSON.stringify({ skips: [
      { file: 'app/src/a.test.js', what: 'it.skip', reason: 'x', expires_utc: '2027-01-01T00:00:00Z' },
      { file: 'worker/test/b.test.js', what: 'test.only', reason: 'x', expires_utc: '2026-12-01T00:00:00Z' },
    ] }),
    'app/src/a.test.js': "it.skip('a', () => {})\n",
    'worker/test/b.test.js': "test.only('b', () => {})\n",
    'e2e/tests/core/c.spec.js': "test.fixme('c', async () => {})\nxit('d')\n",
    'e2e/tests/other/d.spec.js': "test.skip('not a gate')\n",
  })
  const v = value(collectRepo({ root, sha: 's', now, only: ['QA-09.push'] }), 'QA-09.push')
  assert.equal(v.pass, false)
  assert.equal(v.found, 4)
  assert.deepEqual(v.outside.map((x) => x.what).sort(), ['test.fixme', 'test.only', 'xit('])
})

test('QA-08: 本番の [vars] と E2E の --var の差のうち、許したものだけ通す', () => {
  const files = {
    'worker/wrangler.toml': '[vars]\nA = "1"\nB = "dual"\n[env.x.vars]\nB = "on"\n',
    'e2e/scripts/start-worker.sh': 'exec npx wrangler dev --var A:0 --var B:"${E2E_B:-on}"\n',
    'quality/e2e-config-allow.json': JSON.stringify({ allow: [{ var: 'A', e2e: '0', reason: 'x' }] }),
  }
  const v = value(collectRepo({ root: fixture(files), sha: 's', now, only: ['QA-08.push'] }), 'QA-08.push')
  assert.equal(v.pass, false)
  assert.deepEqual(v.outside, [{ var: 'B', prod: 'dual', e2e: 'on' }])
  files['e2e/scripts/start-worker.sh'] = 'exec npx wrangler dev --var A:0 --var B:"${E2E_B:-dual}"\n'
  assert.equal(value(collectRepo({ root: fixture(files), sha: 's', now, only: ['QA-08.push'] }), 'QA-08.push').pass, true)
})

test('CICD-07・SUPP-04・SUPP-05・DX-02: workflow を読む', () => {
  const wf = (perm, uses, extra = '') => `name: x\non:\n  push:\n${perm}jobs:\n  a:\n    steps:\n      - uses: ${uses}\n        with:\n          node-version: 24\n${extra}`
  const root = fixture({
    '.github/workflows/a.yml': wf('permissions:\n  contents: read\n', 'actions/checkout@v6'),
    '.github/workflows/b.yml': wf('permissions:\n  issues: write\n', 'actions/checkout@' + 'a'.repeat(40)),
    '.github/workflows/c.yml': wf('', './local', '      - run: npm install\n'),
    'app/package.json': '{"engines":{"node":">=24"}}', 'app/package-lock.json': '{}',
    'worker/package.json': '{}', 'e2e/package.json': '{}', 'e2e/package-lock.json': '{}',
  })
  const r = collectRepo({ root, sha: 's', now, only: ['CICD-07.push', 'SUPP-04.weekly', 'SUPP-05.push', 'DX-02.push'] })
  assert.deepEqual(value(r, 'CICD-07.push').bad.map((b) => b.workflow), ['b.yml', 'c.yml'])
  assert.deepEqual(value(r, 'SUPP-04.weekly'), { num: 1, den: 2 })
  const s5 = value(r, 'SUPP-05.push')
  assert.equal(s5.pass, false)
  assert.deepEqual(s5.noLock, ['worker'])
  assert.deepEqual(s5.installs, ['c.yml: npm install'])
  assert.equal(value(r, 'DX-02.push').pass, true)
  assert.equal(topBlock('on:\n  workflow_dispatch:\npermissions: read-all\n', 'permissions').inline, 'read-all')
})

test('検査そのものが動かなければ error（合格にしない）', () => {
  const r = collectRepo({ root: fixture({}), sha: 's', now, only: ['UX-02.push', 'KM-03.push'] })
  assert.deepEqual(r.evidence.map((e) => e.status), ['error', 'error'])
})

test('E2E の記録: spec の ✓ があり ✘ が無いときだけ緑', () => {
  const log = 'x ✓  1 tests/core/export.spec.js:5:5 › a\nx ✘  2 tests/core/capacity.spec.js:8:5 › b\nx ✓  3 tests/core/capacity.spec.js:9:5 › c\n'
  assert.equal(specGreen(log, 'export.spec.js').pass, true)
  assert.equal(specGreen(log, 'capacity.spec.js').pass, false)
  assert.equal(specGreen(log, 'missing.spec.js').pass, false)
  // 色の制御文字が入っていても読める
  assert.deepEqual(specGreen('\x1b[32m✓\x1b[39m  1 tests/core/export.spec.js:5:5 › a\n', 'export.spec.js'), { pass: true, ok: 1, bad: 0 })
})

test('GitHub: 偽の API で、ルールセット・E2E・失敗率・前提を読む', () => {
  const runs = [{ id: 7, run_attempt: 1, status: 'completed', conclusion: 'success', created_at: now }]
  const all = [
    { id: 1, run_attempt: 1, conclusion: 'success' }, { id: 2, run_attempt: 1, conclusion: 'failure' },
    { id: 3, run_attempt: 2, conclusion: 'success' }, { id: 4, run_attempt: 1, conclusion: 'cancelled' },
  ]
  const api = (path, o) => {
    if (path === 'repos/o/r') return { private: false }
    if (path.endsWith('/rules/branches/develop')) return [{ type: 'deletion' }]
    if (path.includes('head_sha=S')) return { workflow_runs: runs }
    if (path.includes('runs?branch=develop')) return { workflow_runs: all }
    if (path.endsWith('/attempts/1')) return { conclusion: 'failure' }
    if (path.endsWith('/runs/7/jobs?per_page=50')) return { jobs: [{ id: 9, name: 'E2E gate (core + smoke)', status: 'completed', conclusion: 'success' }] }
    if (path.endsWith('/jobs/9/logs') && o?.raw) return '✓ tests/core/export.spec.js:1 › a\n✓ tests/core/capacity.spec.js:1 › b\n'
    throw new Error('unexpected ' + path)
  }
  const r = collectGithub({ repo: 'o/r', sha: 'S', now, api })
  assert.deepEqual(r.assumptions, { 'A-1': { holds: true } })
  assert.equal(value(r, 'CICD-01.ruleset').pass, false)
  assert.equal(value(r, 'DATA-07.push').pass, true)
  assert.equal(value(r, 'PERF-04.push').pass, true)
  assert.deepEqual(value(r, 'CICD-11.weekly'), { rate: 66.7, failed: 2, cancelled: 1, total: 4, since: '2026-11-10' })
  // その SHA の run が無ければ証拠を作らない（採点で not_run）。API が落ちれば error
  const none = collectGithub({ repo: 'o/r', sha: 'X', now, api: (p, o) => (p.includes('head_sha=X') ? { workflow_runs: [] } : api(p, o)) })
  assert.equal(none.evidence.some((e) => e.part === 'DATA-07.push'), false)
  assert.ok(none.collected.includes('DATA-07.push'))
  const down = collectGithub({ repo: 'o/r', sha: 'S', now, api: () => { throw new Error('503') } })
  assert.ok(down.evidence.every((e) => e.status === 'error'))
  assert.deepEqual(down.assumptions, { 'A-1': { holds: null } })
})

test('npm audit: 助言・package・入った版にまとめる', () => {
  const json = { vulnerabilities: {
    a: { via: [{ url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc', severity: 'high' }, 'b'] },
    b: { via: [{ source: 123, severity: 'moderate' }] },
  } }
  const lock = { packages: { 'node_modules/a': { version: '1.0.0' }, 'node_modules/b': { version: '2.0.0' } } }
  assert.deepEqual(auditFindings(json, lock), [
    { advisory: 'GHSA-aaaa-bbbb-cccc', package: 'a', version: '1.0.0', severity: 'high' },
    { advisory: 'npm-123', package: 'b', version: '2.0.0', severity: 'moderate' },
  ])
})

test('npm audit が動かない・空・形が違う → error（「0件・成功」にしない）', () => {
  const ok = { auditReportVersion: 2, vulnerabilities: {}, metadata: { vulnerabilities: { high: 0 } } }
  assert.deepEqual(parseAudit({ code: 0, stdout: JSON.stringify(ok), out: '' }), ok)
  assert.throws(() => parseAudit({ code: null, stdout: '', out: 'spawnSync npm ENOENT' }), /動かない/) // 起動できない（Windows の npm.cmd など）
  assert.throws(() => parseAudit({ code: 1, stdout: '  ', out: '' }), /動かない/)
  assert.throws(() => parseAudit({ code: 0, stdout: '{}', out: '' }), /形が違う/)
  assert.throws(() => parseAudit({ code: 1, stdout: JSON.stringify({ error: { summary: 'network' } }), out: '' }), /network/)
})

test('関門のファイルの一覧: 検知器・採点・基準・E2E の core・設定・scripts を含み、画面のコードは含まない', () => {
  for (const p of ['.github/workflows/gate-watch.yml', 'scripts/health/gate-watch.mjs', 'scripts/health/score.mjs', 'quality/rubric.json', 'quality/test-skips.json',
    'e2e/tests/core/capacity.spec.js', 'e2e/scripts/start-worker.sh', 'e2e/playwright.config.js', 'app/eslint.config.mjs', 'app/vitest.config.js', '.nvmrc']) assert.ok(isGateFile(p), p)
  for (const p of ['app/src/App.vue', 'worker/src/index.js', 'docs/ci-cd.md', 'e2e/tests/ui/x.spec.js', 'app/package.json']) assert.ok(!isGateFile(p), p)
})

test('CICD-01 ②: 検知器の最後の成功・24時間以内の通知・試しを読む（検知器より前と24時間たたない変更は数えない）', () => {
  const now = '2026-12-20T00:00:00Z'
  const C = (sha, time) => ({ sha: sha.repeat(40).slice(0, 40), time, files: ['quality/rubric.json'] })
  const changes = [
    C('a', '2026-12-19T12:00:00Z'), // 24時間たっていない → 観測中
    C('b', '2026-12-18T00:00:00Z'), // 6時間後に通知 → 間に合った
    C('c', '2026-12-16T00:00:00Z'), // 30時間後に通知 → 遅れ
    C('d', '2026-12-15T00:00:00Z'), // 通知なし
    C('e', '2026-12-01T00:00:00Z'), // 検知器より前 → 数えない
  ]
  const comments = [
    { created_at: '2026-12-18T06:00:00Z', body: `- \`${changes[1].sha}\`` },
    { created_at: '2026-12-17T06:00:00Z', body: `- \`${changes[2].sha}\`` },
    { created_at: '2026-12-12T00:00:00Z', body: '<!-- gate-watch-trial -->\n試し' },
  ]
  const api = (p) => {
    if (p.includes('gate-watch.yml/runs')) return { workflow_runs: [{ id: 5, updated_at: '2026-12-19T23:00:00Z' }] }
    if (p.includes('labels=gate-change')) return [{ number: 3, created_at: '2026-12-10T00:00:00Z' }]
    if (p.includes('/issues/3/comments')) return comments
    throw new Error(p)
  }
  const w = gateWatchEvidence({ repo: 'o/r', now, api, changes })
  assert.equal(w.detector.at, '2026-12-19T23:00:00Z')
  assert.equal(w.detector.value.watches_itself, true)
  assert.equal(w.trial.at, '2026-12-12T00:00:00Z')
  assert.deepEqual(w.events.value, { pass: false, checked: 3, observing: 1, missing: ['dddddddd'], late: ['cccccccc'] })
  // 検知器が一度も成功していない・issue が無い → 証拠を作らない（採点で unknown）
  const none = gateWatchEvidence({ repo: 'o/r', now, api: (p) => (p.includes('runs') ? { workflow_runs: [] } : []), changes })
  assert.deepEqual(none, {})
})

test('CODE-03: 不具合の型の規則を読まない lint の設定があれば不合格（違反0でも規則が外れていれば通さない）', () => {
  const wired = "import { bugPatterns } from '../shared/bugPatterns.mjs'\nexport default [{ rules: bugPatterns }]\n"
  const root = fixture({ 'app/eslint.config.mjs': wired, 'worker/eslint.config.mjs': 'export default []\n', 'shared/eslint.config.mjs': wired })
  assert.deepEqual(value(collectRepo({ root, sha: 'x', now, only: ['CODE-03.push'] }), 'CODE-03.push'), { pass: false, violations: null, unwired: ['worker/eslint.config.mjs'] })
})

test('SUPP-02: 開発の依存も含めた critical を3つのフォルダで足す。1つでも audit が動かなければ error', () => {
  const out = (critical) => ({ code: critical ? 1 : 0, out: '', stdout: JSON.stringify({ auditReportVersion: 2, vulnerabilities: {}, metadata: { vulnerabilities: { critical } } }) })
  const ok = collectDevAudit({ root: '/r', sha: 'x', now: 't', exec: (c, a, cwd) => out(cwd.endsWith('e2e') ? 1 : 0) }).evidence[0]
  assert.deepEqual(ok.value, { pass: false, n: 1, by: { app: 0, worker: 0, e2e: 1 } })
  const bad = collectDevAudit({ root: '/r', sha: 'x', now: 't', exec: (c, a, cwd) => (cwd.endsWith('worker') ? { code: null, out: 'ENOENT', stdout: '' } : out(0)) }).evidence[0]
  assert.equal(bad.status, 'error')
})

test('CICD-08: 画面は関門の最後の成功、Worker は最後の apply（preflight は数えない）。分からなければ error', () => {
  const runs = { 'production-backend.yml': [{ head_sha: 'p'.repeat(40), display_title: 'Production Backend (preflight)' }, { head_sha: 'w'.repeat(40), display_title: 'Production Backend (apply)' }], 'develop-preview.yml': [{ head_sha: 'a'.repeat(40) }] }
  const api = (p) => ({ workflow_runs: runs[p.match(/workflows\/([^/]+)\//)[1]] })
  let got
  const r = liveContractEvidence({ repo: 'o/r', api, contract: (refs) => { got = refs; return { missing: [{ shape: '/x' }] } } })
  assert.deepEqual(got, { appRef: 'a'.repeat(40), workerRef: 'w'.repeat(40) })
  assert.deepEqual(r.value, { pass: false, n: 1, app: 'aaaaaaaa', worker: 'wwwwwwww' })
  runs['production-backend.yml'] = []
  assert.equal(liveContractEvidence({ repo: 'o/r', api, contract: () => ({ missing: [] }) }).status, 'error')
})

test('ARCH-04: 相対の静的 import の環を数える（同じ環は1件・動的 import とテストは数えない）', () => {
  const root = mkdtempSync(join(tmpdir(), 'cyc-'))
  const put = (p, t) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), t) }
  put('worker/src/a.js', "import { b } from './b.js'\nexport const a = 1")
  put('worker/src/b.js', "import { c } from './c'\nexport const b = 1")
  put('worker/src/c.js', "import { a } from './a.js'\nexport const c = 1")
  put('app/src/x.js', "const y = () => import('./y.js')")
  put('app/src/y.js', "import './x.js'")
  put('shared/s.js', "export const s = 1")
  put('worker/src/a.test.js', "import { a } from './a.js'")
  assert.deepEqual(findCycles(root), { n: 1, cycles: [['worker/src/a.js', 'worker/src/b.js', 'worker/src/c.js']] })
})

test('CTX-02: CLAUDE.md が @AGENTS.md を読み、AGENTS.md の行を写していない', () => {
  const root = mkdtempSync(join(tmpdir(), 'ctx-'))
  const rule = '- 実行していない test を成功と報告しない。報告には対象 commit を残す'
  writeFileSync(join(root, 'AGENTS.md'), `# A\n${rule}\n`)
  const check = (claude) => { writeFileSync(join(root, 'CLAUDE.md'), claude); return collectRepo({ root, sha: 'x', now: 't', only: ['CTX-02.push'] }).evidence[0].value }
  assert.equal(check('# C\n@AGENTS.md\n- 固有の差分\n').pass, true)
  assert.deepEqual([check(`# C\n@AGENTS.md\n${rule}\n`).copied, check('# C\n').imports], [1, false])
})
