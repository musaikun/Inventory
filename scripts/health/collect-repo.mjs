// 品質の測定: リポジトリの中だけで取れる証拠（HEALTH-001 Phase 1）。ネットワークを使わない。
// 1件の証拠 = { part, sha, collected_at, provenance: 'run'|'read', status: 'ok'|'error', value }
//   run  … 検査を実際に走らせた結果 ／ read … ファイルの中身を読んで判定した結果
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { canonical, sha256 } from './score.mjs'
import { checkMigrations } from './migrations.mjs'
import { analyzeBuild } from './bundle.mjs'
import { findCycles } from './cycles.mjs'
import { leftoversValue } from './leftovers.mjs'
import { compareLegal } from './legal.mjs'
import { checkLicenses } from './licenses.mjs'
import { mustRules } from './mustRules.mjs'
import { sessionRecords } from './sessions.mjs'
import { tsRatio } from './tsRatio.mjs'
import { bigFilesTrend, quarterlyDue, securityBacklog, stalledTasks, userWaiting } from './notices.mjs'
import { AUTHZ_LEDGER, DATA_LEDGER, authzExpected, authzParts, bodyParts, bodySections, dataParts, readLedger, runLedgerTests } from './ledgers.mjs'

export function evidence(part, value, o) {
  return { part, sha: o.sha, collected_at: o.now, provenance: o.provenance ?? 'read', status: o.status ?? 'ok', value, ...(o.artifact ? { artifact: o.artifact } : {}), ...(o.env ? { env: o.env } : {}), ...(o.run_id ? { run_id: o.run_id } : {}) }
}
// 起動できなかったら code は null（成功と取り違えない）。Windows の npm・npx は .cmd なので shell を通す（引数は固定の文字だけ）
export const run = (cmd, args, cwd, env = {}) => {
  const shell = process.platform === 'win32' && /^np[mx]$/.test(cmd)
  const r = spawnSync(cmd, args, { cwd, shell, encoding: 'utf8', maxBuffer: 64 << 20, env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', ...env } })
  return { code: r.error ? null : r.status, out: (r.stdout ?? '') + (r.stderr ?? '') + (r.error ? String(r.error.message) : ''), stdout: r.stdout ?? '' }
}
const read = (root, p) => readFileSync(join(root, p), 'utf8')
const walk = (dir, keep, out = []) => {
  if (!existsSync(dir)) return out
  for (const n of readdirSync(dir)) {
    if (n === 'node_modules' || n.startsWith('.')) continue
    const p = join(dir, n)
    if (statSync(p).isDirectory()) walk(p, keep, out)
    else if (keep(n)) out.push(p)
  }
  return out
}
export const workflows = (root) => {
  const dir = join(root, '.github/workflows')
  return readdirSync(dir).filter((n) => /\.ya?ml$/.test(n)).sort().map((n) => ({ name: n, text: readFileSync(join(dir, n), 'utf8') }))
}
// YAML の最上位のキー1つの塊（行の配列）。値が同じ行にあれば inline に入れる
export function topBlock(text, key) {
  const lines = text.split('\n')
  const i = lines.findIndex((l) => new RegExp(`^${key}:`).test(l))
  if (i < 0) return null
  const inline = lines[i].slice(key.length + 1).replace(/#.*/, '').trim()
  const body = []
  for (const l of lines.slice(i + 1)) { if (/^\S/.test(l)) break; body.push(l) }
  return { inline, body }
}

// CLAUDE.md は Claude Code 固有の差分だけ（今は13行）。これを超えたら共通ルールが入り込んだ疑い
export const CLAUDE_MAX_LINES = 40

// ---- 各部分 ----
const checks = {
  // SDD-01: 画面が呼ぶ経路が Worker に全部あるか
  'SDD-01.push': ({ root }) => {
    const r = run('node', ['scripts/check-api-contract.mjs'], root)
    return { provenance: 'run', value: { pass: r.code === 0 } }
  },
  // ARCH-01・ARCH-02: check-structure の失敗を種類で分ける（依存の向き ／ 行数）
  'ARCH-01.push': (c) => c.structure('dep'),
  'ARCH-02.push': (c) => c.structure('lines'),
  // CODE-01: app・worker の lint（終了コード 1 = 違反、2 以上 = lint そのものが動かない）
  'CODE-01.push': ({ root }) => {
    const res = {}
    for (const pkg of ['app', 'worker']) {
      if (!existsSync(join(root, pkg, 'node_modules'))) return { status: 'error', value: { why: `${pkg} の node_modules が無い` } }
      res[pkg] = run('npm', ['run', 'lint', '--silent'], join(root, pkg)).code
    }
    if (Object.values(res).some((c) => c !== 0 && c !== 1)) return { status: 'error', value: { why: `lint の終了コード ${JSON.stringify(res)}`, codes: res } }
    return { provenance: 'run', value: { pass: Object.values(res).every((c) => c === 0), codes: res } }
  },
  // UX-02: 拡大を禁じていないか
  'UX-02.push': ({ root }) => {
    const m = read(root, 'app/index.html').match(/<meta[^>]*name="viewport"[^>]*content="([^"]*)"/)
    if (!m) return { status: 'error', value: { why: 'viewport が無い' } }
    const c = m[1].replace(/\s/g, '').toLowerCase()
    const max = c.match(/maximum-scale=([\d.]+)/)
    return { value: { pass: !c.includes('user-scalable=no') && !(max && Number(max[1]) < 2), viewport: m[1] } }
  },
  'DOCS-01.push': (c) => c.docs('links'),
  'DOCS-03.push': (c) => c.docs('constants'),
  // DOCS-04（参考）・DOCS-06・KM-01: status.mjs --check の数
  'DOCS-04.daily': (c) => c.status((n) => ({ n: n.stale })),
  'DOCS-06.push': (c) => c.status((n) => ({ pass: n.missing === 0, n: n.missing })),
  'KM-01.daily': (c) => c.status((n) => ({ n: n.orphans + n.pendingDone })),
  // KM-03: 判断の索引と本文が1対1
  'KM-03.push': ({ root }) => {
    const index = [...read(root, 'docs/quality-foundation/decisions.md').matchAll(/^\| \[(D-\d+)\]\(decisions\/(D-\d+)\.md\)/gm)]
    const files = readdirSync(join(root, 'docs/quality-foundation/decisions')).filter((n) => /^D-\d+\.md$/.test(n)).map((n) => n.slice(0, -3))
    const ids = index.map((m) => m[1])
    const bad = index.filter((m) => m[1] !== m[2]).map((m) => m[1])
    const noFile = ids.filter((i) => !files.includes(i))
    const noRow = files.filter((f) => !ids.includes(f))
    const dup = ids.filter((x, i) => ids.indexOf(x) !== i)
    return { value: { pass: !bad.length && !noFile.length && !noRow.length && !dup.length, rows: ids.length, files: files.length, bad, noFile, noRow, dup } }
  },
  // AGENT-02: version の3箇所
  'AGENT-02.push': ({ root }) => {
    const pkg = JSON.parse(read(root, 'app/package.json')).version
    const lock = JSON.parse(read(root, 'app/package-lock.json'))
    const v = { package: pkg, lock: lock.version, lockRoot: lock.packages?.['']?.version }
    return { value: { pass: v.package === v.lock && v.package === v.lockRoot, ...v } }
  },
  // CTX-01: 毎回読む量（AGENTS.md ＋ status.mjs の出力の行数）
  'CTX-01.push': ({ root }) => {
    const r = run('node', ['scripts/status.mjs'], root)
    if (r.code !== 0) return { status: 'error', value: { why: `status ${r.code}: ${r.out.trim().split('\n').slice(-2).join(' / ').slice(0, 160)}` } }
    const agents = read(root, 'AGENTS.md').split('\n').length
    const status = r.stdout.split('\n').length
    return { provenance: 'run', value: { v: agents + status, agents, status } }
  },
  // QA-08: 関門の E2E の Worker の設定と本番の [vars] の差（許したものを除く）
  'QA-08.push': ({ root }) => {
    const toml = read(root, 'worker/wrangler.toml')
    const sec = toml.split(/^\[/m).find((s) => s.startsWith('vars]'))
    const prod = Object.fromEntries([...(sec ?? '').matchAll(/^([A-Z_][A-Z0-9_]*)\s*=\s*"([^"]*)"/gm)].map((m) => [m[1], m[2]]))
    const sh = read(root, 'e2e/scripts/start-worker.sh')
    const e2e = Object.fromEntries([...sh.matchAll(/--var\s+([A-Z_][A-Z0-9_]*):("?)(\$\{[A-Z0-9_]+:-([^}]*)\}|[^\s"]*)\2/g)].map((m) => [m[1], m[4] ?? m[3]]))
    const allow = JSON.parse(read(root, 'quality/e2e-config-allow.json')).allow
    const diffs = Object.entries(e2e).filter(([k, v]) => prod[k] !== v).map(([k, v]) => ({ var: k, prod: prod[k] ?? null, e2e: v }))
    const outside = diffs.filter((d) => !allow.some((a) => a.var === d.var && a.e2e === d.e2e))
    return { value: { pass: outside.length === 0, diffs, outside, fingerprint: sha256(canonical({ prod, e2e })) } }
  },
  // QA-09: 関門で走るテストの skip・only・fixme・fail（許可の一覧の外）
  'QA-09.push': ({ root, now }) => {
    const isTest = (n) => /\.(test|spec)\.(m?js|ts)$/.test(n)
    const files = ['app/src', 'worker/test', 'worker/src', 'shared', 'e2e/tests/core', 'e2e/tests/smoke'].flatMap((d) => walk(join(root, d), isTest))
    const re = /\b(?:it|test|describe)\.(?:skip|only|fixme|fail)\b|\bx(?:it|describe)\(/g
    const allow = JSON.parse(read(root, 'quality/test-skips.json')).skips.filter((a) => Date.parse(now) < Date.parse(a.expires_utc))
    const found = files.flatMap((f) => {
      const rel = relative(root, f).split(sep).join('/') // 許可の一覧は / で書く（Windows でも同じ）
      return readFileSync(f, 'utf8').split('\n').flatMap((l, i) => [...l.matchAll(re)].map((m) => ({ file: rel, line: i + 1, what: m[0] })))
    })
    const outside = found.filter((x) => !allow.some((a) => a.file === x.file && a.what === x.what))
    return { value: { pass: outside.length === 0, files: files.length, found: found.length, outside } }
  },
  // SUPP-04: 外の action を40桁の SHA で固定した割合
  'SUPP-04.weekly': ({ root }) => {
    const uses = workflows(root).flatMap((w) => [...w.text.matchAll(/^\s*-?\s*uses:\s*['"]?([^\s'"#]+)/gm)].map((m) => m[1])).filter((u) => !u.startsWith('./'))
    return { value: { num: uses.filter((u) => /@[0-9a-f]{40}$/.test(u)).length, den: uses.length } }
  },
  // SUPP-05: 全 package に lockfile があり、workflow は npm ci だけ
  'SUPP-05.push': ({ root }) => {
    const pkgs = ['.', ...readdirSync(root).filter((n) => !n.startsWith('.') && n !== 'node_modules' && statSync(join(root, n)).isDirectory())].filter((d) => existsSync(join(root, d, 'package.json')))
    const noLock = pkgs.filter((d) => !existsSync(join(root, d, 'package-lock.json')))
    const installs = workflows(root).flatMap((w) => [...w.text.matchAll(/\b(npm (?:install|i|add)|yarn|pnpm)\b(?![-\w])/g)].map((m) => `${w.name}: ${m[1]}`))
    return { value: { pass: !noLock.length && !installs.length, packages: pkgs, noLock, installs } }
  },
  // CICD-07: 全 workflow の最上位に permissions があり、最上位に write が無い
  'CICD-07.push': ({ root }) => {
    const bad = workflows(root).flatMap((w) => {
      const b = topBlock(w.text, 'permissions')
      if (!b) return [{ workflow: w.name, why: '最上位に permissions が無い' }]
      const writes = [b.inline, ...b.body].filter((l) => /\bwrite(-all)?\b/.test(l.replace(/#.*/, ''))).map((l) => l.trim())
      return writes.length ? [{ workflow: w.name, why: '最上位に write', lines: writes }] : []
    })
    return { value: { pass: !bad.length, bad } }
  },
  // CICD-10: 本番 Worker の workflow は手動だけで、apply に確認語が要る
  'CICD-10.monthly': ({ root }) => {
    const t = read(root, '.github/workflows/production-backend.yml')
    const on = topBlock(t, 'on')
    const triggers = on ? [on.inline, ...on.body.filter((l) => /^ {2}[a-z_]+:/.test(l)).map((l) => l.trim().slice(0, -1))].filter(Boolean) : []
    const confirm = /inputs\.confirm\s*!=\s*'APPLY-PRODUCTION'/.test(t)
    return { value: { pass: triggers.length === 1 && triggers[0] === 'workflow_dispatch' && confirm, triggers, confirm } }
  },
  // DX-02: Node の版の正本（.nvmrc か engines）があり、workflow の node-version と同じ
  'DX-02.push': ({ root }) => {
    const major = (s) => String(s ?? '').match(/\d+/)?.[0] ?? null
    const nvmrc = existsSync(join(root, '.nvmrc')) ? major(read(root, '.nvmrc')) : null
    const engines = ['app', 'worker', 'e2e'].map((d) => major(JSON.parse(read(root, `${d}/package.json`)).engines?.node)).filter(Boolean)
    const want = nvmrc ?? engines[0] ?? null
    const used = workflows(root).flatMap((w) => [...w.text.matchAll(/node-version:\s*['"]?([^\s'"#]+)/g)].map((m) => major(m[1])))
    const pass = !!want && engines.every((e) => e === want) && used.every((u) => u === want)
    return { value: { pass, nvmrc, engines, workflows: [...new Set(used)] } }
  },
  // DX-01: E2E の起動が想定外のフォルダを消さない（消すのは clean-state.sh だけで、そのテストが緑）
  'DX-01.push': ({ root }) => {
    const dir = join(root, 'e2e/scripts')
    const raw = readdirSync(dir).filter((n) => n.endsWith('.sh') && n !== 'clean-state.sh')
      .filter((n) => /\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r/.test(readFileSync(join(dir, n), 'utf8')))
    const t = run('node', ['--test', 'e2e/scripts/clean-state.test.mjs'], root)
    if (t.code === null) return { status: 'error', value: { why: t.out.slice(0, 200) } }
    return { provenance: 'run', value: { pass: !raw.length && t.code === 0, unguarded: raw, test: t.code === 0 } }
  },
  // DATA-01: データを失う migration に台帳（hash・意図・前提・判断 ID）と緑の検証テスト
  'DATA-01.ledger': ({ root }) => {
    let red = null
    const r = checkMigrations(root, {
      runTest: (t) => {
        const x = run('npx', ['vitest', 'run', t.slice('worker/'.length)], join(root, 'worker'))
        if (x.code === null) red = x.out.slice(0, 200)
        return x.code === 0
      },
    })
    if (red) return { status: 'error', value: { why: red } }
    return { provenance: r.flagged.length ? 'run' : 'read', value: r }
  },
  // CODE-03: 過去の不具合の型（shared/bugPatterns.mjs の no-restricted-syntax）を3つの lint の設定が読み、製品のコードに違反0
  'CODE-03.push': ({ root }) => {
    const configs = ['app/eslint.config.mjs', 'worker/eslint.config.mjs', 'shared/eslint.config.mjs']
    const unwired = configs.filter((c) => !/\bbugPatterns\b[\s\S]*rules:\s*bugPatterns/.test(read(root, c)))
    if (unwired.length) return { value: { pass: false, violations: null, unwired } }
    let n = 0
    for (const [cwd, target] of [['app', '.'], ['worker', '.'], ['worker', '../shared']]) {
      const r = run('npx', ['eslint', target, '-f', 'json'], join(root, cwd))
      if (r.code === null || ![0, 1].includes(r.code) || !r.stdout.trim().startsWith('[')) return { status: 'error', value: { why: `eslint ${cwd} ${target}: ${r.out.trim().split('\n').pop()?.slice(0, 160)}` } }
      n += JSON.parse(r.stdout).flatMap((f) => f.messages).filter((m) => m.ruleId === 'no-restricted-syntax').length
    }
    return { provenance: 'run', value: { pass: !unwired.length && n === 0, violations: n, unwired } }
  },
  // DX-03: ESLint の ignores に build の出力のフォルダ
  // PERF-01: 最初に読む JS の gzip の合計・SEC-13: 成果物の外部の宛先（bundle.mjs。本番と同じ形の build を1回）
  'PERF-01.push': (c) => c.build().perf01,
  'SEC-13.push': (c) => c.build().sec13,
  // DATA-02・03・10: 台帳（quality/data-cases.json）に書いたテストを走らせ、ケースごとの結果（ledgers.mjs）
  'DATA-02.run': (c) => c.data('DATA-02.run'),
  'DATA-03.run': (c) => c.data('DATA-03.run'),
  'DATA-10.run': (c) => c.data('DATA-10.run'),
  // SEC-04・SEC-16: 台帳（quality/authz-cases.json）。照合先は Worker の全経路・RoomDO のメッセージ・取り消しの種類
  'SEC-04.run': (c) => c.data('SEC-04.run'),
  'SEC-16.run': (c) => c.data('SEC-16.run'),
  'SEC-04.ledger': (c) => c.data('SEC-04.ledger'),
  // SEC-05: 全経路へ上限を超える本文を送り、入口で 413（bodyLimit.sqlite.test.js）
  'SEC-05.monthly': (c) => c.data('SEC-05.monthly'),
  // SDD-02: 実の Worker に聞いた経路・メソッド・認可と api-design.md の表（apiDoc.sqlite.test.js）
  'SDD-02.push': (c) => c.data('SDD-02.push'),
  // ARCH-04: 循環依存の環（cycles.mjs）
  'ARCH-04.weekly': ({ root }) => ({ provenance: 'run', value: findCycles(root) }),
  // CTX-02: CLAUDE.md が AGENTS.md を読み、共通ルールを写していない（D-029）。行数の上限 CLAUDE_MAX_LINES、AGENTS.md と同じ行（20文字以上）が0
  'CTX-02.push': ({ root }) => {
    const claude = read(root, 'CLAUDE.md').split('\n'), agents = new Set(read(root, 'AGENTS.md').split('\n').map((l) => l.trim()))
    const imports = claude.some((l) => l.trim() === '@AGENTS.md')
    const copied = claude.filter((l) => l.trim().length >= 20 && agents.has(l.trim())).length
    return { value: { pass: imports && copied === 0 && claude.length <= CLAUDE_MAX_LINES, imports, copied, lines: claude.length } }
  },
  // CODE-02: 推奨ルールの警告数の基準値からの増加率（lintWarnings.mjs を別の process で。ESLint の API が非同期のため）
  'CODE-02.daily': ({ root }) => {
    const r = run('node', ['scripts/health/lintWarnings.mjs'], root)
    try { const j = JSON.parse(r.stdout.trim().split('\n').pop()); return j.status ? j : { provenance: 'run', value: j.value } }
    catch { return { status: 'error', value: { why: `lintWarnings ${r.code}: ${r.out.trim().split('\n').slice(-1)[0]?.slice(0, 160)}` } } }
  },
  // CODE-04: 残りかす（テストだけが使う export・重複・使われない CSS・docs の古い名前）の基準値からの増加率（leftovers.mjs）
  'CODE-04.daily': ({ root }) => { const r = leftoversValue(root); return r.status ? r : { provenance: 'run', value: r.value } },
  // SUPP-08: 保守の終わった Node・過ぎた期限が無い（eol.mjs を別の process で。endoflife.date を読むだけ）
  'SUPP-08.weekly': ({ root }) => {
    const r = run('node', ['scripts/health/eol.mjs'], root)
    try { const j = JSON.parse(r.stdout.trim().split('\n').pop()); return j.status ? j : { provenance: 'run', value: j.value } }
    catch { return { status: 'error', value: { why: `eol ${r.code}: ${r.out.trim().split('\n').slice(-1)[0]?.slice(0, 160)}` } } }
  },
  // DOCS-05: docs の外部リンク切れ（extLinks.mjs を別の process で。URL を1回ずつ読むだけ）
  'DOCS-05.monthly': ({ root }) => {
    const r = run('node', ['scripts/health/extLinks.mjs'], root)
    try { const j = JSON.parse(r.stdout.trim().split('\n').pop()); return { provenance: 'run', value: j.value } }
    catch { return { status: 'error', value: { why: `extLinks ${r.code}: ${r.out.trim().split('\n').slice(-1)[0]?.slice(0, 160)}` } } }
  },
  // HARN-04: 直近30日の作業記録のうち、対象 commit・command・結果がそろうもの（sessions.mjs）
  'HARN-04.weekly': ({ root }) => ({ provenance: 'run', value: sessionRecords(root) }),
  // KM-02・REQ-04・SEC-15・ARCH-03（通知だけ・点にしない）: 止まった進行中・User 待ち・セキュリティの P0/P1 の滞留・大きいファイルの総行数（notices.mjs）
  'KM-02.daily': ({ root, now }) => ({ value: stalledTasks(root, now) }),
  'REQ-04.weekly': ({ root, now }) => ({ value: userWaiting(root, now) }),
  'SEC-15.weekly': ({ root, now }) => ({ value: securityBacklog(root, now) }),
  'ARCH-03.monthly': ({ root, now }) => ({ value: bigFilesTrend(root, now) }),
  'AGENT-03.quarterly': ({ root, now }) => ({ value: quarterlyDue(root, now) }),
  // ARCH-05（参考・点にしない）: App・Worker・shared ごとの TS の割合（tsRatio.mjs・TS-001 §11）
  'ARCH-05.monthly': ({ root }) => ({ value: tsRatio(root) }),
  // HARN-02: MUST の決まりのうち、書いた検査が関門で走るもの / 機械で確かめられるもの（quality/must-rules.json）
  'HARN-02.monthly': ({ root }) => ({ provenance: 'run', value: mustRules(root) }),
  // SUPP-09: 本番の依存のライセンスが quality/license-allow.json の中（licenses.mjs）
  'SUPP-09.weekly': ({ root }) => ({ provenance: 'run', value: checkLicenses(root) }),
  // DOCS-07: 公開の規約・ポリシーと docs/legal の原文（legal.mjs・quality/legal-compare.json）
  'DOCS-07.push': ({ root }) => ({ provenance: 'run', value: compareLegal(root) }),
  'DX-03.push': ({ root }) => {
    const ig = (p) => [...read(root, p).matchAll(/ignores:\s*\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]))
    const has = (list, dir) => list.some((g) => g === dir || g.startsWith(dir + '/'))
    const app = ig('app/eslint.config.mjs'), worker = ig('worker/eslint.config.mjs')
    const missing = [...['dist', 'dev-dist'].filter((d) => !has(app, d)).map((d) => `app: ${d}`), ...(has(worker, '.wrangler') ? [] : ['worker: .wrangler'])]
    return { value: { pass: !missing.length, missing } }
  },
}

export function collectRepo({ root, sha, now, only }) {
  const memo = {}
  const once = (k, f) => (memo[k] ??= f())
  const ctx = {
    root, now,
    build: () => once('build', () => analyzeBuild(root)),
    // 2つの台帳と本文の上限のテストを1回の vitest で走らせる（区分の名前・ケース ID は重ならない）
    // SEC-05 の本文の上限・SDD-02 の経路と api-design.md（台帳なし・全経路）も同じ回に入れる
    data: (part) => {
      const D = readLedger(root, DATA_LEDGER), Z = readLedger(root, AUTHZ_LEDGER), B = bodySections(root)
      const ROUTE = part.startsWith('SEC-05') || part.startsWith('SDD-02')
      const L = part.startsWith('DATA-') ? D : ROUTE ? { sections: B } : Z
      if (!L) return { status: 'error', value: { why: `${part.startsWith('DATA-') ? DATA_LEDGER : AUTHZ_LEDGER} が無い` } }
      const r = once('ledgers', () => runLedgerTests(root, { sections: { ...D?.sections, ...Z?.sections, ...B } }, run))
      if (r.error) return { status: 'error', value: { why: r.error } }
      const parts = part.startsWith('DATA-') ? dataParts(L, r) : ROUTE ? bodyParts(B, r) : authzParts(authzExpected(root, L), L, r)
      return { provenance: part.endsWith('.ledger') ? 'read' : 'run', value: parts[part] }
    },
    structure: (kind) => {
      const r = once('structure', () => run('node', ['scripts/check-structure.mjs'], root))
      if (r.code === 0) return { provenance: 'run', value: { pass: true } }
      const errs = r.out.split('\n').filter((l) => l.startsWith('  - '))
      const dep = errs.filter((l) => l.includes('を読んでいる')), lines = errs.filter((l) => l.includes('行'))
      if (!dep.length && !lines.length) return { status: 'error', value: { why: `check-structure ${r.code}: ${r.out.trim().split('\n').slice(-2).join(' / ').slice(0, 160)}` } }
      const mine = kind === 'dep' ? dep : lines
      return { provenance: 'run', value: { pass: mine.length === 0, n: mine.length } }
    },
    docs: (kind) => {
      const r = once('docs', () => run('node', ['scripts/check-docs-links.mjs'], root))
      if (r.code === 0) return { provenance: 'run', value: { pass: true } }
      if (!r.out.includes('docs検査で')) return { status: 'error', value: { why: `check-docs-links ${r.code}: ${r.out.trim().split('\n').slice(-2).join(' / ').slice(0, 160)}` } }
      const lines = r.out.split('\n').slice(r.out.split('\n').findIndex((l) => l.startsWith('docs検査で')) + 1).filter(Boolean)
      const constants = lines.filter((l) => l.includes('と合わない'))
      const links = lines.filter((l) => !l.includes('と合わない') && !l.includes('Worker の経路'))
      const mine = kind === 'constants' ? constants : links
      return { provenance: 'run', value: { pass: mine.length === 0, n: mine.length } }
    },
    status: (f) => {
      const r = once('status', () => run('node', ['scripts/status.mjs', '--check'], root))
      const names = { stale: '古い候補', missing: 'プロパティ無し', orphans: '残った作業記録', pendingDone: '本番済みの更新待ち' }
      let n
      if (r.code === 0 && r.out.includes('文書の鮮度 OK')) n = { stale: 0, missing: 0, orphans: 0, pendingDone: 0 }
      else {
        const line = r.out.split('\n').find((l) => l.startsWith('文書の鮮度:'))
        if (!line) return { status: 'error', value: { why: `status --check ${r.code}: ${r.out.trim().split('\n').slice(-2).join(' / ').slice(0, 160)}` } }
        n = Object.fromEntries(Object.entries(names).map(([k, label]) => [k, Number(line.match(new RegExp(`${label} (\\d+)`))?.[1])]))
        if (Object.values(n).some(Number.isNaN)) return { status: 'error', value: { code: r.code } }
      }
      return { provenance: 'run', value: f(n) }
    },
  }
  const out = []
  const parts = Object.keys(checks).filter((p) => !only || only.includes(p))
  for (const part of parts) {
    let res
    try { res = checks[part](ctx) } catch (e) { res = { status: 'error', value: { why: String(e.message ?? e).slice(0, 200) } } }
    out.push(evidence(part, res.value, { sha, now, provenance: res.provenance, status: res.status }))
  }
  return { evidence: out, collected: parts }
}
