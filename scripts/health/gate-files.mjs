// 関門を定義するファイル（CICD-01 ②・G-CHG-1・D-072）。検知器（gate-watch.mjs）と採点の集め方（collect-github.mjs）が同じ一覧を使う。
// 関門の workflow・呼ぶ scripts（採点・検知器そのものを含む）・基準と許可の一覧・E2E の設定と core・lint とテストの設定・package.json の scripts の欄
import { run } from './collect-repo.mjs'

const DIRS = ['.github/workflows/', 'scripts/', 'quality/', 'e2e/scripts/', 'e2e/tests/core/']
const FILES = ['e2e/tests/smoke.spec.js', '.nvmrc', '.gitleaksignore', 'shared/bugPatterns.mjs']
const CONFIG = /(^|\/)(eslint|vitest|playwright[\w.]*)\.config\.[cm]?js$/
export const PACKAGE_FILES = ['app/package.json', 'worker/package.json', 'e2e/package.json'] // version は毎回変わるので scripts の欄だけ見る

export const isGateFile = (p) => DIRS.some((d) => p.startsWith(d)) || FILES.includes(p) || CONFIG.test(p)

const git = (root, args) => {
  const r = run('git', args, root)
  if (r.code !== 0) throw new Error(`git ${args[0]}: ${r.out.trim().split('\n').pop()}`)
  return r.stdout
}
const scriptsAt = (root, sha, p) => {
  const r = run('git', ['show', `${sha}:${p}`], root)
  if (r.code !== 0) return null
  try { return JSON.stringify(JSON.parse(r.stdout).scripts ?? {}) } catch { return null }
}

// commit ごとの関門のファイルの変更（新しい順）。{ sha, time（commit の時刻）, files }
export function gateChanges(root, { since }) {
  const out = git(root, ['log', `--since=${since}`, '--no-merges', '--format=@%H %cI', '--name-only'])
  const commits = []
  for (const line of out.split('\n')) {
    if (line.startsWith('@')) { const [sha, time] = line.slice(1).split(' '); commits.push({ sha, time, all: [] }) }
    else if (line.trim() && commits.length) commits.at(-1).all.push(line.trim())
  }
  return commits.map(({ sha, time, all }) => {
    const files = all.filter(isGateFile)
    for (const p of all.filter((f) => PACKAGE_FILES.includes(f))) {
      if (scriptsAt(root, sha, p) !== scriptsAt(root, `${sha}^`, p)) files.push(`${p}（scripts）`)
    }
    return { sha, time, files }
  }).filter((c) => c.files.length)
}
