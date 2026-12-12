// 品質の測定: docs の外部リンク切れ（DOCS-05）。道具を足さず（lychee を入れない）、node の fetch で URL ごとに1回見る。
// 切れ = 404・410、または名前が引けない・つながらない（パスの無い URL はホストが応えれば ok）。401・403・429・5xx・時間切れは「確かでない」として数えず並べる。
// 見ないもの: 置き換える前提の例（<host>・example・localhost）と、ログインしないと開けない claude.ai（共有した作業の画面）
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const URL_RE = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'*+,;=%()]+/g
const SKIP = /[<{]|…|\bexample\.(com|org|net)\b|\/\/(localhost|127\.0\.0\.1)|\/\/claude\.ai\//

export function extractUrls(text) {
  const out = []
  for (let u of text.match(URL_RE) ?? []) {
    u = u.replace(/[.,;:!?'*]+$/, '')
    while (u.endsWith(')') && (u.match(/\(/g)?.length ?? 0) < (u.match(/\)/g)?.length ?? 0)) u = u.slice(0, -1)
    if (!SKIP.test(u)) out.push(u)
  }
  return out
}

export function docUrls(root) {
  const urls = new Map()   // url → 最初に見つけた文書
  const walk = (d) => {
    for (const n of readdirSync(join(root, d))) {
      const p = `${d}/${n}`
      if (statSync(join(root, p)).isDirectory()) walk(p)
      else if (p.endsWith('.md')) for (const u of extractUrls(readFileSync(join(root, p), 'utf8'))) if (!urls.has(u)) urls.set(u, p)
    }
  }
  walk('docs')
  for (const f of ['AGENTS.md', 'CLAUDE.md']) for (const u of extractUrls(readFileSync(join(root, f), 'utf8'))) if (!urls.has(u)) urls.set(u, f)
  return urls
}

/** 1つの URL: 'ok' ／ 'broken' ／ 'unsure'（理由） */
export async function probeUrl(url, fetchFn = fetch, timeoutMs = 10000) {
  const tryOnce = async (method) => {
    const ac = new AbortController()
    const t = setTimeout(() => ac.abort(), timeoutMs)
    try { return await fetchFn(url, { method, redirect: 'follow', signal: ac.signal, headers: { 'user-agent': 'pantops-docs-link-check' } }) } finally { clearTimeout(t) }
  }
  try {
    let res = await tryOnce('HEAD')
    if (res.status >= 400) res = await tryOnce('GET')   // HEAD を受けない先がある
    // パスの無い URL（https://host）はホストを指している。応えれば（4xx でも）ある
    if (new URL(url).pathname === '/' && res.status < 500) return { state: 'ok' }
    if (res.status === 404 || res.status === 410) return { state: 'broken', why: String(res.status) }
    if (res.status >= 400) return { state: 'unsure', why: String(res.status) }
    return { state: 'ok' }
  } catch (e) {
    const code = e.cause?.code ?? e.name
    if (code === 'ENOTFOUND' || code === 'ECONNREFUSED') return { state: 'broken', why: code }
    return { state: 'unsure', why: code }
  }
}

/** DOCS-05.monthly: { n: 切れ, checked, broken: [{ url, doc, why }], unsure: [...] } */
export async function checkExternalLinks(root, { fetchFn = fetch, concurrency = 8 } = {}) {
  const urls = [...docUrls(root)]
  const broken = [], unsure = []
  let i = 0
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (i < urls.length) {
      const [url, doc] = urls[i++]
      const r = await probeUrl(url, fetchFn)
      if (r.state === 'broken') broken.push({ url, doc, why: r.why })
      else if (r.state === 'unsure') unsure.push({ url, doc, why: r.why })
    }
  }))
  return { n: broken.length, checked: urls.length, broken, unsure }
}

// collect-repo は同期なので、別の process で回して JSON を1行出す
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify({ value: await checkExternalLinks(process.cwd()) }))
}
