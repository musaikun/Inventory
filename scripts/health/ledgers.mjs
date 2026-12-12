// 品質の測定: 必須ケースの台帳（HEALTH-001 Phase 4 C）。
// 照合先（要るケースの一覧）はここに持ち、台帳（quality/*-cases.json）は「どのテストがそのケースを確かめるか」だけを持つ。
// 台帳からケースを消しても、照合先に残るので score.mjs が fail（absent_cases）にする。
// テストは台帳に書いたファイルだけ vitest で走らせ、名前で結果を引く（1ケース = 書いたテストが全部 pass）。
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { tmpdir } from 'node:os'

export const DATA_LEDGER = 'quality/data-cases.json'
export const EXPECTED = {
  [DATA_LEDGER]: {
    tamper: ['valid', 'modify', 'delete', 'reorder'],
    deletion: ['d1', 'do', 'r2', 'retry'],
    finalize: ['same_resend', 'different_resend', 'race', 'audit_no_double'],
  },
}
// 削除を確かめる保存先（DATA-03 の分母）。retry は保存先ではないので関門だけで見る
const STORES = ['d1', 'do', 'r2']

export function readLedger(root, path) {
  const p = join(root, path)
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null
}

/** score.mjs に渡す形: { [path]: { expected, cases: { 区分: [ID] } } }。台帳が無いものは入れない（unknown になる） */
export function ledgerInputs(root) {
  const out = {}
  for (const [path, expected] of Object.entries(EXPECTED)) {
    const L = readLedger(root, path)
    if (!L) continue
    out[path] = { expected, cases: Object.fromEntries(Object.entries(L.sections ?? {}).map(([s, cs]) => [s, cs.map((c) => c.id)])) }
  }
  return out
}

/** vitest の JSON（testResults）と台帳から、ケースごとの pass/fail。書いたテストが見つからないケースは fail（台帳が古い） */
export function caseResults(ledger, testResults, root) {
  const status = new Map()
  for (const f of testResults) {
    const file = relative(root, f.name).split(sep).join('/')
    for (const a of f.assertionResults ?? []) status.set(`${file}\u0000${a.title}`, a.status)
  }
  const cases = {}
  const missing = []
  for (const cs of Object.values(ledger.sections ?? {})) {
    for (const c of cs) {
      const got = (c.tests ?? []).map((t) => status.get(`${t.file}\u0000${t.title}`))
      got.forEach((s, i) => { if (s === undefined) missing.push(`${c.id}: ${c.tests[i].title}`) })
      cases[c.id] = got.length && got.every((s) => s === 'passed') ? 'pass' : 'fail'
    }
  }
  return { cases, missing }
}

/** 台帳に書いたテストを package ごとに走らせる。exec は collect-repo の run（cmd, args, cwd） */
export function runLedgerTests(root, ledger, exec) {
  const byPkg = {}
  for (const cs of Object.values(ledger.sections ?? {})) {
    for (const c of cs) for (const t of c.tests ?? []) {
      const [pkg, ...rest] = t.file.split('/')
      ;(byPkg[pkg] ??= new Set()).add(rest.join('/'))
    }
  }
  const dir = mkdtempSync(join(tmpdir(), 'ledger-'))
  const results = []
  try {
    for (const [pkg, files] of Object.entries(byPkg)) {
      const out = join(dir, `${pkg}.json`)
      const r = exec('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${out}`, ...files], join(root, pkg))
      if (!existsSync(out)) return { error: `${pkg} の vitest が結果を書かなかった（code ${r.code}）` }
      results.push(...JSON.parse(readFileSync(out, 'utf8')).testResults)
    }
  } finally { rmSync(dir, { recursive: true, force: true }) }
  return caseResults(ledger, results, root)
}

const pick = (cases, ids) => Object.fromEntries(ids.filter((id) => id in cases).map((id) => [id, cases[id]]))

/** G-DATA-2 の3つの証拠の値（DATA-02.run・DATA-03.run・DATA-10.run） */
export function dataParts(ledger, { cases, missing }) {
  const sec = (s) => (ledger.sections?.[s] ?? []).map((c) => c.id)
  const exp = EXPECTED[DATA_LEDGER]
  const all = (s) => exp[s].every((id) => cases[id] === 'pass')
  const miss = (s) => missing.filter((m) => sec(s).includes(m.split(':')[0]))
  return {
    'DATA-02.run': { pass: all('tamper'), cases: pick(cases, sec('tamper')), missing_tests: miss('tamper') },
    'DATA-03.run': { num: STORES.filter((id) => cases[id] === 'pass').length, den: STORES.length, cases: pick(cases, sec('deletion')), missing_tests: miss('deletion') },
    'DATA-10.run': { pass: all('finalize'), cases: pick(cases, sec('finalize')), missing_tests: miss('finalize') },
  }
}
