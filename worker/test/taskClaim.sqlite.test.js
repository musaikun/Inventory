import { it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { handleTaskUpsert,handleTasksGet } from '../src/taskStore.js'
import { changeClaim } from '../src/taskClaim.js'

const code = 'SHOPAA'
const actor = id => ({ id, name:id, ctx:{shopCode:code} })
const input = { claimTaskId:'t1', expectedAt:'2025-01-01T00:00:00.000Z', assignmentAction:'claim', byId:'fake' }
async function setup(extra={}) {
  const h=createD1()
  h.seedStore(code)
  await handleTaskUpsert(h.db,code,{id:'t1',date:'2026-12-01',text:'清掃',updatedAt:input.expectedAt,...extra})
  return h
}
it('同時の引き受けは1人だけ。本人だけが戻せる',async()=>{
  const h=await setup()
  const results=await Promise.all(['a','b'].map(id=>changeClaim(h.db,code,actor(id),input)))
  expect(results.filter(r=>r.ok)).toHaveLength(1)
  expect(results.filter(r=>r._status===409)).toHaveLength(1)
  const winner=results[0].ok?'a':'b'
  expect(h.rows('select assignee_id,claimed_by from tasks')).toEqual([{assignee_id:winner,claimed_by:winner}])
  expect(JSON.stringify(await handleTasksGet(h.db,code,3650))).toContain('"claimed":true')
  const release={...input,assignmentAction:'release',expectedAt:results.find(r=>r.ok).updatedAt}
  expect((await changeClaim(h.db,code,actor('other'),release))._status).toBe(409)
  expect(h.rows('select * from change_log')).toHaveLength(1)
  expect((await changeClaim(h.db,code,actor(winner),release)).ok).toBe(true)
  expect(h.rows('select assign_mode,claimed_by from tasks')).toEqual([{assign_mode:'anyone',claimed_by:null}])
  expect((await changeClaim(h.db,code,actor('b'),input))._status).toBe(409)
})
it('保存失敗時は履歴も戻す',async()=>{
  const h=await setup()
  h.failBatchAt(1)
  await expect(changeClaim(h.db,code,actor('a'),input)).rejects.toThrow()
  expect(h.rows('select * from change_log')).toHaveLength(0)
  expect(h.rows('select claimed_by from tasks')[0].claimed_by).toBeNull()
})
it('指定された本人は解除不可。別店舗と未認証も拒否',async()=>{
  const h=await setup({assign:'person',assigneeId:'a'})
  expect((await changeClaim(h.db,code,actor('a'),{...input,assignmentAction:'release'}))._status).toBe(409)
  expect((await changeClaim(h.db,'ABCDEF',actor('a'),input))._status).toBe(403)
  expect((await changeClaim(h.db,code,{},input))._status).toBe(403)
})
it('再割当で元の引き受けを消す',async()=>{
  const h=await setup()
  await changeClaim(h.db,code,actor('a'),input)
  h.sqlite.exec("UPDATE tasks SET assignee_id='b'")
  expect(h.rows('select claimed_by from tasks')[0].claimed_by).toBeNull()
})
it('通常編集の権限チェック直後に成立した引き受けを上書きしない',async()=>{
  const h=await setup()
  const [checked]=h.rows('select assign_mode,assignee_id from tasks')
  await changeClaim(h.db,code,actor('a'),input)
  const edit=await handleTaskUpsert(h.db,code,{id:'t1',date:'2026-12-01',text:'変更',updatedAt:new Date().toISOString()},null,{checked})
  expect(edit.stale).toBe(true)
  expect(h.rows('select body,claimed_by from tasks')).toEqual([{body:'清掃',claimed_by:'a'}])
})
