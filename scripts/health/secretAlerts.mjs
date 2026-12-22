// 品質の測定: SEC-09.alerts（GitHub secret scanning の開いた alert）。Actions の token では読めないので、読み取りだけの鍵で読む。
//   node scripts/health/secretAlerts.mjs > <file>   … 鍵 SECRET_SCAN_READ_TOKEN（fine-grained・このリポジトリだけ・Secret scanning alerts: Read-only）
// 鍵は quality-measure の別の step にだけ渡す（Measure は依存の多い検査を走らせるので渡さない）。
// file に残すのは件数・alert の番号・種類（secret_type）だけ。秘密の値・場所は読まない・書かない（公開の issue と R2 に出るため）
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const API = process.env.GITHUB_API_URL || 'https://api.github.com'

// 開いた alert → 番号と種類だけ（同じ番号は1件）
export function summarizeAlerts(alerts) {
  const nums = [...new Set(alerts.map((a) => a.number))].sort((a, b) => a - b)
  const types = {}
  for (const a of alerts) types[a.secret_type ?? 'unknown'] = (types[a.secret_type ?? 'unknown'] ?? 0) + 1
  return { n: nums.length, alerts: nums, types: Object.fromEntries(Object.entries(types).sort()) }
}

export async function readSecretAlerts({ token = process.env.SECRET_SCAN_READ_TOKEN, repo = process.env.GITHUB_REPOSITORY, fetchImpl = fetch } = {}) {
  if (!token) return { ok: false, why: '鍵 SECRET_SCAN_READ_TOKEN が無い' }
  if (!repo) return { ok: false, why: 'リポジトリ（GITHUB_REPOSITORY）が分からない' }
  const alerts = []
  for (let page = 1; page <= 5; page++) {
    const res = await fetchImpl(`${API}/repos/${repo}/secret-scanning/alerts?state=open&per_page=100&page=${page}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'user-agent': 'pantops-quality-measure' },
    })
    if (res.status === 404) return { ok: false, why: 'secret scanning が無効か、鍵がこのリポジトリを読めない（404）' }
    if (res.status === 401 || res.status === 403) return { ok: false, why: `鍵で読めなかった（${res.status}。期限切れ・権限の不足）` }
    if (!res.ok) return { ok: false, why: `読めなかった（${res.status}）` }
    const got = await res.json()
    if (!Array.isArray(got)) return { ok: false, why: '応答の形が違う' }
    alerts.push(...got)
    if (got.length < 100) break
  }
  return { ok: true, at: new Date().toISOString(), ...summarizeAlerts(alerts) }
}

// 採点: 前の step が書いた file。無い・読めなかったら error（unknown。0件と読まない）
export function secretAlertsEvidence({ file = process.env.SECRET_ALERTS_FILE } = {}) {
  let got
  try { got = JSON.parse(readFileSync(file, 'utf8')) } catch { return { status: 'error', value: { why: 'secret scanning の要約が無い（SECRET_ALERTS_FILE）' } } }
  if (!got.ok) return { status: 'error', value: { why: got.why } }
  const { ok, at, ...rest } = got
  return { provenance: 'read', value: { pass: rest.n === 0, ...rest, read_at: at } }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  readSecretAlerts().then((r) => console.log(JSON.stringify(r)), (e) => console.log(JSON.stringify({ ok: false, why: String(e.message ?? e).slice(0, 160) })))
}
