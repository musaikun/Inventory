// 週1の測定（quality-weekly.yml）の結果を、日次の測定が読む証拠にまとめる。HEALTH-001 Phase 3
//   node scripts/health/weekly.mjs coverage            … worker の test を芯（quality/core-files.json）の分岐カバレッジつきで回す
//   node scripts/health/weekly.mjs assemble <出力.json> … e2e の結果（axe・webkit・Lighthouse・同期）とカバレッジを証拠の形にする
// 証拠には件数・点・ID だけを入れる（公開の artifact → D-057）。読めなかった部分は error の証拠にする（黙って抜かない）
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import { evidence, run } from './collect-repo.mjs'

export const WEEKLY_PARTS = ['UX-01.weekly', 'UX-06.weekly', 'PERF-02.weekly', 'PERF-03.weekly', 'QA-03.weekly']
export const COVERAGE_DIR = '.weekly/coverage'   // worker/ の下
const SEVERE = ['critical', 'serious']

// 各部分の値（入力はファイルの中身。無ければ undefined）
export const readers = {
  'UX-01.weekly': (axe) => {
    const hits = axe.screens.flatMap((s) => s.violations.filter((v) => SEVERE.includes(v.impact)).map((v) => `${s.screen}:${v.id}`))
    // どの画面のどの要素か（CSS の selector だけ。文言は残さない）。CI でだけ出る違反を手元で追えるように
    const where = axe.screens.flatMap((s) => s.violations.filter((v) => SEVERE.includes(v.impact)).map((v) => ({ screen: s.screen, rule: v.id, targets: (v.targets ?? []).slice(0, 4) })))
    return { n: hits.length, screens: axe.screens.length, rules: [...new Set(hits.map((h) => h.split(':')[1]))].sort(), where }
  },
  'UX-06.weekly': (pw) => {
    const s = pw.stats ?? {}
    return { pass: s.expected > 0 && s.unexpected === 0, expected: s.expected, unexpected: s.unexpected, flaky: s.flaky, skipped: s.skipped }
  },
  'PERF-02.weekly': (lh) => ({ v: lh.median.score, runs: lh.runs.map((r) => r.score), lcp_ms: lh.median.lcp_ms, form: lh.form }),
  'PERF-03.weekly': (sy) => ({ v: sy.p95, p50: sy.p50, n: sy.n, condition: sy.condition }),
  'QA-03.weekly': ({ summary, core }) => {
    const rows = core.map((f) => [f, Object.entries(summary).find(([k]) => k.replaceAll('\\', '/').endsWith('/' + f))?.[1]])
    const missing = rows.filter(([, r]) => !r).map(([f]) => f)
    const covered = rows.reduce((a, [, r]) => a + (r?.branches.covered ?? 0), 0)
    const total = rows.reduce((a, [, r]) => a + (r?.branches.total ?? 0), 0)
    // 芯のファイルが測れていなければ値を出さない（分母を黙って小さくしない）
    if (missing.length) return { why: `測れていない芯のファイル ${missing.length}件`, missing }
    return { v: total ? Math.round((1000 * covered) / total) / 10 : 100, covered, total, files: core.length }
  },
}

export function assemble({ inputs, sha, now, run_id }) {
  return WEEKLY_PARTS.map((part) => {
    const input = inputs[part]
    if (input === undefined) return evidence(part, { why: '結果のファイルが無い（その測定が落ちた）' }, { sha, now, status: 'error', run_id })
    try {
      const value = readers[part](input)
      return evidence(part, value, { sha, now, provenance: 'run', status: value.why ? 'error' : 'ok', run_id })
    } catch (e) {
      return evidence(part, { why: String(e.message ?? e).slice(0, 200) }, { sha, now, status: 'error', run_id })
    }
  })
}

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const core = () => JSON.parse(readFileSync(join(root, 'quality/core-files.json'), 'utf8')).files
// vitest の coverage.include は worker/（vitest の root）からの相対パスで照らす。vitest 5 から `**/worker/src/…` は worker の中のファイルに当たらない
// （DEP-002 で 29 件中 6 件しか測れなかった）。worker/ を外して `**/` を付ける（shared は ../shared/… なので `**/shared/…` で当たる）
export const coverageInclude = (files) => files.map((f) => `--coverage.include=**/${f.replace(/^worker\//, '')}`)

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, outFile] = process.argv.slice(2)
  if (cmd === 'coverage') {
    const dir = join(root, 'worker', COVERAGE_DIR)
    rmSync(dir, { recursive: true, force: true })
    const args = ['vitest', 'run', '--coverage.enabled', '--coverage.provider=v8', '--coverage.allowExternal',
      '--coverage.reporter=json-summary', `--coverage.reportsDirectory=${COVERAGE_DIR}`, ...coverageInclude(core())]
    const r = run('npx', args, join(root, 'worker'))
    console.log(r.out.trim().split('\n').slice(-6).join('\n'))
    process.exit(r.code ?? 1)
  } else if (cmd === 'assemble' && outFile) {
    const read = (p) => (existsSync(join(root, p)) ? JSON.parse(readFileSync(join(root, p), 'utf8')) : undefined)
    const summary = read(`worker/${COVERAGE_DIR}/coverage-summary.json`)
    const inputs = {
      'UX-01.weekly': read('e2e/.shots/axe.json'),
      'UX-06.weekly': read('e2e/.weekly/webkit.json'),
      'PERF-02.weekly': read('e2e/.weekly/lighthouse.json'),
      'PERF-03.weekly': read('e2e/.weekly/sync.json'),
      'QA-03.weekly': summary && { summary, core: core() },
    }
    const sha = execSync('git rev-parse HEAD', { cwd: root }).toString().trim()
    const ev = assemble({ inputs, sha, now: new Date().toISOString(), run_id: process.env.GITHUB_RUN_ID ? Number(process.env.GITHUB_RUN_ID) : undefined })
    writeFileSync(outFile, JSON.stringify({ evidence: ev }, null, 2) + '\n')
    for (const e of ev) console.log(`${e.part}: ${e.status} ${JSON.stringify(e.value).slice(0, 160)}`)
  } else {
    console.error('使い方: weekly.mjs coverage | weekly.mjs assemble <出力.json>')
    process.exit(2)
  }
}
