import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { obsidianEvidence, watchedPaths } from './obsidian.mjs'

test('workflow の paths を読む', () => {
  const p = watchedPaths("on:\n  push:\n    branches:\n      - develop\n    paths:\n      - 'docs/**'\n      - 'AGENTS.md'\n  workflow_dispatch:\n")
  assert.deepEqual(p, ['docs', 'AGENTS.md'])
})

const statusFile = (line) => { const d = mkdtempSync(join(tmpdir(), 'obs-')); writeFileSync(join(d, 's.md'), line + '\n'); return join(d, 's.md') }
const run = { id: 7, head_sha: 'abcdef1234567890', conclusion: 'success' }
const api = (r) => () => ({ workflow_runs: [r] })
const git = (ancestor) => (a) => { if (a[0] === 'merge-base' && !ancestor) throw new Error('no'); return 'feedbeef00' }

test('成功・最後の変更を含む・バケットの sha が同じなら pass', () => {
  const r = obsidianEvidence({ repo: 'o/r', api: api(run), root: process.cwd(), statusFile: statusFile('# 状況 — v1（abcdef1 2026-12-12）'), git: git(true) })
  assert.equal(r.value.pass, true)
})

test('バケットが古い・最後の変更を含まない・失敗なら fail。バケットを読めなければ測れない', () => {
  const base = { repo: 'o/r', root: process.cwd(), git: git(true) }
  assert.equal(obsidianEvidence({ ...base, api: api(run), statusFile: statusFile('# 状況 — v1（1234567 2026-12-11）') }).value.pass, false)
  assert.equal(obsidianEvidence({ ...base, api: api(run), git: git(false), statusFile: statusFile('# 状況 — v1（abcdef1 2026-12-12）') }).value.pass, false)
  assert.equal(obsidianEvidence({ ...base, api: api({ ...run, conclusion: 'failure' }), statusFile: statusFile('# 状況 — v1（abcdef1 x）') }).value.pass, false)
  assert.equal(obsidianEvidence({ ...base, api: api(run), statusFile: undefined }).status, 'error')
  // 本物の STATUS.md は先頭に文書のプロパティが付く。見出しの行を読む
  assert.equal(obsidianEvidence({ ...base, api: api(run), statusFile: statusFile('---\nsummary: x\nstatus: 生成\n---\n\n# 状況 — v1（abcdef1 2026-12-12）') }).value.pass, true)
})

test('KM-06: 最後の docs の変更は1時間より前のものを見る（同じ push で走っている同期で落とさない）', () => {
  const seen = []
  const git = (a) => { seen.push(a); return a[0] === 'log' ? 'feedbeef00' : '' }
  const api = () => ({ workflow_runs: [{ id: 1, head_sha: 'abcdef1234', conclusion: 'success' }] })
  obsidianEvidence({ repo: 'o/r', api, root: process.cwd(), now: '2026-12-14T03:00:00.000Z', statusFile: '/nonexistent', git })
  assert.ok(seen.find((a) => a[0] === 'log').includes('--before=2026-12-14T02:00:00.000Z'))
  const none = obsidianEvidence({ repo: 'o/r', api, root: process.cwd(), now: '2026-12-14T03:00:00.000Z', git: () => '' })
  assert.equal(none.status, 'error')
})
