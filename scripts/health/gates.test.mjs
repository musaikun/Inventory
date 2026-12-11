// 本番 Worker の反映前の関門のテスト（G-SEC-2・G-DATA-1。HEALTH-001 Phase 2）。
// 固定の migration と偽の audit で、止めるべきときに止め、欠測を合格と読まないか。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { checkMigrations, migrationFiles, baselineHash, riskyKinds } from './migrations.mjs'
import { preflight } from './preflight.mjs'
import { evidence } from './collect-repo.mjs'

const rubric = JSON.parse(readFileSync(new URL('../../quality/rubric.json', import.meta.url), 'utf8'))
const now = '2026-12-11T00:00:00Z'
const SHA = 'a'.repeat(40)
const write = (root, p, t) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), t) }

// 基準値2本＋後から足す migration の固定データ
function repo(extra = {}, entries = {}) {
  const root = mkdtempSync(join(tmpdir(), 'mig-'))
  write(root, 'worker/migrations/0001_init.sql', 'CREATE TABLE a (id INTEGER);\n')
  write(root, 'worker/migrations/0002_drop.sql', 'DROP TABLE old;\n')
  const base = migrationFiles(root)
  for (const [p, t] of Object.entries(extra)) write(root, p, t)
  const ledger = (e) => write(root, 'quality/migration-ledger.json', JSON.stringify({ baseline: { count: 2, sha256: baselineHash(base) }, entries: e }))
  ledger(typeof entries === 'function' ? entries(root) : entries)
  return root
}
const shaOf = (root, name) => migrationFiles(root).find((f) => f.name === name).sha256

test('riskyKinds: データを失う書き方を種類で見分け、コメントの中は数えない', () => {
  assert.deepEqual(riskyKinds('ALTER TABLE t DROP COLUMN x; DELETE FROM y;'), ['drop_column', 'delete'])
  assert.deepEqual(riskyKinds('ALTER TABLE t RENAME COLUMN a TO b;'), ['rename'])
  assert.deepEqual(riskyKinds('-- DROP TABLE x\n/* DELETE FROM y */\nCREATE INDEX i ON t(a);'), [])
})

test('migration: 基準値の DROP は数えず、後から足した DROP は台帳が要る', () => {
  assert.equal(checkMigrations(repo()).pass, true)
  const r = checkMigrations(repo({ 'worker/migrations/0003_x.sql': 'DROP TABLE t;' }))
  assert.equal(r.pass, false)
  assert.deepEqual(r.missing, ['0003_x.sql'])
  // データを失わない migration は台帳が要らない
  assert.equal(checkMigrations(repo({ 'worker/migrations/0003_x.sql': 'CREATE TABLE b (id INTEGER);' })).pass, true)
})

test('migration: 台帳の hash が合わない・意図や種類が足りない・テストが無い・テストが赤 → 不合格', () => {
  const sql = { 'worker/migrations/0003_x.sql': 'DROP TABLE t;', 'worker/test/x.sqlite.test.js': '' }
  const full = (root) => ({ '0003_x.sql': { sha256: shaOf(root, '0003_x.sql'), kinds: ['drop_table'], intent: 'i', assumption: 'a', decision: 'D-1', tests: ['worker/test/x.sqlite.test.js'] } })
  assert.equal(checkMigrations(repo(sql, full)).pass, true)
  assert.deepEqual(checkMigrations(repo(sql, (r) => ({ '0003_x.sql': { ...full(r)['0003_x.sql'], sha256: 'b'.repeat(64) } }))).mismatch, ['0003_x.sql'])
  assert.deepEqual(checkMigrations(repo(sql, (r) => ({ '0003_x.sql': { ...full(r)['0003_x.sql'], kinds: ['delete'] } }))).incomplete, ['0003_x.sql'])
  assert.deepEqual(checkMigrations(repo(sql, (r) => ({ '0003_x.sql': { ...full(r)['0003_x.sql'], decision: ' ' } }))).incomplete, ['0003_x.sql'])
  assert.deepEqual(checkMigrations(repo(sql, (r) => ({ '0003_x.sql': { ...full(r)['0003_x.sql'], tests: ['worker/test/none.test.js'] } }))).no_test, ['0003_x.sql'])
  assert.deepEqual(checkMigrations(repo(sql, (r) => ({ '0003_x.sql': { ...full(r)['0003_x.sql'], tests: ['e2e/x.spec.js'] } }))).no_test, ['0003_x.sql'])
  assert.deepEqual(checkMigrations(repo(sql, full), { runTest: () => false }).red, ['0003_x.sql'])
})

test('migration: 本番に当てた基準値の migration を書き換えたら不合格', () => {
  const root = repo()
  write(root, 'worker/migrations/0001_init.sql', 'CREATE TABLE a (id INTEGER, b TEXT);\n')
  assert.equal(checkMigrations(root).baseline, 'changed')
  assert.equal(checkMigrations(root).pass, false)
})

// preflight: 集める部分を偽にして、採点（score.mjs の release）の結果を見る
const fake = ({ findings = [], ledger = { pass: true, checked: 0, flagged: [] }, auditError, ledgerError }) => ({
  audit: ({ sha, now: t, env }) => ({ collected: ['SUPP-01.candidate'], evidence: [auditError
    ? evidence('SUPP-01.candidate', { why: 'x' }, { sha, now: t, status: 'error', artifact: 'worker', env })
    : evidence('SUPP-01.candidate', { findings, mitigation: {} }, { sha, now: t, provenance: 'run', artifact: 'worker', env })] }),
  repo: ({ sha, now: t }) => ({ evidence: [ledgerError ? evidence('DATA-01.ledger', { why: 'x' }, { sha, now: t, status: 'error' }) : evidence('DATA-01.ledger', ledger, { sha, now: t })] }),
})
const pf = (o) => preflight({ root: '.', sha: SHA, now, env: 'production', rubric, acceptedRisks: { risks: [] }, collect: fake(o) })
const state = (r, id) => r.gates.find((g) => g.id === id).state

test('preflight: 依存も migration も合格なら通す（app-pages の欠測は本番 Worker の判定に入れない）', () => {
  const r = pf({})
  assert.equal(r.ok, true)
  assert.equal(state(r, 'G-SEC-2'), 'pass')
  assert.equal(state(r, 'G-DATA-1'), 'pass')
})

test('preflight: Worker の依存に high があれば止める（受容が無い）', () => {
  const r = pf({ findings: [{ advisory: 'GHSA-x', package: 'p', version: '1.0.0', severity: 'high' }] })
  assert.equal(r.ok, false)
  assert.equal(state(r, 'G-SEC-2'), 'fail')
})

test('preflight: migration の台帳が不合格・測れない → 止める（欠測を合格と読まない）', () => {
  assert.equal(state(pf({ ledger: { pass: false, checked: 1, flagged: ['0054.sql'] } }), 'G-DATA-1'), 'fail')
  const r = pf({ ledgerError: true })
  assert.equal(r.ok, false)
  assert.equal(state(r, 'G-DATA-1'), 'unknown')
  assert.equal(pf({ auditError: true }).ok, false)
})
