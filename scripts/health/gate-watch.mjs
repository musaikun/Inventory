// 関門の定義の変更を事後に知らせる検知器（CICD-01 ②・G-CHG-1・D-072）。.github/workflows/gate-watch.yml が回す。
//   node scripts/health/gate-watch.mjs          … 直近7日の develop で関門のファイルを変えた commit のうち、まだ issue に無いものをコメントで足す
//   node scripts/health/gate-watch.mjs --trial  … 試しの入力（架空の変更。develop に push しない）で通知まで届くかを確かめる（四半期に1回）
//   node scripts/health/gate-watch.mjs --dry    … GitHub に書かず、見つけたものを出すだけ
// issue は label `gate-change` の1本。GitHub の通知で人に届く。止めはしない（develop への push は止めない → D-072）
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gateChanges } from './gate-files.mjs'
import { gh } from './collect-github.mjs'

export const LABEL = 'gate-change'
export const TRIAL_MARK = '<!-- gate-watch-trial -->'
const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const repo = process.env.GITHUB_REPOSITORY ?? 'musaikun/Inventory'
const args = process.argv.slice(2)
const send = (method, path, data) => {
  const out = execFileSync('gh', ['api', '-X', method, path, '--input', '-'], { input: JSON.stringify(data), cwd: root }).toString()
  return out ? JSON.parse(out) : null
}

function issue() {
  const open = gh(`repos/${repo}/issues?labels=${LABEL}&state=open&per_page=10`).filter((i) => !i.pull_request)
  if (open[0]) return { issue: open[0], created: false }
  try { send('POST', `repos/${repo}/labels`, { name: LABEL, color: 'd93f0b', description: '関門の定義の変更（事後検知・CICD-01）' }) } catch { /* 既にある */ }
  const body = [
    '関門を定義するファイル（workflow・呼ぶ scripts・基準と許可の一覧・E2E の設定と core・lint とテストの設定・package.json の scripts）が develop で変わったら、ここにコメントが足される（`scripts/health/gate-watch.mjs`）。',
    '',
    '- 中身を見て、関門が弱まっていないか（テストを外す・基準を緩める・検査を飛ばす）を確かめる',
    '- 止めはしない（develop への push は止めない → D-072）。品質の測定が、変更から24時間以内にここへ届いたかを照らす（CICD-01.events）',
  ].join('\n')
  return { issue: send('POST', `repos/${repo}/issues`, { title: '関門の定義の変更（事後検知）', body, labels: [LABEL] }), created: true }
}
const comments = (n) => {
  const all = []
  for (let page = 1; page <= 20; page++) {
    const got = gh(`repos/${repo}/issues/${n}/comments?per_page=100&page=${page}`)
    all.push(...got)
    if (got.length < 100) break
  }
  return all
}

const dry = args.includes('--dry')
if (args.includes('--trial')) {
  if (dry) { console.log('試し（--dry）: 書かない'); process.exit(0) }
  const { issue: i } = issue()
  const c = send('POST', `repos/${repo}/issues/${i.number}/comments`, { body: `${TRIAL_MARK}\n**試しの入力**（${new Date().toISOString()}）: 架空の変更 \`.github/workflows/example.yml\` を知らせる。develop には push していない。この通知が届いたら検知器は動いている（CICD-01.trial）` })
  console.log(`試しの通知を書いた: ${c.html_url}`)
  process.exit(0)
}

if (dry) {
  for (const c of gateChanges(root, { since: '7 days ago' })) console.log(`${c.sha.slice(0, 8)} ${c.time} ${c.files.join(', ')}`)
  process.exit(0)
}
const { issue: i } = issue()
const seen = new Set(comments(i.number).flatMap((c) => c.body.match(/\b[0-9a-f]{40}\b/g) ?? []))
// 見る範囲は直近7日。ただし issue を作った日の前日より前は見ない（検知器が無かった時期の変更を後から並べない）
const DAY = 86400000
const since = new Date(Math.max(Date.parse(i.created_at) - DAY, Date.now() - 7 * DAY)).toISOString()
const found = gateChanges(root, { since }).filter((c) => !seen.has(c.sha))
if (!found.length) { console.log('関門の定義の変更: 新しいもの無し'); process.exit(0) }
const lines = found.slice(0, 50).map((c) => `- \`${c.sha}\`（${c.time}）: ${c.files.slice(0, 15).map((f) => `\`${f}\``).join('・')}${c.files.length > 15 ? ` ほか${c.files.length - 15}件` : ''}`)
send('POST', `repos/${repo}/issues/${i.number}/comments`, { body: [`**関門の定義が変わった**（${found.length}件）。関門が弱まっていないかを見る`, '', ...lines, found.length > 50 ? `ほか ${found.length - 50}件` : ''].join('\n') })
console.log(`関門の定義の変更: ${found.length}件をコメントに足した`)
