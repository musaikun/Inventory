// E2E の起動が想定外のフォルダを消さない（DX-01）。node --test e2e/scripts/clean-state.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./clean-state.sh', import.meta.url))
const e2e = fileURLToPath(new URL('..', import.meta.url))
const clean = (dir) => spawnSync('bash', [script, dir], { encoding: 'utf8' })
const withFile = (dir) => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'keep.txt'), 'x'); return dir }

test('e2e/ の外で、決まった名前でないフォルダは消さない', () => {
  const base = mkdtempSync(join(tmpdir(), 'dx01-'))
  for (const dir of [withFile(join(base, 'home')), base, '/', join(e2e, '..'), join(e2e, '.state', '..', '..')]) {
    const r = clean(dir)
    assert.equal(r.status, 2, `${dir}: ${r.stderr}`)
  }
  assert.ok(existsSync(join(base, 'home', 'keep.txt')))
  assert.equal(clean(e2e).status, 2) // e2e/ そのものも消さない
})

test('e2e/ の下と、名前が e2e-state で始まるフォルダは空にして作り直す', () => {
  const base = mkdtempSync(join(tmpdir(), 'dx01-'))
  for (const dir of [withFile(join(base, 'e2e-state-1')), withFile(join(e2e, '.state-dx01-test'))]) {
    assert.equal(clean(dir).status, 0)
    assert.deepEqual(readdirSync(dir), [])
  }
  spawnSync('rm', ['-rf', join(e2e, '.state-dx01-test')])
})
