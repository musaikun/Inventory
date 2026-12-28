// 品質の測定: Obsidian への同期が届いている（KM-06）。
// 1) Docs to Obsidian の最後の実行が成功、2) その実行が、同期の対象（workflow の paths）を最後に変えた develop の commit を含む、
// 3) バケットの STATUS.md の見出し（`# 状況 — vX（<sha> <日付>）`）の sha がその実行の commit と同じ。
// 2) の「最後に変えた commit」は1時間より前のものに限る（測定と同期は同じ push で同時に走るので、走っている最中の変更で落とさない）。
// 3) は quality-measure.yml がバケットから読んだ STATUS.md の先頭（OBSIDIAN_STATUS_FILE）を見る。鍵が無ければ測れない
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const WF = '.github/workflows/docs-to-obsidian.yml'

/** workflow の on.push.paths（`- 'docs/**'` の並び）を git の pathspec に */
export function watchedPaths(yml) {
  const block = yml.match(/\n {4}paths:\n((?: {6}- .+\n)+)/)?.[1] ?? ''
  return [...block.matchAll(/- '([^']+)'/g)].map((m) => m[1].replace(/\/\*\*$/, ''))
}

export const GRACE_MS = 3600000
export function obsidianEvidence({ repo, api, root, now = new Date().toISOString(), statusFile = process.env.OBSIDIAN_STATUS_FILE, git = (a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim() }) {
  const last = (api(`repos/${repo}/actions/workflows/docs-to-obsidian.yml/runs?branch=develop&status=completed&per_page=1`).workflow_runs ?? [])[0]
  if (!last) return { status: 'error', value: { why: 'Docs to Obsidian の実行が無い' } }
  const paths = watchedPaths(readFileSync(join(root, WF), 'utf8'))
  const want = git(['log', '-1', '--format=%H', `--before=${new Date(Date.parse(now) - GRACE_MS).toISOString()}`, 'HEAD', '--', ...paths])
  if (!want) return { status: 'error', value: { why: '1時間より前の docs の変更が無い' } }
  let covered = false
  try { git(['merge-base', '--is-ancestor', want, last.head_sha]); covered = true } catch { covered = false }
  if (!statusFile || !existsSync(statusFile)) return { status: 'error', value: { why: 'バケットの STATUS.md を読めない（R2 の鍵が無い・quality-measure の外）' } }
  // 先頭に文書のプロパティ（--- … ---）が付くので、1行目ではなく「# 状況」の行を読む
  const line = readFileSync(statusFile, 'utf8').split('\n').find((l) => l.startsWith('# 状況')) ?? ''
  if (!line.trim()) return { status: 'error', value: { why: 'バケットの STATUS.md に「# 状況」の行が無い（読めなかった）' } }
  const bucketSha = line.match(/（([0-9a-f]{7,40})\s/)?.[1] ?? null
  const matches = !!bucketSha && last.head_sha.startsWith(bucketSha)
  const value = { pass: last.conclusion === 'success' && covered && matches, conclusion: last.conclusion, run: last.head_sha.slice(0, 8), latest_change: want.slice(0, 8), covered, bucket: bucketSha, run_id: last.id }
  return { value, run_id: last.id }
}
