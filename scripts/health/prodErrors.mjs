// 品質の測定: OBS-02 重大な本番エラー（HEALTH-001）。
//   node scripts/health/prodErrors.mjs > <file>   … 本番の Worker の GET /ops/errors?days=7 を読み、要約だけを JSON で書く（鍵 OPS_READ_KEY）
// 採点（collect-github.mjs）は、その file と Ops report の最後の成功の時刻だけを読む（Measure の step に鍵を渡さない）。
//
// 重大の分け方（User が判断を任せた 2026-12-14。変えるときは docs/health-assessment.md も直す）:
//   1. 記録の封が合わない（kind ledger）… 記録の信頼性が崩れた。1回でも重大
//   2. サーバーの処理が投げた（source worker）… その要求は失敗している。1回でも重大
//   3. 画面の例外（error・rejection・vue）のうち、2店以上で起きた か 7日で20回以上 … 1台の端末の事情ではない
//   通信の失敗（kind api）は電波でも起きるので数えない（Ops report の一覧には出る）
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const BASE = process.env.OPS_BASE_URL || 'https://inventory-sync.yuya-takaki.workers.dev'
export const APP_KINDS = new Set(['error', 'rejection', 'vue'])
export const APP_MIN_COUNT = 20
export const APP_MIN_SHOPS = 2
const DAY = 86400000

export function seriousReason(r) {
  if (r.kind === 'ledger') return 'ledger'
  if (r.source === 'worker') return 'worker'
  if (APP_KINDS.has(r.kind) && ((r.shops ?? 0) >= APP_MIN_SHOPS || (r.n ?? 0) >= APP_MIN_COUNT)) return 'app_wide'
  return null
}

// 本番の要約から、重大なものの指紋と数だけを残す（文面・場所は残さない。公開の issue と R2 に出るため）
export function summarize(rows) {
  const serious = rows.map((r) => ({ r, why: seriousReason(r) })).filter((x) => x.why)
    .map(({ r, why }) => ({ fp: String(r.fingerprint ?? '').slice(0, 16), why, source: r.source, kind: r.kind, n: r.n ?? 0, shops: r.shops ?? 0 }))
  return { n: serious.length, requests: serious.reduce((a, s) => a + s.n, 0), kinds: rows.length, serious }
}

export async function readProd({ key = process.env.OPS_READ_KEY, base = BASE, fetchImpl = fetch } = {}) {
  if (!key) return { ok: false, why: '鍵 OPS_READ_KEY が無い' }
  const res = await fetchImpl(`${base}/ops/errors?days=7`, { headers: { 'X-Ops-Key': key, 'user-agent': 'pantops-quality-measure' } })
  if (res.status === 404) return { ok: false, why: '本番の Worker に鍵が入っていない（読む口が 404）' }
  if (!res.ok) return { ok: false, why: `読めなかった（${res.status}）` }
  return { ok: true, at: new Date().toISOString(), ...summarize((await res.json()).rows ?? []) }
}

// 採点: 読めた要約（file）と、Ops report の収集が2日以内に成功しているか。どちらかが欠けたら error（unknown。合格にしない）
export function prodErrorsEvidence({ repo, api, now, file = process.env.PROD_ERRORS_FILE }) {
  const runs = api(`repos/${repo}/actions/workflows/ops-report.yml/runs?status=success&per_page=1`).workflow_runs ?? []
  const last = runs[0]?.updated_at
  if (!last || Date.parse(now) - Date.parse(last) > 2 * DAY) return { status: 'error', value: { why: 'Ops report の収集が2日以内に成功していない', last_success: last ?? null } }
  let got
  try { got = JSON.parse(readFileSync(file, 'utf8')) } catch { return { status: 'error', value: { why: '本番のエラーの要約が無い（PROD_ERRORS_FILE）' } } }
  if (!got.ok) return { status: 'error', value: { why: got.why } }
  const { ok, ...value } = got
  return { provenance: 'run', value: { ...value, ops_report: last } }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  readProd().then((r) => console.log(JSON.stringify(r)), (e) => console.log(JSON.stringify({ ok: false, why: String(e.message ?? e).slice(0, 160) })))
}
