// 残りかす（check-leftovers.mjs の関門・CODE-04 の数え方）。小さな repo を作って、見つける物と見つけない物を見る
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { findLeftovers, leftoversValue, topKeys, LEFTOVERS_BASELINE } from './leftovers.mjs'

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'left-'))
  const put = (p, t) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), t) }
  put('app/package.json', '{}'); put('worker/package.json', '{}')
  for (const [p, t] of Object.entries(files)) put(p, t)
  return root
}
const names = (xs) => xs.map((x) => x.name).sort()

test('vi.mock の工場の一番外の名前だけを読む（広げ・default・getter の get は名前にしない）', () => {
  assert.deepEqual(topKeys("...await orig(), a: vi.fn(() => ({ x: 1 })), get b() { return 1 }, c, default: 1, async d() {}"), ['a', 'b', 'c', 'd'])
})

test('関門: 古いモック・テストだけが読むファイル・どこにも出てこない export を見つける', () => {
  const root = repo({
    'app/src/main.ts': "import { used } from './lib'\nused()",
    'app/src/lib.ts': 'export function used() {}\nexport function gone() {}\nexport const kept = 1\nconsole.log(kept)',
    'app/src/old.vue': '<script setup lang="ts"></script>',
    'app/src/lib.test.js': "import Old from './old.vue'\nvi.mock('./lib.js', () => ({ used: vi.fn(), removed: vi.fn(), ...{} }))",
    'app/src/workers/w.ts': 'export {}',
    'app/src/client.ts': "new Worker(new URL('./workers/w.ts', import.meta.url))\nexport const client = 1",
    'app/src/uses-client.ts': "import { client } from './client'\nexport const x = client",
  })
  const f = findLeftovers(root)
  assert.deepEqual(f.staleMocks.map((x) => x.name), ['removed'])
  assert.deepEqual(f.orphanFiles.map((x) => [x.file, x.why]), [['app/src/old.vue', 'テストだけが読む'], ['app/src/uses-client.ts', 'どこからも読まれない']])
  assert.deepEqual(names(f.deadExports), ['gone', 'x'])
})

test('数える: テストだけが使う export（テストと書いた試験の口と _ は除く）・重複・使われない CSS・docs の古い名前', () => {
  const dup = Array.from({ length: 9 }, (_, i) => `  color${i}: red;`).join('\n')
  const root = repo({
    'app/src/main.ts': "import { a } from './a'\nimport { b } from './b'\na(); b()",
    'app/src/a.ts': `export function a() {}\nexport function onlyTest() {}\n/** テストが中を見る */\nexport function hook() {}\nexport function _reset() {}\nconst s = \`\n${dup}\n\``,
    'app/src/b.ts': `export function b() {}\nconst t = \`\n${dup}\n\``,
    'app/src/a.test.js': 'onlyTest(); hook(); _reset()',
    'app/src/V.vue': '<template><div :class="[`g${n}`, \'on\']"><transition name="fade"></transition></div></template>\n<style scoped>\n.on { } .g1 { } .fade-enter-active { } .old { } .lucide-x { }\n</style>',
    'docs/spec.md': '---\nstatus: 現行\n---\n`a` と `onlyTest` と `goneName` と `_oldHook`',
  })
  const f = findLeftovers(root)
  assert.deepEqual(names(f.testOnlyExports), ['onlyTest'])
  assert.equal(f.dupBlocks.length, 1)
  assert.deepEqual(names(f.unusedCss), ['.old'])
  assert.deepEqual(names(f.docNames), ['_oldHook', 'goneName'])
})

test('CODE-04: 種類ごとに基準値と比べ、悪い方の増加率。基準値が無ければ error', () => {
  const root = repo({ 'app/src/main.ts': '', 'app/src/V.vue': '<style scoped>\n.a { } .b { }\n</style>' })
  assert.equal(leftoversValue(root).status, 'error')
  mkdirSync(join(root, 'quality'), { recursive: true })
  writeFileSync(join(root, LEFTOVERS_BASELINE), JSON.stringify({ testOnlyExports: 0, dupBlocks: 0, unusedCss: 1, docNames: 0 }))
  assert.deepEqual([leftoversValue(root).value.v, leftoversValue(root).value.unusedCss], [100, 2])
  writeFileSync(join(root, LEFTOVERS_BASELINE), JSON.stringify({ testOnlyExports: 0, dupBlocks: 0, unusedCss: 2, docNames: 0 }))
  assert.equal(leftoversValue(root).value.v, 0)
})
