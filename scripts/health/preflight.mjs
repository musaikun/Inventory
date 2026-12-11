// 品質の測定: 本番 Worker の反映前（production-backend の preflight）に止める関門（HEALTH-001 Phase 2）。
//   G-SEC-2（Worker に配る依存の critical・high。受容は期限内で緩和のテストが緑のものだけ）
//   G-DATA-1（データを失う migration に台帳と検証テスト）
// 採点は score.mjs（公開時＝release の文脈）でする。規則を2か所に書かない。
// 公開リポジトリなので、出すのは件数と ID だけ（D-057）。
//   node scripts/health/preflight.mjs [--env production]  … 合格でなければ exit 1
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { score } from './score.mjs'
import { collectAudit } from './collect-audit.mjs'
import { collectRepo, run } from './collect-repo.mjs'

const ARTIFACT = 'worker'
const GATES = ['G-SEC-2', 'G-DATA-1']

export function preflight({ root, sha, now, env, rubric, acceptedRisks, collect = {} }) {
  const audit = (collect.audit ?? collectAudit)({ root, sha, now, rubric, acceptedRisks, part: 'SUPP-01.candidate', env, artifacts: [ARTIFACT] })
  const repo = (collect.repo ?? collectRepo)({ root, sha, now, only: ['DATA-01.ledger'] })
  const ledger = repo.evidence.filter((e) => e.part === 'DATA-01.ledger')
  const evidence = [...audit.evidence, ...ledger, ...ledger.map((e) => ({ ...e, part: 'DATA-01.candidate', env }))]
  const collected = [...audit.collected, 'DATA-01.ledger', 'DATA-01.candidate']
  const r = score({ rubric, context: 'release', as_of: now, target: { sha, env }, evidence, collected, acceptedRisks })
  // 本番 Worker の判定なので、成果物ごとの結果は worker だけを見る（app-pages は画面の公開で見る）
  const gates = r.gates.filter((g) => GATES.includes(g.id)).map((g) => {
    const results = g.results.filter((x) => x.artifact === undefined || x.artifact === ARTIFACT)
    const order = { fail: 0, unknown: 1, accepted_exception: 2, pass: 3 }
    let state = results.reduce((w, x) => (order[x.state] < order[w] ? x.state : w), 'pass')
    if (state === 'accepted_exception' && !rubric.gates.find((x) => x.id === g.id).release_exception) state = 'fail'
    return { id: g.id, name: g.name, state, results }
  })
  const ok = gates.every((g) => g.state === 'pass' || g.state === 'accepted_exception')
  return { ok, gates, ledger: ledger[0]?.value ?? null }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../..', import.meta.url))
  const i = process.argv.indexOf('--env')
  const env = i > 0 ? process.argv[i + 1] : 'production'
  const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'))
  const sha = run('git', ['rev-parse', 'HEAD'], root).stdout.trim()
  const r = preflight({ root, sha, now: new Date().toISOString(), env, rubric: readJson('quality/rubric.json'), acceptedRisks: readJson('quality/accepted-risks.json') })
  const label = { pass: '合格', fail: '不合格', unknown: '不明', accepted_exception: '受容つき' }
  console.log(`本番 Worker の反映前の関門（${sha.slice(0, 8)}・${env}）`)
  for (const g of r.gates) {
    const why = g.results.filter((x) => x.state !== 'pass').map((x) => `${x.id}${x.reason ? `: ${x.reason}` : ''}`)
    console.log(`- ${g.id} ${g.name}: ${label[g.state]}${why.length ? `（${why.join('、')}）` : ''}`)
  }
  const l = r.ledger
  if (l) console.log(`- migration: 基準値より後 ${l.checked}本・データを失うもの ${l.flagged.length}本${l.pass ? '' : '（node scripts/health/migrations.mjs で詳細）'}`)
  console.log(r.ok ? 'OK' : '止めます（G-SEC-2 は node scripts/health/run.mjs --only-audit 相当の audit、G-DATA-1 は quality/migration-ledger.json を見る）')
  process.exit(r.ok ? 0 : 1)
}
