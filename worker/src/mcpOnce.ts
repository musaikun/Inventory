// MCP で業務を足す道具の二重登録を防ぐ（docs/mcp-server.md §2f・User 2026-12-24）。
// AI のアプリは返事が届かないと同じ呼び出しを送り直す。中身から ID を決め、同じ中身のものがまだあれば、それを返して足さない。
// 済んだ・消した・人が別の内容に直したものは「まだある」に数えず、次の番号の ID で新しく足す（人が消したものを戻さない）。
import { _list, _obj } from './mcpToolKit.js'
import type { ToolCtx } from './mcpToolKit.js'

/** 同じ中身を足せる回数。使い切ったら毎回新しい ID にする（足せなくはしない） */
const TRIES = 20

/** 中身から決まる ID の候補（同じ鍵・同じ中身なら、いつ送っても同じ並び）。項目の id は毎回変わるので見ない */
async function _ids(c: ToolCtx, prefix: string, content: unknown): Promise<string[]> {
  const src = JSON.stringify([c.key.id, prefix, content], (k, v: unknown) => (k === 'id' ? undefined : v))
  return Promise.all(Array.from({ length: TRIES }, async (_, n) => {
    const buf = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${n}|${src}`)))
    return prefix + [...buf.slice(0, 10)].map(b => b.toString(16).padStart(2, '0')).join('')
  }))
}

/** 書く ID と、同じ中身でまだあるもの（had。あれば足さない）。table は呼ぶ側が決めた名前だけ */
export async function onceOnly<R extends { id: string }>(
  c: ToolCtx, table: 'tasks' | 'checklists' | 'task_templates', prefix: string, content: unknown, still: (row: R) => boolean,
): Promise<{ id: string, had: R | null }> {
  const ids = await _ids(c, prefix, content)
  const rows = (await c.env.DB.prepare(`SELECT * FROM ${table} WHERE shop_code = ? AND id IN (${ids.map(() => '?').join(',')})`)
    .bind(c.key.shopCode, ...ids).all<R>()).results ?? []
  const had = rows.find(still)
  if (had) return { id: had.id, had }
  const used = new Set(rows.map(r => r.id))
  return { id: ids.find(id => !used.has(id)) ?? prefix + crypto.randomUUID().replace(/-/g, '').slice(0, 20), had: null }
}

/** 項目・子タスクの id も、足すものの ID から決める（同時に2回届いても同じ形になる） */
export const partsOf = (prefix: 'i_' | 's_', id: string, parts: unknown): Record<string, unknown>[] =>
  _list(parts).map((p, i) => ({ ..._obj(p), id: `${prefix}${id.slice(-10)}${i}` }))

/** もうあったときに AI へ返す言葉 */
export const ALREADY = '同じ中身のものがもうあるので、二重には足していない（送り直しなら、これで済んでいる）。別のものとして足すなら、利用者に確かめて名前などを変える。'
