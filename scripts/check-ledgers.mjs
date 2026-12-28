#!/usr/bin/env node
// 関門: 認可とデータの台帳（quality/authz-cases.json・data-cases.json）を、Worker のテストの結果と照らす（HEALTH-001）。
// 経路を足して台帳だけ書き、テストを書き忘れると、日次の測定（G-SEC-4）まで気づけなかった（2026-12-28）。
// 使い方: cd worker && npx vitest run --reporter=default --reporter=json --outputFile.json=<file>
//         node scripts/check-ledgers.mjs <file>
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ledgerGate } from './health/ledgers.mjs'

const file = process.argv[2]
if (!file || !existsSync(file)) { console.error(`check-ledgers: Worker のテストの結果（JSON）が無い: ${file ?? '(指定なし)'}`); process.exit(1) }
const root = join(import.meta.dirname, '..')
const problems = ledgerGate(root, JSON.parse(readFileSync(file, 'utf8')).testResults ?? [])
if (problems.length) {
  for (const p of problems) console.error(`::error::${p}`)
  console.error(`check-ledgers: ${problems.length} 件。経路を足したら、台帳に書いた名前のテストも書く（docs/health-assessment.md）`)
  process.exit(1)
}
console.log('check-ledgers: 認可・データの台帳のテストは全部あって通る')
