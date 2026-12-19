// MCP の担当の人（docs/mcp-server.md）: AI がやることの担当を選ぶための、店の人の名前（User 2026-12-15）。
// 選べるのは、その店のオーナーと承認済みのスタッフだけ（担当を選ぶ画面と同じ・storeStaffRoutes の /staff/names）。
// AI には名前だけを見せ、ID はサーバーの中で引く。
import { OWNER_ID } from './ownerHandler.js'
import { foldName } from './mcpToolKit.js'
import type { StaffRow, StoreRow } from './d1Rows.js'

export interface Person { id: string, name: string, owner?: true }

/** 担当に選べる人（オーナーが先頭） */
export async function storePeople(db: D1Database, code: string): Promise<Person[]> {
  const rows = (await db.prepare("SELECT id, name FROM staff WHERE shop_code = ? AND status = 'active' ORDER BY created_at")
    .bind(code).all<Pick<StaffRow, 'id' | 'name'>>()).results ?? []
  const owner = await db.prepare('SELECT owner_name FROM stores WHERE shop_code = ?').bind(code).first<Pick<StoreRow, 'owner_name'>>()
  return [{ id: OWNER_ID, name: owner?.owner_name || 'オーナー', owner: true }, ...rows.map(r => ({ id: r.id, name: r.name }))]
}

/** 名前（ゆれを吸収）で担当の人を探す。そのままで無ければ、後ろの「さん」などを外して探す。見つからなければ null */
export function findPerson(people: Person[], name: string): Person | null {
  for (const n of [name, name.replace(/(さん|様|くん|ちゃん)$/u, '')]) {
    const want = foldName(n)
    const hit = want ? people.find(p => foldName(p.name) === want) : undefined
    if (hit) return hit
  }
  return null
}
