// TS の割合（ARCH-05・scripts/health/tsRatio.mjs）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { isTs, tsRatio } from './tsRatio.mjs'

const repo = (files) => {
  const root = mkdtempSync(join(tmpdir(), 'tsr-'))
  for (const [p, t] of Object.entries(files)) { mkdirSync(join(root, dirname(p)), { recursive: true }); writeFileSync(join(root, p), t) }
  return root
}

test('.ts と <script lang="ts"> の .vue を TS と数える', () => {
  assert.ok(isTs('a.ts', null))
  assert.ok(isTs('A.vue', '<template/>\n<script setup lang="ts">\n</script>'))
  assert.ok(!isTs('A.vue', '<script setup>\n</script>'))
  assert.ok(!isTs('a.js', null))
})

test('範囲ごとに数え、テスト・テストの部品・型の宣言・生成した型・設定は外す', () => {
  const root = repo({
    'app/src/a.ts': '', 'app/src/b.js': '', 'app/src/C.vue': '<script setup lang="ts"></script>', 'app/src/D.vue': '<script setup></script>',
    'app/src/a.test.ts': '', 'app/src/test-stubs/x.js': '', 'app/src/workers/w.js': '',
    'worker/src/index.js': '', 'worker/src/x.test.js': '', 'worker/worker-configuration.d.ts': '',
    'shared/itemId.ts': '', 'shared/dateKey.js': '', 'shared/eslint.config.mjs': '', 'shared/types.d.ts': '',
  })
  const r = tsRatio(root)
  assert.deepEqual(r.app, { ts: 2, total: 5, ratio: 0.4 })
  assert.deepEqual(r.worker, { ts: 0, total: 1, ratio: 0 })
  assert.deepEqual(r.shared, { ts: 1, total: 2, ratio: 0.5 })
  assert.equal(r.ts, 3)
  assert.equal(r.total, 8)
  assert.equal(r.v, 0.375)
})

test('ファイルが無い範囲は割合を null にする（0% と取り違えない）', () => {
  const r = tsRatio(repo({ 'app/src/a.ts': '' }))
  assert.equal(r.worker.ratio, null)
  assert.equal(r.v, 1)
})
