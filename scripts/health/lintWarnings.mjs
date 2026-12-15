// 品質の測定: 推奨ルールの警告数（CODE-02）。関門の lint（no-undef と過去の不具合の型）とは別に、
// ESLint の推奨（組み込みの規則のうち recommended のもの）と vue の recommended を警告として数える。
// vue の見た目だけの規則（meta.type が layout: 属性の改行・字下げなど）は数えない。新しい画面で数百増え、不具合の兆しが埋もれるため。
// 道具を足さないため、規則の一覧は ESLint 本体から読む（@eslint/js を入れない）。テストのファイルは数えない。
// 基準値は quality/lint-baseline.json（初回の測定）。減ったら下げてよい。上げるのは基準を緩める変更（User の承認）
// 関数の大きさの4規則（SIZE_RULES）も警告として数える（コードの形の決まり → docs/standards/code-structure.md・D-073。User 承認 2026-12-12）
// .ts と shared/ も数える（TS-001 段階0a。shared を足して基準値 1029 → 1030 は User 承認 2026-12-12）。
// shared は package.json を持たないので worker の ESLint で読む。
// .ts と <script lang="ts"> は、その package に typescript-eslint があればその parser で読む（段階0b）。
// 無い package の .ts は構文エラー（parse）として数え、黙って外さない。
// .ts の未使用の変数だけは本体の規則の代わりに typescript-eslint の同じ規則で数える（型の中の名前を数える誤検知を避ける）
import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const LINT_BASELINE = 'quality/lint-baseline.json'
// 数える範囲: どの package の node_modules で読むか（from）・どこから（dir）・何を（patterns）
const PKGS = {
  app: { from: 'app', dir: 'app', patterns: ['src'] },
  worker: { from: 'worker', dir: 'worker', patterns: ['src'] },
  shared: { from: 'worker', dir: 'shared', patterns: ['**/*.{js,ts}'] },
}
/** 関数の大きさ（docs/standards/code-structure.md の決まり2）。値を変えたら文書も同じ commit で直す */
export const SIZE_RULES = {
  'max-lines-per-function': ['warn', { max: 80, skipBlankLines: true, skipComments: true }],
  complexity: ['warn', 20],
  'max-depth': ['warn', 4],
  'max-params': ['warn', 5],
}

/** worker-configuration.d.ts（wrangler types が作る）の一番外で宣言された名前。worker/eslint.config.mjs と同じ読み方 */
function workerTypeNames(root) {
  const file = join(root, 'worker', 'worker-configuration.d.ts')
  if (!existsSync(file)) return {}
  return Object.fromEntries([...readFileSync(file, 'utf8')
    .matchAll(/^(?:export )?(?:declare )?(?:abstract )?(?:interface|class|type|const|let|var|function|namespace|enum) +([A-Za-z_$][\w$]*)/gm)]
    .map((m) => [m[1], 'readonly']))
}

async function load(root, pkg, name) {
  const req = createRequire(join(root, pkg, 'package.json'))
  return import(pathToFileURL(req.resolve(name)).href)
}

async function countPkg(root, pkg) {
  const { from, dir, patterns } = PKGS[pkg]
  const { ESLint } = await load(root, from, 'eslint')
  const { builtinRules } = await load(root, from, 'eslint/use-at-your-own-risk')
  const globals = (await load(root, from, 'globals')).default
  const rules = Object.fromEntries([...builtinRules].filter(([, r]) => r.meta?.docs?.recommended).map(([k]) => [k, 'warn']))
  let ts = null
  try { ts = (await load(root, from, 'typescript-eslint')).default } catch { /* まだ入れていない package */ }
  const config = [
    { ignores: ['**/*.test.{js,ts}', 'src/test-stubs/**', '**/*.d.ts'] },
    { languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.browser, ...globals.node, ...globals.serviceworker, __APP_VERSION__: 'readonly', __BUILD_SHA__: 'readonly', WebSocketPair: 'readonly', WebSocketRequestResponsePair: 'readonly', HTMLRewriter: 'readonly' } } },
  ]
  if (pkg === 'app') {
    const vue = (await load(root, from, 'eslint-plugin-vue')).default
    const layout = (k) => vue.rules[k.replace(/^vue\//, '')]?.meta?.type === 'layout'
    config.push(...vue.configs['flat/recommended'].map((c) => (c.rules ? { ...c, rules: Object.fromEntries(Object.keys(c.rules).filter((k) => !layout(k)).map((k) => [k, 'warn'])) } : c)))
  }
  if (ts) {
    const lib = ['es2023', 'dom', 'dom.iterable', 'webworker']
    config.push({ files: ['**/*.ts'], languageOptions: { parser: ts.parser, parserOptions: { lib } } })
    if (pkg === 'app') config.push({ files: ['**/*.vue'], languageOptions: { parserOptions: { parser: { ts: ts.parser, js: 'espree' }, lib } } })
  }
  config.push({ files: ['**/*.{js,vue,ts}'], rules: { ...rules, ...SIZE_RULES } })
  // .ts の未使用の変数は typescript-eslint の同じ規則で数える。本体の規則は型の中の名前（関数の型の引数名・
  // interface のメソッドの引数名）を使っていない変数と数える誤検知になるため（TS-001 段階1。User 承認 2026-12-13）
  // Worker の .ts には、関門の lint（worker/eslint.config.mjs）と同じく worker-configuration.d.ts の一番外の宣言の名前を渡す。
  // 渡さないと D1Database などの型の名前を no-undef と数える誤検知になる（TS-001 段階2。User 承認 2026-12-13）
  if (ts && pkg === 'worker') config.push({ files: ['**/*.ts'], languageOptions: { globals: workerTypeNames(root) } })
  if (ts) config.push({ files: ['**/*.ts'], plugins: { '@typescript-eslint': ts.plugin }, rules: { 'no-unused-vars': 'off', '@typescript-eslint/no-unused-vars': 'warn' } })
  const eslint = new ESLint({ cwd: join(root, dir), overrideConfigFile: true, overrideConfig: config })
  const results = await eslint.lintFiles(patterns)
  const byRule = {}
  let n = 0
  for (const r of results) for (const m of r.messages) { n++; byRule[m.ruleId ?? 'parse'] = (byRule[m.ruleId ?? 'parse'] ?? 0) + 1 }
  return { n, byRule }
}

const rate = (n, base) => (base > 0 ? Math.max(0, Math.round(((n - base) / base) * 1000) / 10) : (n > 0 ? 100 : 0))

/**
 * { v: 基準値からの増加率（%・減っていれば0）, total, base, app, worker, shared, size, other, top }。count は試験で差し替える（関門の docs 検査は app の依存を入れない）
 * 基準値に size（関数の大きさの4規則）と other（それ以外）があれば別々に比べ、悪い方を v にする。
 * 合計だけだと、関数の大きさの違反が減った分だけ別の警告が増えても気づけない（TS-001 R-9）
 */
export async function lintWarnings(root, count = countPkg) {
  const app = await count(root, 'app'), worker = await count(root, 'worker'), shared = await count(root, 'shared')
  const total = app.n + worker.n + shared.n
  const p = join(root, LINT_BASELINE)
  const baseline = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null
  const base = baseline?.total ?? null
  const all = {}
  for (const x of [app, worker, shared]) for (const [k, c] of Object.entries(x.byRule)) all[k] = (all[k] ?? 0) + c
  const size = Object.keys(SIZE_RULES).reduce((s, k) => s + (all[k] ?? 0), 0)
  const other = total - size
  const top = Object.entries(all).sort((a, b) => b[1] - a[1]).slice(0, 8)
  if (base == null) return { status: 'error', value: { why: `${LINT_BASELINE} が無い（初回の測定 ${total} を記録する）`, total } }
  const v = baseline.size != null && baseline.other != null ? Math.max(rate(size, baseline.size), rate(other, baseline.other)) : rate(total, base)
  return { value: { v, total, base, app: app.n, worker: worker.n, shared: shared.n, size, other, top } }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await lintWarnings(process.cwd())
  console.log(JSON.stringify(r))
}
