// 品質の測定: データを失う migration の台帳（DATA-01・G-DATA-1。HEALTH-001 Phase 2）。
// worker/migrations/ の基準値（既存の本数）より後で、DROP TABLE・DROP COLUMN・DELETE FROM・RENAME を含むものは、
// quality/migration-ledger.json に「その migration の sha256・種類・意図・前提・判断 ID・検証テスト」が要る。
// 基準値の migration は中身ごと固定する（本番に当てた後の書き換えを見つける）。
// 検証テストは worker/test/ に置く（d1Harness で旧スキーマまで当てて代表データを入れられる）。
// runTest を渡すと実際に走らせる（測定）。CLI はテストの実在だけを見る（preflight では直前の worker の npm test が全部を回す）。
//   node scripts/health/migrations.mjs            … 検査（不合格なら exit 1）
//   node scripts/health/migrations.mjs --baseline … 基準値の sha256 を表示（台帳を作るときだけ）
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { canonical, sha256 } from './score.mjs'

export const LEDGER = 'quality/migration-ledger.json'
const DIR = 'worker/migrations'
const TEST_DIR = 'worker/test/'

// コメントを除いた SQL から、データを失う書き方の種類を返す
export function riskyKinds(sql) {
  const s = sql.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ')
  const kinds = []
  if (/\bdrop\s+table\b/i.test(s)) kinds.push('drop_table')
  if (/\bdrop\s+column\b/i.test(s)) kinds.push('drop_column')
  if (/\bdelete\s+from\b/i.test(s)) kinds.push('delete')
  if (/\brename\s+(to|column)\b/i.test(s)) kinds.push('rename')
  return kinds
}

export function migrationFiles(root) {
  return readdirSync(join(root, DIR)).filter((n) => n.endsWith('.sql')).sort()
    .map((name) => ({ name, sha256: sha256(readFileSync(join(root, DIR, name), 'utf8').replace(/\r\n/g, '\n')) }))
}

export const baselineHash = (files) => sha256(canonical(files.map((f) => [f.name, f.sha256])))

// → { pass, checked, flagged, missing, mismatch, incomplete, no_test, red, baseline }
// runTest(path) → true（緑）| false（赤）。渡さなければテストの実在だけを見る
export function checkMigrations(root, { runTest } = {}) {
  const ledger = JSON.parse(readFileSync(join(root, LEDGER), 'utf8'))
  const files = migrationFiles(root)
  const base = files.slice(0, ledger.baseline.count)
  const out = { checked: files.length - base.length, flagged: [], missing: [], mismatch: [], incomplete: [], no_test: [], red: [] }
  out.baseline = base.length === ledger.baseline.count && baselineHash(base) === ledger.baseline.sha256 ? 'ok' : 'changed'
  for (const f of files.slice(ledger.baseline.count)) {
    const kinds = riskyKinds(readFileSync(join(root, DIR, f.name), 'utf8'))
    if (!kinds.length) continue
    out.flagged.push(f.name)
    const e = ledger.entries?.[f.name]
    if (!e) { out.missing.push(f.name); continue }
    if (e.sha256 !== f.sha256) out.mismatch.push(f.name)
    if (!['intent', 'assumption', 'decision'].every((k) => String(e[k] ?? '').trim()) || !kinds.every((k) => e.kinds?.includes(k))) out.incomplete.push(f.name)
    const tests = e.tests ?? []
    if (!tests.length || !tests.every((t) => t.startsWith(TEST_DIR) && existsSync(join(root, t)))) out.no_test.push(f.name)
    else if (runTest && !tests.every((t) => runTest(t))) out.red.push(f.name)
  }
  out.pass = out.baseline === 'ok' && ['missing', 'mismatch', 'incomplete', 'no_test', 'red'].every((k) => !out[k].length)
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../..', import.meta.url))
  if (process.argv.includes('--baseline')) {
    const files = migrationFiles(root)
    console.log(JSON.stringify({ count: files.length, last: files.at(-1).name, sha256: baselineHash(files) }))
  } else {
    const r = checkMigrations(root)
    const bad = ['missing', 'mismatch', 'incomplete', 'no_test'].filter((k) => r[k].length)
    if (r.baseline !== 'ok') console.error('基準値の migration（本番に当てた分）が書き換わっています。元に戻すか、新しい migration で直してください')
    for (const k of bad) console.error(`${{ missing: '台帳に無い', mismatch: '台帳の sha256 と合わない', incomplete: '意図・前提・判断 ID・種類が足りない', no_test: '検証テストが無い（worker/test/ に置く）' }[k]}: ${r[k].join(', ')}`)
    console.log(`migration の台帳 ${r.pass ? 'OK' : 'NG'}（基準値より後 ${r.checked}本・データを失うもの ${r.flagged.length}本）`)
    process.exit(r.pass ? 0 : 1)
  }
}
