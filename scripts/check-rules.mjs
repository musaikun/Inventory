// 決まり（AGENTS.md・docs/standards）のうち、lint やテストで見ていない機械で確かめられるものを見る関門（HARN-02・quality/must-rules.json）。
//   node scripts/check-rules.mjs … 破っていれば終了コード 1。数秒で終わる。ci.yml・develop-preview.yml の関門で回す
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isSourceFile } from './sourceFiles.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')
const files = (dir, keep, out = []) => {
  if (!existsSync(join(root, dir))) return out
  for (const n of readdirSync(join(root, dir))) {
    const p = `${dir}/${n}`
    if (n === 'node_modules') continue
    if (statSync(join(root, p)).isDirectory()) files(p, keep, out)
    else if (keep(p)) out.push(p)
  }
  return out
}
const bad = []
const fail = (id, msg) => bad.push(`  - ${id}: ${msg}`)

// A-version-lock: version は package.json と lockfile の2か所（先頭と packages[""]）で同じ（D-026）
{
  const v = JSON.parse(read('app/package.json')).version, lock = JSON.parse(read('app/package-lock.json'))
  if (lock.version !== v || lock.packages?.['']?.version !== v) fail('A-version-lock', `app の version ${v} と lockfile（${lock.version}・${lock.packages?.['']?.version}）が違う`)
}
// A-doc-props・A-no-last-updated: docs の先頭プロパティ（summary・status）と、本文に「最終更新:」を書かない（DOC-006。鮮度は reviewed だけ）
const DOC_SKIP = /^docs\/quality-foundation\/(sessions|tasks|decisions)\/|^docs\/research\//
for (const p of files('docs', (f) => f.endsWith('.md') && !DOC_SKIP.test(f))) {
  const t = read(p)
  const fm = t.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? ''
  if (!/^summary:\s*\S/m.test(fm) || !/^status:\s*\S/m.test(fm)) fail('A-doc-props', `${p} に先頭プロパティ summary・status が無い`)
  if (/^最終更新[:：]/m.test(t)) fail('A-no-last-updated', `${p} の本文に「最終更新:」（鮮度は reviewed だけに書く）`)
}
// A-no-model-id: commit に model の ID を書かない（AGENTS.md）。最後の commit（merge なら取り込んだ側も）を見る
try {
  const msgs = [execFileSync('git', ['log', '-1', '--format=%B'], { cwd: root, encoding: 'utf8' })]
  try { msgs.push(execFileSync('git', ['log', '-1', '--format=%B', 'HEAD^2'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) } catch { /* merge でない */ }
  if (msgs.some((m) => /\bclaude-(opus|sonnet|haiku|fable)-\d/i.test(m))) fail('A-no-model-id', '最後の commit の本文に model の ID がある')
} catch (e) { fail('A-no-model-id', `git log が読めない（${e.message.split('\n')[0]}）`) }
// W2・W8・D2: wrangler.toml の nodejs_compat・observability・新しい DO は SQLite（docs/standards/cloudflare.md）
{
  const t = read('worker/wrangler.toml')
  if (!/^compatibility_flags\s*=\s*\[[^\]]*"nodejs_compat"/m.test(t)) fail('W2', 'worker/wrangler.toml の compatibility_flags に nodejs_compat が無い')
  if (!/^\[observability\]\s*\nenabled\s*=\s*true/m.test(t)) fail('W8', 'worker/wrangler.toml の [observability] enabled = true が無い')
  if (/^\s*new_classes\s*=/m.test(t)) fail('D2', 'worker/wrangler.toml の DO の migration が new_classes（new_sqlite_classes にする）')
}
// Q5: 表の形を変えるのは migration だけ（リクエストの中で CREATE しない）
for (const p of files('worker/src', isSourceFile)) {
  if (/\bCREATE\s+(TABLE|INDEX|UNIQUE\s+INDEX|TRIGGER|VIEW)\b/i.test(read(p))) fail('Q5', `${p} に CREATE がある（worker/migrations/ に書く）`)
}
// T-no-fixed-wait: 関門の E2E（core・smoke）は画面・応答の状態で待つ。固定の waitForTimeout を使わない（docs/standards/testing.md）
for (const p of [...files('e2e/tests/core', (f) => f.endsWith('.js')), 'e2e/tests/smoke.spec.js']) {
  read(p).split('\n').forEach((l, i) => { if (/\.waitForTimeout\(/.test(l)) fail('T-no-fixed-wait', `${p}:${i + 1} の waitForTimeout`) })
}

if (bad.length) {
  console.error(`決まりの検査で NG（${bad.length}件・quality/must-rules.json）:\n${bad.join('\n')}`)
  process.exit(1)
}
console.log(`決まりの検査 OK（version・docs の先頭・commit・wrangler.toml・CREATE・E2E の待ち方）`)
