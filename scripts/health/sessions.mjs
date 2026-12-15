// 品質の測定: 作業記録から根拠の command と結果が追える（HARN-04）。直近30日の docs/quality-foundation/sessions/ を読む。
// そろう = 対象 commit（本文の SHA か、その記録を足した commit が git で引ける）・command（`node …` などの形か、
//   test:gate・check-*.mjs・vitest など関門の command の名前）・結果（検証の行に件数・passed・OK・落ちた など）
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const DIR = 'docs/quality-foundation/sessions'
const DAYS = 30
const CMD = /`[^`\n]*\b(npm|npx|node|vitest|playwright|wrangler|git|gh)\b[^`\n]*`|\b(vitest|playwright|eslint|test:gate|test:core|test:ui|test:split|npm test|npm run [\w:-]+|check-[a-z-]+(\.mjs)?|status\.mjs|run\.mjs)\b/
const RESULT = /\d+\s*(件|passed|pass|failed|fail|files?)|\bOK\b|\bpass\b|緑|green|成功|通った|通る|落ち|赤/i
const SHA = /\b[0-9a-f]{7,40}\b/

export function judge(text, hasCommit) {
  const verify = text.split('\n').filter((l) => /検証|確か|verify|テスト|test/i.test(l)).join('\n')
  return { commit: hasCommit || SHA.test(text), command: CMD.test(text), result: RESULT.test(verify) }
}

/** HARN-04.weekly: { num, den, lacking: [{ file, missing: [...] }] } */
export function sessionRecords(root, now = Date.now()) {
  const since = new Date(now - DAYS * 86400e3).toISOString().slice(0, 10)
  const files = readdirSync(join(root, DIR)).filter((f) => /^\d{4}-\d{2}-\d{2}-\d{4}-.+\.md$/.test(f) && f.slice(0, 10) >= since)
  let added = new Set()
  try {
    const out = execFileSync('git', ['log', '--diff-filter=A', '--name-only', '--format=', `--since=${since}`, '--', DIR], { cwd: root, encoding: 'utf8', maxBuffer: 16 << 20 })
    added = new Set(out.split('\n').map((l) => l.trim().split('/').pop()).filter(Boolean))
  } catch { /* git が無い・浅い clone: 本文の SHA だけで見る */ }
  const lacking = []
  let num = 0
  for (const f of files) {
    const j = judge(readFileSync(join(root, DIR, f), 'utf8'), added.has(f))
    const missing = Object.keys(j).filter((k) => !j[k])
    if (missing.length) lacking.push({ file: f, missing }); else num++
  }
  return { num, den: files.length, lacking }
}
