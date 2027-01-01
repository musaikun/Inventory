#!/usr/bin/env node
// push の前の検査を、変えた所に合わせて並べて回す（User 2026-12-28「すぐに変更を反映して実機で確認したい」）。
// 全部の検査は CI の関門（develop-preview.yml・ci.yml）が回し、通らなければ画面は出ない。ここは「出す前に手元で落とせる物」だけ。
//
//   node scripts/verify.mjs            変えた所（origin/develop との差・まだ commit していない物・新しいファイル）に合わせる
//   node scripts/verify.mjs --all      全部（app の test:gate・worker の npm test・build・typecheck・check-*）
//   node scripts/verify.mjs --base X   差を X から取る
//
// 出力は検査ごとに1行。落ちた検査だけ、出力の最後を出す。1つでも落ちたら終了コード 1
import { spawn, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const ALL = args.includes('--all')
const baseArg = args.includes('--base') ? args[args.indexOf('--base') + 1] : null

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)

function changedFiles() {
  const base = baseArg || git('merge-base', 'HEAD', 'origin/develop')[0]
  return [...new Set([...git('diff', '--name-only', base), ...git('ls-files', '--others', '--exclude-standard')])]
}

const files = ALL ? [] : changedFiles()
const under = (dir) => files.filter(f => f.startsWith(dir))
const sharedSrc = under('shared/').filter(f => /\.(ts|mjs)$/.test(f))
const appAll = under('app/')
const workerAll = under('worker/')
const touchApp = ALL || appAll.length > 0 || sharedSrc.length > 0
const touchWorker = ALL || workerAll.length > 0 || sharedSrc.length > 0

// vitest related に渡す（各 package の場所から見たパス）。テストのファイルはそのまま、ソースは読んでいるテストを探す
const relatedFor = (pkg, own) => [
  ...own.filter(f => /\.(ts|vue|js|mjs)$/.test(f)).map(f => f.slice(pkg.length + 1)),
  ...sharedSrc.map(f => `../${f}`),
]
const appRelated = relatedFor('app', appAll.filter(f => f.startsWith('app/src/')))
const workerRelated = relatedFor('worker', workerAll.filter(f => /^worker\/(src|test)\//.test(f)))

const checks = []
const add = (name, cwd, cmd) => checks.push({ name, cwd: join(ROOT, cwd), cmd })

// 数秒で終わるので毎回回す
add('check-rules', '.', 'node scripts/check-rules.mjs')
add('check-structure', '.', 'node scripts/check-structure.mjs')
add('check-docs-links', '.', 'node scripts/check-docs-links.mjs')
add('check-api-contract', '.', 'node scripts/check-api-contract.mjs')
add('check-leftovers', '.', 'node scripts/check-leftovers.mjs')

if (touchApp) {
  add('app typecheck', 'app', 'npm run -s typecheck')
  add('app build', 'app', 'npm run -s build')
  if (ALL) add('app test:gate', 'app', 'npm run -s test:gate')
  else {
    add('app lint', 'app', 'npm run -s lint')
    if (appRelated.length) add('app test（関係する物）', 'app', `npx vitest related --run ${appRelated.map(q).join(' ')}`)
  }
}
if (touchWorker) {
  add('worker typecheck', 'worker', 'npm run -s typecheck')
  if (ALL) add('worker test', 'worker', 'npm test -s')
  else {
    add('worker lint', 'worker', 'npm run -s lint')
    if (workerRelated.length) add('worker test（関係する物）', 'worker', `npx vitest related --run ${workerRelated.map(q).join(' ')}`)
  }
}

function q(s) { return `'${s.replaceAll("'", "'\\''")}'` }

function run({ name, cwd, cmd }) {
  const start = Date.now()
  return new Promise(resolve => {
    const p = spawn('bash', ['-c', cmd], { cwd, env: { ...process.env, FORCE_COLOR: '0', CI: process.env.CI ?? '' } })
    let out = ''
    p.stdout.on('data', d => { out += d })
    p.stderr.on('data', d => { out += d })
    p.on('close', code => resolve({ name, ok: code === 0, sec: Math.round((Date.now() - start) / 1000), out }))
  })
}

// 続けて変えている所（今の変更の前に、直近7日で3回以上 commit した製品のファイル）を1行ずつ出す。止めない。
// 細かい変更を積むと前の仕組みが残るので、今の動きだけを初めから作るならこの形かを見直す（code-structure.md「動きを変えるとき」5）
const REVIEW_DAYS = 7, REVIEW_TIMES = 3
function churned() {
  const base = baseArg || git('merge-base', 'HEAD', 'origin/develop')[0]
  const src = files.filter(f => /^(app\/src|worker\/src|shared)\//.test(f) && !/\.test\.|\/test-stubs\//.test(f) && existsSync(join(ROOT, f)))
  return src.flatMap(f => {
    try {
      const n = git('log', `--since=${REVIEW_DAYS}.days`, '--format=%h', base, '--', f).length
      return n >= REVIEW_TIMES ? [`見直し: ${f} は今の変更の前の${REVIEW_DAYS}日に${n}回変わっている。今の動きだけを初めから作るならこの形か（code-structure.md「動きを変えるとき」）`] : []
    } catch { return [] }
  })
}

const scope = ALL ? '全部' : `${files.length} files（app ${appAll.length}・worker ${workerAll.length}・shared ${sharedSrc.length}）`
console.log(`verify: ${scope}`)
const results = await Promise.all(checks.map(run))
for (const r of results) console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.name}（${r.sec}秒）`)
const failed = results.filter(r => !r.ok)
for (const r of failed) {
  // eslint-disable-next-line no-control-regex
  const lines = r.out.replace(/\x1b\[[0-9;]*m/g, '').trimEnd().split('\n')
  console.log(`\n--- ${r.name} の最後の出力 ---\n${lines.slice(-30).join('\n')}`)
}
const review = ALL ? [] : churned()
if (review.length) console.log(`\n${review.join('\n')}`)
console.log(failed.length ? `\nverify: ${failed.length}件 落ちた` : 'verify: 全部通った')
process.exit(failed.length ? 1 : 0)
