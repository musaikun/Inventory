// 品質の測定（日次）を1回まわす（HEALTH-001 Phase 1・D-072）。集める → 採点 → 書き出す。
//   node scripts/health/run.mjs [--out .health] [--issue] [--no-github] [--no-audit] [--no-security] [--no-prod]
//   出力: <out>/latest.json・<out>/runs/<日付>.json（証拠つき）・<out>/HEALTH.md。workflow が R2 の health/ へ写す
//   --issue … label `health` の issue を1本だけ開けておき、点と件数を書き換える（中身は書かない → D-057）
import { execSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { score, sha256 } from './score.mjs'
import { checkRubric } from './check-rubric.mjs'
import { collectRepo, run } from './collect-repo.mjs'
import { ledgerInputs } from './ledgers.mjs'
import { collectGithub, gh } from './collect-github.mjs'
import { collectAudit } from './collect-audit.mjs'
import { collectSecurity } from './collect-security.mjs'
import { collectProd } from './collect-prod.mjs'
import { renderIssue, renderMarkdown } from './report.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const args = process.argv.slice(2)
const flag = (f) => args.includes(f)
const out = resolve(root, args.includes('--out') ? args[args.indexOf('--out') + 1] : '.health')
const repo = process.env.GITHUB_REPOSITORY ?? 'musaikun/Inventory'
const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'))

const rubricText = readFileSync(join(root, 'quality/rubric.json'), 'utf8')
const rubric = JSON.parse(rubricText)
const acceptedRisks = readJson('quality/accepted-risks.json')
const attestations = readJson('quality/attestations.json')
const { errors } = checkRubric(rubric, { acceptedRisks })
if (errors.length) { console.error('基準の検査で NG:\n' + errors.join('\n')); process.exit(1) }

const sha = execSync('git rev-parse HEAD', { cwd: root }).toString().trim()
const started = new Date().toISOString()
const parts = [collectRepo({ root, sha, now: started })]
let assumptions = { 'A-1': { holds: null } }
if (!flag('--no-github')) { const g = collectGithub({ repo, sha, now: started, root }); parts.push(g); assumptions = g.assumptions }
if (!flag('--no-audit')) parts.push(collectAudit({ root, sha, now: started, rubric, acceptedRisks }))
// gitleaks・actionlint（PATH に無ければ検査の失敗）と人の確認
if (!flag('--no-security')) parts.push(collectSecurity({ root, sha, now: started, rubric, attestations }))
// 本番の公開の URL を外から読むだけ（ヘッダ・CORS・規約の URL）
if (!flag('--no-prod')) parts.push(await collectProd({ sha, now: started }))
const evidence = parts.flatMap((p) => p.evidence)
const collected = parts.flatMap((p) => p.collected)
const as_of = new Date().toISOString()

const ver = (cmd, a) => { const r = run(cmd, a, root); return r.code === 0 ? r.stdout.trim().split('\n')[0] : null }
const tools = { node: process.version, npm: ver('npm', ['--version']), gitleaks: ver('gitleaks', ['version']), actionlint: ver('actionlint', ['-version']) }
const result = score({ rubric, context: 'daily', as_of, target: { sha, env: null }, evidence, collected, acceptedRisks, assumptions, attestations, tools, ledgers: ledgerInputs(root), rubricHash: sha256(rubricText) })

// 基準・採点・許可の一覧を変えた commit（直近2日）。点を上げるために基準を緩めていないかを人が見る
const WATCH = ['quality', 'scripts/health', '.github/workflows/quality-measure.yml']
const log = run('git', ['log', '--since=48 hours ago', '--format=%h', '--', ...WATCH], root)
const changes = log.code === 0 ? log.stdout.split('\n').filter(Boolean).map((sha) => ({ sha })) : null

// 1回の記録は日時と SHA の名前で上書きしない。sha256 を公開の issue に残し、R2 の写しの書き換えを見破れるようにする
mkdirSync(join(out, 'runs'), { recursive: true })
const runText = JSON.stringify({ result, evidence, collected, tools, changes }, null, 2) + '\n'
const file = { name: `runs/${as_of.replace(/[-:]/g, '').slice(0, 15)}Z-${sha.slice(0, 8)}.json`, sha256: sha256(runText) }
writeFileSync(join(out, file.name), runText)
writeFileSync(join(out, 'latest.json'), JSON.stringify(result, null, 2) + '\n')
writeFileSync(join(out, 'HEALTH.md'), renderMarkdown(result, evidence, { changes, file }))

const o = result.overall
const line = `品質の測定: 総合 ${o.confirmed}（${o.rank}）・上限 ${o.upper}・確認率 ${Math.round(o.coverage * 100)}%・${result.readiness.state}・証拠 ${evidence.length}件（検査の失敗 ${evidence.filter((e) => e.status === 'error').length}）`
console.log(line)
// 検査が落ちた部分は理由を run の記録に出す（どこで落ちたかを公開の log だけで追えるように。値の中身は出さない）
for (const e of evidence.filter((x) => x.status === 'error')) console.log(`  検査の失敗: ${e.part}${e.artifact ? `@${e.artifact}` : ''} — ${String(e.value?.why ?? JSON.stringify(e.value)).slice(0, 200)}`)
const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined
const body = renderIssue(result, { runUrl, changes, file })
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, body + '\n')

if (flag('--issue')) {
  const send = (method, path, data) => {
    const r = execSync(`gh api -X ${method} ${path} --input -`, { input: JSON.stringify(data), cwd: root }).toString()
    return r ? JSON.parse(r) : null
  }
  try { send('POST', `repos/${repo}/labels`, { name: 'health', color: '0e8a16', description: '品質の測定（日次）' }) } catch { /* 既にある */ }
  const open = gh(`repos/${repo}/issues?labels=health&state=open&per_page=10`).filter((i) => !i.pull_request)
  const title = `品質の測定: ${o.confirmed}（${o.rank}）・${result.readiness.state}`
  if (open[0]) send('PATCH', `repos/${repo}/issues/${open[0].number}`, { title, body })
  else send('POST', `repos/${repo}/issues`, { title, body, labels: ['health'] })
  console.log(`issue を${open[0] ? '更新' : '作成'}`)
}
