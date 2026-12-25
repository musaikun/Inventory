// 消した業務の添付は、元に戻せる30日を過ぎてから消す。消していないもの・行の無いもの・別の店には触らない
import { it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { cleanupTaskFiles } from '../src/taskFileCleanup.js'

const NOW = Date.parse('2027-02-10T00:30:00Z')
const ago = d => new Date(NOW - d * 86400_000).toISOString()
function bucketOf(keys) {
  const m = new Set(keys)
  return { m, async list({ prefix, delimiter }) {
    const hit = [...m].filter(k => k.startsWith(prefix))
    return { truncated: false, objects: delimiter ? [] : hit.map(key => ({ key })),
      delimitedPrefixes: delimiter ? [...new Set(hit.map(k => prefix + k.slice(prefix.length).split('/')[0] + '/'))] : [] }
  }, async delete(ks) { ks.forEach(k => m.delete(k)) } }
}
/** 1日ぶん（24回）回す */
async function day(env) { let n = 0; for (let h = 0; h < 24; h++) n += await cleanupTaskFiles(env, NOW + h * 3600_000); return n }

it('30日を過ぎた分だけ、共有・定期・全員完了とも消す', async () => {
  const h = createD1()
  for (const c of ['SHOPAA', 'SHOPBB']) h.seedStore(c)
  const task = h.sqlite.prepare("INSERT INTO tasks(id,shop_code,task_date,body,created_at,updated_at,deleted_at) VALUES (?,?,'2026-12-01','x','1','1',?)")
  task.run('old', 'SHOPAA', ago(32)); task.run('new', 'SHOPAA', ago(29)); task.run('live', 'SHOPAA', null); task.run('other', 'SHOPBB', ago(40))
  const cl = h.sqlite.prepare("INSERT INTO checklists(id,shop_code,name,items_json,repeat_mode,start_date,assign_mode,created_by_id,created_at,updated_at,deleted_at) VALUES (?,'SHOPAA','x','[]','daily','2026-12-01','anyone','a','1','1',?)")
  cl.run('c1', ago(32)); cl.run('c2', null)
  const g = h.sqlite.prepare("INSERT INTO group_tasks(shop_code,id,actor_id,creator,body,due_day,cancelled_at) VALUES ('SHOPAA',?,?,'c','x','2026-12-01',?)")
  for (const who of ['a', 'b']) { g.run('g1', who, '2027-01-08 10:00:00'); g.run('g2', who, '2027-01-12 10:00:00') }
  const keep = ['SHOPAA/task-files/new/u/f', 'SHOPAA/task-files/live/u/f', 'SHOPAA/task-files/unknown/u/f', 'SHOPAA/task-files/other/u/f',
    'SHOPAA/routine-files/c2/u/f', 'SHOPAA/group-files/g2/u/f', 'SHOPAA/img_t', 'SHOPAA/personal-files/a/old/u/f']
  const env = { DB: h.db, IMAGES: bucketOf([...keep, 'SHOPAA/task-files/old/u/f', 'SHOPAA/task-files/old/v/f', 'SHOPAA/routine-files/c1/u/f', 'SHOPAA/group-files/g1/u/f', 'SHOPBB/task-files/other/u/f']) }
  expect(await day(env)).toBe(4)
  expect([...env.IMAGES.m].sort()).toEqual([...keep].sort())
  expect(await day(env)).toBe(0)
})
