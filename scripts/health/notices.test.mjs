import { test } from 'node:test'
import assert from 'node:assert/strict'
import { opsBacklog, taskRows } from './notices.mjs'

test('task-list の行だけを読む（凡例・見出しは読まない）', () => {
  const md = ['- 状態: `未着手` / `レビュー待ち`', '| ID | 優先 | 状態 | 担当 | 内容 |', '|---|---|---|---|---|', '| UI-003 | P1 | レビュー待ち | Codex | x |', '| HEALTH-001 | P1 | 進行中 | Claude Code | y |'].join('\n')
  assert.deepEqual(taskRows(md).map((r) => [r.id, r.state, r.line]), [['UI-003', 'レビュー待ち', 4], ['HEALTH-001', '進行中', 5]])
})

test('OBS-04: 反応の無い「新しいエラー」の知らせの最長日数（リアクションか後の人のコメントで反応あり）', () => {
  const now = '2026-12-12T00:00:00Z'
  const bot = { type: 'Bot', login: 'github-actions[bot]' }
  const comments = [
    { body: '## 新しいエラー 1種類', created_at: '2026-12-02T00:00:00Z', user: bot, reactions: { total_count: 1 } },
    { body: '## 新しいエラー 2種類', created_at: '2026-12-05T00:00:00Z', user: bot, reactions: { total_count: 0 } },
    { body: '## 新しいエラー 1種類', created_at: '2026-12-09T00:00:00Z', user: bot, reactions: { total_count: 0 } },
  ]
  const api = (p) => (p.includes('/comments') ? comments : [{ number: 13 }])
  assert.deepEqual(opsBacklog({ repo: 'o/r', api, now }), { v: 7, unanswered: 2, issues: 1 })
  comments.push({ body: '見た', created_at: '2026-12-10T00:00:00Z', user: { type: 'User', login: 'owner' } })
  assert.deepEqual(opsBacklog({ repo: 'o/r', api, now }), { v: 0, unanswered: 0, issues: 1 })
})

test('AGENT-03: 四半期の評価の記録が無ければ次の期限だけ、あれば前回からの日数', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { quarterlyDue, ASSESSMENTS } = await import('./notices.mjs')
  const root = mkdtempSync(join(tmpdir(), 'q-'))
  assert.deepEqual(quarterlyDue(root, '2026-12-14T00:00:00Z'), { v: null, none: true, due: '2026-12-31' })
  mkdirSync(join(root, ASSESSMENTS), { recursive: true })
  writeFileSync(join(root, ASSESSMENTS, '2027-Q1.md'), '---\nsummary: x\nstatus: 記録\nassessed_at: 2027-03-20\nassessor: Codex\n---\n')
  assert.deepEqual(quarterlyDue(root, '2027-04-01T00:00:00Z'), { v: 12, last: '2027-Q1.md', assessor: 'Codex', due: '2027-06-30' })
})
