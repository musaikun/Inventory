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

async function team(){
  const h=await setup({assign:'person',assigneeId:'a',assigneeName:'A'})
  h.sqlite.exec("INSERT INTO staff (id,shop_code,name,role,status,created_at,updated_at) VALUES ('b','SHOPAA','B','staff','active','2026','2026')")
  const run=(id,assignmentAction,expectedAt=input.expectedAt,targetId='b')=>
    changeClaim(h.db,code,actor(id),{...input,assignmentAction,expectedAt,targetId})
  const read=async viewer=>(await handleTasksGet(h.db,code,3650,{viewer,admin:false}))[0]
  return {h,run,read}
}
it('本人から有効な相手だけに依頼し、承諾時だけ担当を変更',async()=>{
  const {h,run,read}=await team()
  expect((await run('a','offer',undefined,'a'))._status).toBe(400)
  expect((await run('a','offer',undefined,'other'))._status).toBe(409)
  expect((await run('other','offer'))._status).toBe(409)
  const {updatedAt}=await run('a','offer')
  expect(await read('a')).toMatchObject({handoff:'sent',handoffTo:'b',assigneeId:'a'})
  expect(await read('b')).toMatchObject({handoff:'received'})
  expect(await read('other')).toMatchObject({handoff:'none',handoffTo:null})
  expect((await run('other','accept',updatedAt))._status).toBe(409)
  const results=await Promise.all([run('b','accept',updatedAt),run('b','decline',updatedAt)])
  expect(results.filter(r=>r.ok)).toHaveLength(1)
  expect(await read('b')).toMatchObject({handoff:'none',assigneeId:'b',claimed:false})
  expect(h.rows('select * from change_log')).toHaveLength(2)
})
it('辞退後は元担当だけが確認する。撤回後の承諾も無効',async()=>{
  const {run,read}=await team()
  const sent=await run('a','offer')
  const declined=await run('b','decline',sent.updatedAt)
  expect(await read('a')).toMatchObject({handoff:'declined',assigneeId:'a'})
  expect((await run('b','dismiss',declined.updatedAt))._status).toBe(409)
  const seen=await run('a','dismiss',declined.updatedAt)
  const next=await run('a','offer',seen.updatedAt)
  expect((await run('a','cancel',next.updatedAt)).ok).toBe(true)
  expect((await run('b','accept',next.updatedAt))._status).toBe(409)
})
it('完了、再割当、削除、非公開化で依頼を解除',async()=>{
  for(const set of ["done_at='2026'","assignee_id='c'","deleted_at='2026'","visibility='admins'"]){
    const {h,run}=await team()
    expect((await run('a','offer')).ok).toBe(true)
    h.sqlite.exec('UPDATE tasks SET '+set)
    expect(h.rows('select handoff_to from tasks')[0].handoff_to).toBeNull()
  }
})

it('強制変更は管理者のみ。旧・新担当の通知を本人ごとに消す',async()=>{
  const {h,read,run}=await team()
  const pushed=[]
  const change=(admin,targetId,expectedAt)=>changeClaim(h.db,code,{...actor('boss'),admin},
    {...input,assignmentAction:'force',targetId,expectedAt},id=>pushed.push(id))
  const sent=await run('a','offer')
  expect((await change(false,'b',sent.updatedAt))._status).toBe(403)
  expect((await change(true,'missing',sent.updatedAt))._status).toBe(400)
  expect(pushed).toEqual([])
  const forced=await change(true,'b',sent.updatedAt)
  expect(forced.ok).toBe(true)
  expect((await change(true,'owner',sent.updatedAt))._status).toBe(409)
  expect(pushed).toEqual(['a','b'])
  const at=forced.updatedAt
  for(const id of pushed) expect(await read(id)).toMatchObject({handoff:'none',assigneeId:'b',reassignment:at})
  expect((await read('boss')).reassignment).toBeNull()
  const ack=(id,noticeAt)=>changeClaim(h.db,code,{...actor(id),admin:id==='boss'},
    {...input,expectedAt:at,assignmentAction:'ack',noticeAt,byId:'b'})
  expect((await ack('boss',at))._status).toBe(409)
  expect((await ack('a',at)).ok).toBe(true)
  expect((await read('a')).reassignment).toBeNull()
  expect((await read('b')).reassignment).toBe(at)
  const next=await change(true,'owner',at)
  expect((await ack('b',at))._status).toBe(409)
  expect((await read('b')).reassignment).toBe(next.updatedAt)
  expect((await ack('b',next.updatedAt)).ok).toBe(true)
  expect((await read('owner')).reassignment).toBe(next.updatedAt)
})
it('強制変更の失敗時は担当、履歴、要確認をまとめて戻す',async()=>{
  const {h,read}=await team()
  h.failBatchAt(3)
  await expect(changeClaim(h.db,code,{...actor('owner'),admin:true},{...input,assignmentAction:'force',targetId:'b'})).rejects.toThrow()
  expect(await read('b')).toMatchObject({assigneeId:'a',reassignment:null})
  expect(h.rows('select * from change_log')).toHaveLength(0)
})
it('0058: 対象業務の通知だけを解除し、業務本体と履歴を保持',async()=>{
  for(const set of ["deleted_at='2026'","visibility='admins'","category='event'"]){
    const {h}=await team()
    await handleTaskUpsert(h.db,code,{id:'t2',date:'2026-12-02',text:'検品',updatedAt:input.expectedAt})
    h.sqlite.exec("insert into task_reassign values('SHOPAA','t2','a','2026')")
    expect((await changeClaim(h.db,code,{...actor('owner'),admin:true},{...input,assignmentAction:'force',targetId:'b'})).ok).toBe(true)
    h.sqlite.exec("UPDATE tasks SET "+set+" WHERE id='t1'")
    expect(h.rows('select task_id from task_reassign')).toEqual([{task_id:'t2'}])
    expect(h.rows('select * from tasks')).toHaveLength(2)
    expect(h.rows('select * from change_log')).toHaveLength(1)
  }
})
it('通常のタスク編集からも管理者の変更は両者に通知する',async()=>{
  const {STORE_TASK_ROUTES}=await import('../src/storeTaskRoutes.js')
  const {h,read}=await team()
  const token=h.seedToken(code)
  h.sqlite.exec("UPDATE stores SET owner_name='店長',owner_unified_at='2026'")
  const body={id:'t1',assign:'person',assigneeId:'b',assigneeName:'B',text:'清掃',date:'2026-12-01',updatedAt:new Date().toISOString()}
  const request=new Request('https://example.test/store/SHOPAA/tasks',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)})
  const route=STORE_TASK_ROUTES.find(r=>r.pattern==='/tasks' && r.methods.includes('POST'))
  const response=await route.handler({code,request,env:{DB:h.db},origin:'',allowedOrigin:''})
  expect(response.status).toBe(200)
  expect((await read('a')).reassignment).toBeTruthy()
  expect((await read('b')).reassignment).toBeTruthy()
})

it('再対応は完了者のみ。依頼理由の閲覧、撤回、競合と失敗時の履歴を検証',async()=>{
  const h=await setup({doneAt:input.expectedAt,doneById:'a',doneBy:'A'})
  const run=(id,assignmentAction,expectedAt=input.expectedAt,reason='点検漏れ')=>
    changeClaim(h.db,code,actor(id),{...input,assignmentAction,expectedAt,reason})
  const read=async viewer=>(await handleTasksGet(h.db,code,3650,{viewer,admin:false}))[0]
  expect((await run('a','requestRework'))._status).toBe(409)
  expect((await run('b','requestRework',undefined,' '))._status).toBe(400)
  const [req,dup]=await Promise.all(['b','c'].map(id=>run(id,'requestRework')))
  expect(req.ok).toBe(true)
  expect(dup._status).toBe(409)
  expect(await read('a')).toMatchObject({rework:'received',reworkReason:'点検漏れ',doneAt:input.expectedAt})
  expect(await read('c')).toMatchObject({rework:'pending',reworkReason:null})
  expect((await run('c','withdrawRework',req.updatedAt))._status).toBe(409)
  const cancel=await run('b','withdrawRework',req.updatedAt)
  expect(cancel.ok).toBe(true)
  expect((await run('a','reopen',req.updatedAt))._status).toBe(409)
  h.failBatchAt(1)
  await expect(run('a','reopen',cancel.updatedAt)).rejects.toThrow()
  expect(h.rows('select * from change_log')).toHaveLength(2)
  expect(await read('a')).toMatchObject({rework:'mine',doneAt:input.expectedAt,reopenCount:0})
})

it('古い依頼は通常のホーム取得に含め、期間を指定した履歴では除外する',async()=>{
  const h=await setup({date:'2000-01-01',doneAt:input.expectedAt,doneById:'a'})
  const result=await changeClaim(h.db,code,actor('b'),{...input,assignmentAction:'requestRework',reason:'確認'})
  expect(result.ok).toBe(true)
  expect((await handleTasksGet(h.db,code,null,{viewer:'a'}))[0].rework).toBe('received')
  expect(await handleTasksGet(h.db,code,'1',{viewer:'a'})).toHaveLength(0)
  expect(await handleTasksGet(h.db,code,'1',{viewer:'b'})).toHaveLength(0)
})
