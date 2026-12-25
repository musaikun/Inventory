// 消した業務の添付の片付け（UX-001・User 2026-12-25）。元に戻せる30日を過ぎてから消す。
// 添付のある業務だけを R2 の側から見るので、業務の表は id で引くだけ。店は24時間に分けて1日1回ずつ見る。
// 行が無いもの・消していないものの添付には触らない。自分のみの業務は消したときにすぐ消える（fileOwner.ts）
import { purgeFiles } from './fileOwner.js'
import { utcDateKey } from '../../shared/dateKey.js'
import { RESTORE_DAYS } from './taskWrite.js'

const STORES_MAX = 200
const DAY = 86400_000
// 置き場所と、そのうち消してから日がたった id を引く SQL。取り消した時刻（CURRENT_TIMESTAMP）と ISO の両方と比べられるよう、日付だけで比べる
const PLACES: readonly [string, string][] = [
  ['task-files', 'SELECT id FROM tasks WHERE shop_code = ? AND id IN (SELECT value FROM json_each(?)) AND deleted_at < ?'],
  ['routine-files', 'SELECT id FROM checklists WHERE shop_code = ? AND id IN (SELECT value FROM json_each(?)) AND deleted_at < ?'],
  ['group-files', 'SELECT DISTINCT id FROM group_tasks WHERE shop_code = ? AND id IN (SELECT value FROM json_each(?)) AND cancelled_at < ?'],
]

async function cleanPlace(env: Pick<Env, 'DB' | 'IMAGES'>, prefix: string, sql: string, code: string, before: string): Promise<number> {
  const ids: string[] = []
  let cursor: string | undefined
  do {
    const page = await env.IMAGES.list({ prefix, delimiter: '/', cursor })
    ids.push(...page.delimitedPrefixes.map(p => p.slice(prefix.length, -1)))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  if (!ids.length) return 0
  const { results } = await env.DB.prepare(sql).bind(code, JSON.stringify(ids), before).all<{ id: string }>()
  for (const r of results) await purgeFiles(env.IMAGES, `${prefix}${r.id}/`)
  return results.length
}

export async function cleanupTaskFiles(env: Pick<Env, 'DB' | 'IMAGES'>, nowMs: number = Date.now()): Promise<number> {
  if (!env.IMAGES) return 0
  const before = utcDateKey(nowMs - RESTORE_DAYS * DAY)
  const { results } = await env.DB.prepare('SELECT shop_code FROM stores WHERE rowid % 24 = ? AND deletion_pending_at IS NULL AND deleted_at IS NULL LIMIT ?')
    .bind(new Date(nowMs).getUTCHours(), STORES_MAX).all<{ shop_code: string }>()
  let removed = 0
  for (const { shop_code: code } of results) {
    for (const [place, sql] of PLACES) removed += await cleanPlace(env, `${code}/${place}/`, sql, code, before)
  }
  if (removed) console.log(JSON.stringify({ event: 'task-file-cleanup', removed }))
  return removed
}
