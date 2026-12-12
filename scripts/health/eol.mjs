// 品質の測定: 保守の終わった実行環境が無い（SUPP-08）。upstream-watch（OPS-002）と同じ対象を見る:
// CI の node-version と scripts/upstream-watch.json の extraNodeCycles（endoflife.date の保守終了）と、人が書いた期限（deadlines）。
// 期限まで近いものの知らせは upstream-watch が出す。ここは「過ぎたもの」だけを数える
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const EOL_URL = 'https://endoflife.date/api/nodejs.json'

/** CI の workflow の node-version と extraNodeCycles（upstream-watch も使う） */
export function nodeCycles(root, extra = []) {
  const cycles = new Set(extra.map(String))
  for (const f of readdirSync(join(root, '.github/workflows'))) {
    const text = readFileSync(join(root, '.github/workflows', f), 'utf8')
    for (const m of text.matchAll(/node-version:\s*['"]?(\d+)/g)) cycles.add(m[1])
  }
  return [...cycles].sort()
}

/** { pass, past: [名前], unknown: [名前], checked } … table は endoflife.date の nodejs の表 */
export function eolResult(root, table, now = Date.now()) {
  const cfg = JSON.parse(readFileSync(join(root, 'scripts/upstream-watch.json'), 'utf8'))
  const past = [], unknown = []
  const cycles = nodeCycles(root, cfg.extraNodeCycles ?? [])
  for (const c of cycles) {
    const row = table.find((r) => String(r.cycle) === c)
    if (!row || typeof row.eol !== 'string') unknown.push(`node ${c}`)
    else if (Date.parse(row.eol) <= now) past.push(`node ${c}（${row.eol}）`)
  }
  for (const d of cfg.deadlines ?? []) if (Date.parse(d.date) <= now) past.push(`${d.key}（${d.date}）`)
  return { pass: past.length === 0 && unknown.length === 0, past, unknown, checked: cycles.length + (cfg.deadlines ?? []).length }
}

// collect-repo は同期なので、別の process で表を取りに行って JSON を1行出す
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const res = await fetch(EOL_URL, { headers: { 'user-agent': 'pantops-quality-measure' } })
    if (!res.ok) throw new Error(`${res.status} ${EOL_URL}`)
    console.log(JSON.stringify({ value: eolResult(process.cwd(), await res.json()) }))
  } catch (e) { console.log(JSON.stringify({ status: 'error', value: { why: String(e.message ?? e).slice(0, 160) } })) }
}
