// 品質の測定: 本番を外から読むだけの証拠（HEALTH-001 Phase 4）。公開の URL に GET・OPTIONS を送るだけで、鍵も書き込みも無い。
//   SEC-06 本番の画面のセキュリティヘッダ・SEC-07 許可外の origin に CORS を返さない・OBS-05 規約・privacy・サポートが200
// 宛先は scripts/health-check.sh と同じ（env で差し替えられる）
import { evidence } from './collect-repo.mjs'

export const PROD = {
  app: process.env.PROD_ORIGIN || 'https://develop.inventory-app-c40.pages.dev',
  worker: process.env.PROD_WORKER || 'https://inventory-sync.yuya-takaki.workers.dev',
  stranger: 'https://not-allowed.example.com',
}
const LEGAL = ['privacy.html', 'terms.html', 'support.html']
const TIMEOUT_MS = 20_000

// CSP の指示を名前 → 値の Map に
const cspDirectives = (csp) => new Map(csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const [k, ...v] = d.split(/\s+/); return [k.toLowerCase(), v] }))

// SEC-06: ヘッダの集まり（小文字の名前）→ 足りないもの
export function headerFindings(h) {
  const missing = []
  const csp = h['content-security-policy']
  if (!csp) missing.push('content-security-policy')
  else {
    const d = cspDirectives(csp)
    if (!d.has('frame-ancestors')) missing.push('csp:frame-ancestors')
    // 'wasm-unsafe-eval' は別物（WebAssembly だけ）。'unsafe-eval' の語そのものを探す
    if ([...d.values()].some((v) => v.includes("'unsafe-eval'"))) missing.push("csp:no-'unsafe-eval'")
  }
  if (!/max-age=\d+/.test(h['strict-transport-security'] ?? '') || /max-age=0\b/.test(h['strict-transport-security'])) missing.push('strict-transport-security')
  if ((h['x-content-type-options'] ?? '').toLowerCase() !== 'nosniff') missing.push('x-content-type-options')
  if (!h['referrer-policy']) missing.push('referrer-policy')
  return missing
}

const lower = (headers) => Object.fromEntries([...headers.entries()].map(([k, v]) => [k.toLowerCase(), v]))

export async function collectProd({ sha, now, fetchFn = fetch, target = PROD }) {
  const out = [], collected = []
  const get = (url, init = {}) => fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': 'pantops-quality-measure', ...(init.headers ?? {}) } })
  const add = async (part, f) => {
    collected.push(part)
    try {
      out.push(evidence(part, await f(), { sha, now, provenance: 'run' }))
    } catch (e) {
      out.push(evidence(part, { why: String(e.message ?? e).slice(0, 200) }, { sha, now, status: 'error' }))
    }
  }

  await add('SEC-06.daily', async () => {
    const res = await get(`${target.app}/`)
    if (!res.ok) throw new Error(`画面が ${res.status}`)
    const missing = headerFindings(lower(res.headers))
    return { pass: missing.length === 0, missing }
  })

  // SEC-07: 許可外の origin の preflight に許可のヘッダが付かないこと。許可した画面の origin に返ることも見る（壊れて誰にも返さないのを合格にしない）
  await add('SEC-07.daily', async () => {
    const pre = (origin) => get(`${target.worker}/auth/login`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' } })
    const [bad, good] = await Promise.all([pre(target.stranger), pre(target.app)])
    const leaked = bad.headers.get('access-control-allow-origin')
    const allowed = good.headers.get('access-control-allow-origin') === target.app
    if (!allowed) throw new Error(`許可した画面の origin にも CORS が返らない（${good.status}）。Worker が落ちている可能性`)
    return { pass: !leaked, leaked: !!leaked }
  })

  // OBS-05: 転送（.html → 拡張子なし）は辿り、同じ origin の 200 で終わること
  await add('OBS-05.daily', async () => {
    const rows = await Promise.all(LEGAL.map(async (p) => {
      const res = await get(`${target.app}/${p}`)
      return { page: p, status: res.status, ok: res.status === 200 && new URL(res.url).origin === new URL(target.app).origin }
    }))
    return { pass: rows.every((r) => r.ok), failed: rows.filter((r) => !r.ok).map((r) => `${r.page}:${r.status}`) }
  })

  return { evidence: out, collected }
}
