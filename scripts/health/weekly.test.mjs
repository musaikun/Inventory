// 週1の測定の組み立て（weekly.mjs）・その artifact の読み取り（collect-github.mjs）・PERF-01 の入口のたどり方（bundle.mjs）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assemble, WEEKLY_PARTS, coverageInclude } from './weekly.mjs'
import { weeklyEvidence } from './collect-github.mjs'
import { initialChunks, externalHosts, cspHosts, egressFindings } from './bundle.mjs'

const now = '2026-12-11T00:00:00Z'
const inputs = {
  'UX-01.weekly': { screens: [
    { screen: 'a', violations: [{ id: 'color-contrast', impact: 'serious', nodes: 3 }, { id: 'region', impact: 'moderate', nodes: 1 }] },
    { screen: 'b', violations: [{ id: 'color-contrast', impact: 'serious', nodes: 1 }, { id: 'nested-interactive', impact: 'critical', nodes: 1 }] },
  ] },
  'UX-06.weekly': { stats: { expected: 4, unexpected: 0, flaky: 0, skipped: 0 } },
  'PERF-02.weekly': { form: 'mobile', runs: [{ score: 81 }, { score: 82 }, { score: 83 }], median: { score: 82, lcp_ms: 3400 } },
  'PERF-03.weekly': { p50: 4, p95: 26, n: 30, condition: 'x' },
  'QA-03.weekly': { core: ['shared/a.js', 'worker/src/b.js'], summary: {
    total: { branches: { covered: 0, total: 0 } },
    '/r/shared/a.js': { branches: { covered: 3, total: 4 } },
    '/r/worker/src/b.js': { branches: { covered: 5, total: 6 } },
  } },
}

test('週1: 規則×画面で数え（moderate は数えない）・各部分を採点の形にする', () => {
  const ev = Object.fromEntries(assemble({ inputs, sha: 's', now }).map((e) => [e.part, e]))
  assert.deepEqual(Object.keys(ev), WEEKLY_PARTS)
  assert.equal(ev['UX-01.weekly'].value.n, 3)
  assert.equal(ev['UX-06.weekly'].value.pass, true)
  assert.equal(ev['PERF-02.weekly'].value.v, 82)
  assert.equal(ev['PERF-03.weekly'].value.v, 26)
  assert.equal(ev['QA-03.weekly'].value.v, 80)
  assert.ok(Object.values(ev).every((e) => e.status === 'ok' && e.provenance === 'run'))
})

test('週1: 結果が無い・芯のファイルが測れていない・webkit が落ちた → 黙って抜かない', () => {
  const broken = { ...inputs, 'PERF-02.weekly': undefined, 'UX-06.weekly': { stats: { expected: 3, unexpected: 1 } },
    'QA-03.weekly': { core: ['shared/a.js', 'shared/gone.js'], summary: inputs['QA-03.weekly'].summary } }
  const ev = Object.fromEntries(assemble({ inputs: broken, sha: 's', now }).map((e) => [e.part, e]))
  assert.equal(ev['PERF-02.weekly'].status, 'error')
  assert.equal(ev['QA-03.weekly'].status, 'error')
  assert.deepEqual(ev['QA-03.weekly'].value.missing, ['shared/gone.js'])
  assert.equal(ev['UX-06.weekly'].value.pass, false)
})

test('週1の artifact: 最後の成功の run を読み、週1の部分だけ受け取る', () => {
  const api = (p) => { assert.match(p, /quality-weekly\.yml\/runs\?status=success&branch=develop/); return { workflow_runs: [{ id: 7 }] } }
  const download = (_repo, id) => ({ evidence: [{ part: 'UX-01.weekly', value: { n: 0 }, id }, { part: 'SEC-01.open', value: { pass: true } }] })
  const got = weeklyEvidence({ repo: 'o/r', api, download })
  assert.deepEqual(got.map((e) => [e.part, e.run_id]), [['UX-01.weekly', 7]])
  assert.throws(() => weeklyEvidence({ repo: 'o/r', api: () => ({ workflow_runs: [] }), download }), /run が無い/)
})

test('PERF-01: 入口から静的 import だけをたどる（動的 import・CSS は数えない）', () => {
  const manifest = {
    'index.html': { file: 'assets/index.js', isEntry: true, imports: ['_vendor.js'], dynamicImports: ['src/pdf.js'], css: ['assets/i.css'] },
    '_vendor.js': { file: 'assets/vendor.js', imports: ['index.html'] },
    'src/pdf.js': { file: 'assets/pdf.js', isDynamicEntry: true },
  }
  assert.deepEqual(initialChunks(manifest), ['assets/index.js', 'assets/vendor.js'])
})

test('SEC-13: build の外部の宛先は一覧の中だけ。CSP の通信先は connect の中だけ。http は見ない', () => {
  const hosts = externalHosts(['fetch(`https://api.test/x`);a="wss://api.test";b="http://www.w3.org/x";c="https://new.example.com/"'])
  assert.deepEqual(hosts, ['api.test', 'new.example.com'])
  const csp = cspHosts("/*\n  Content-Security-Policy: default-src 'self'; connect-src 'self' https://api.test wss://api.test https://cdn.test; img-src data: https://img.test\n")
  assert.deepEqual(csp, ['api.test', 'cdn.test', 'img.test'])
  const allow = { connect: { 'api.test': '', 'img.test': '' }, not_contacted: { 'cdn.test': '' } }
  assert.deepEqual(egressFindings({ hosts, csp, allow }), { pass: false, unknown: ['new.example.com'], csp_outside: ['cdn.test'], hosts: 2 })
  assert.equal(egressFindings({ hosts: ['api.test'], csp: ['api.test'], allow }).pass, true)
})

test('芯のカバレッジの範囲: worker のファイルは vitest の root（worker/）からの形にする（vitest 5・DEP-002）', () => {
  assert.deepEqual(coverageInclude(['worker/src/RoomDO.ts', 'shared/itemId.ts']),
    ['--coverage.include=**/src/RoomDO.ts', '--coverage.include=**/shared/itemId.ts'])
})
