// 検査がソースと入口を選ぶ決まり（scripts/sourceFiles.mjs・TS-001 段階0a）。.ts が検査から黙って外れないこと
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { isSourceFile, isTestFile, findOne, workerEntry, roomDoFile, workerRouteSource } from '../sourceFiles.mjs'
import { extractAppCalls, extractWorkerRoutes } from '../check-api-contract.mjs'
import { findCycles } from './cycles.mjs'

const repo = (files) => {
  const root = mkdtempSync(join(tmpdir(), 'src-'))
  for (const [p, t] of Object.entries(files)) { mkdirSync(join(root, dirname(p)), { recursive: true }); writeFileSync(join(root, p), t) }
  return root
}

test('.ts もソースとして数え、テストと生成した型は外す', () => {
  for (const p of ['app/src/a.js', 'app/src/a.ts', 'app/src/A.vue', 'shared/x.mjs', 'app/src/env.d.ts']) assert.ok(isSourceFile(p), p)
  for (const p of ['app/src/a.test.js', 'app/src/a.test.ts', 'app/src/__tests__/a.js', 'worker/worker-configuration.d.ts', 'docs/a.md']) assert.ok(!isSourceFile(p), p)
  assert.ok(isTestFile('worker/src/a.test.ts'))
})

test('Worker の入口は wrangler.toml の main から決める。無い・指す先が無いのは例外', () => {
  assert.equal(workerEntry(repo({ 'worker/wrangler.toml': 'name = "x"\nmain = "src/index.ts"\n', 'worker/src/index.ts': '' })), 'worker/src/index.ts')
  assert.throws(() => workerEntry(repo({ 'worker/wrangler.toml': 'name = "x"\n' })), /main が無い/)
  assert.throws(() => workerEntry(repo({ 'worker/wrangler.toml': 'main = "src/index.ts"\n', 'worker/src/index.js': '' })), /main（worker\/src\/index.ts）が無い/)
  assert.throws(() => workerEntry(repo({})), /読めない/)
})

test('拡張子だけ違う候補はちょうど1つ。0件・2つは例外（読み落としを0件で通さない）', () => {
  assert.equal(roomDoFile(repo({ 'worker/src/RoomDO.ts': '' })), 'worker/src/RoomDO.ts')
  assert.throws(() => roomDoFile(repo({ 'worker/src/RoomDO.js': '', 'worker/src/RoomDO.ts': '' })), /複数ある/)
  assert.throws(() => findOne(repo({}), 'worker/src/constants'), /見つからない/)
})

test('TS の書き方でも API 呼び出しと経路を数え落とさない', () => {
  const app = [
    "const MODE = 'a' as const",
    'export async function f(code: string): Promise<void> {',
    '  await fetchJson<{ ok: boolean }>(`${HTTP_BASE}/store/${code}/items`)',
    "  await api<Res>('/auth/login', { method: 'POST' } as RequestInit)",
    '}',
  ].join('\n')
  assert.deepEqual(extractAppCalls('a.ts', app).map((c) => c.shape), ['/store/*/items', '/auth/login'])
  const worker = [
    'export default { async fetch(request: Request, env: Env): Promise<Response> {',
    "  const path: string = new URL(request.url).pathname",
    "  if (path === '/health') return new Response('ok')",
    '  const m = path.match(/^\\/store\\/([A-Z]{4,8})$/) as RegExpMatchArray | null',
    '} }',
  ].join('\n')
  assert.deepEqual(extractWorkerRoutes(worker).sort(), ['/health', '/store/*'])
})

test('循環: ./b.js と書いた import が b.ts を指しても辿る。import type は数えない', () => {
  const root = repo({
    'app/src/a.ts': "import { b } from './b.js'\nexport const a = () => b\n",
    'app/src/b.ts': "import { a } from './a.js'\nexport const b = () => a\n",
    'app/src/c.ts': "import type { D } from './d.js'\nexport const c = 1\n",
    'app/src/d.ts': "import { c } from './c.js'\nexport type D = typeof c\n",
  })
  assert.deepEqual(findCycles(root).cycles, [['app/src/a.ts', 'app/src/b.ts']])
})

test('経路を数える文字は、入口と入口が読む経路の表（./xxxRoutes.js が .ts でも）。分けた先が無いのは例外', () => {
  const files = {
    'worker/wrangler.toml': 'main = "src/index.js"\n',
    'worker/src/index.js': "import { STORE_DATA_ROUTES } from './storeDataRoutes.js'\nimport { x } from './routeTable.js'\nroute('GET', '/health', h)\n",
    'worker/src/storeDataRoutes.ts': "export const STORE_DATA_ROUTES = [storeRoute('GET', '/tasks', h)]\n",
  }
  assert.deepEqual(extractWorkerRoutes(workerRouteSource(repo(files))).sort(), ['/health', '/store/*/tasks'])
  const { 'worker/src/storeDataRoutes.ts': _, ...missing } = files
  assert.throws(() => workerRouteSource(repo(missing)), /見つからない/)
})
