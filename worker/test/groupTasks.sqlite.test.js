import {it,expect} from 'vitest'
import {createD1} from './d1Harness.js'
import {groupTasks} from '../src/groupTasks.js'
const code='SHOPAA',owner={shopCode:code,role:'owner',isAdmin:true}
const a={shopCode:code,role:'staff',staffId:'a'},b={...a,staffId:'b'}
const add={actor:'owner',op:'add',ids:['a','b'],text:'手順を確認',day:'2026-12-23'}
function setup(){
  const h=createD1()
  h.seedStore(code)
  for(const id of ['a','b','c']) h.sqlite.exec(`INSERT INTO staff (id,shop_code,name,role,status,created_at,updated_at) VALUES ('${id}','SHOPAA','${id}','staff','active','2026','2026')`)
  return Object.assign((ctx,input,notify)=>groupTasks(h.db, code, ctx, input, { notify }),{sqlite:h.sqlite})
}
it('全員が完了したときだけ100%。本人以外の時刻・IDは管理者だけ',async()=>{
  const run=setup(),sent=[]
  const {id}=await run(owner,add,ids=>sent.push(...ids))
  expect(sent).toEqual(['a','b'])
  const mark={actor:'a',op:'mark',id,done:true,version:0}
  expect((await run(a,mark)).ok).toBe(true)
  expect((await run(a,mark))._status).toBe(409)
  expect((await run(b)).groups).toEqual([{id,text:add.text,day:add.day,percent:50,mine:{done:false,version:0}}])
  expect((await run({...a,staffId:'c'})).groups).toEqual([])
  expect((await run({...a,isAdmin:true,role:'admin'})).groups[0].members).toEqual([{id:'a',at:expect.any(String)},{id:'b',at:null}])
  expect((await run(b,{...mark,actor:'b'})).ok).toBe(true)
  expect((await run(owner)).groups[0].percent).toBe(100)
  expect((await run(owner,{id,actor:'owner',op:'cancel'}))._status).toBe(409)
  expect((await run(a,{...mark,version:1,done:false})).ok).toBe(true)
  expect((await run(b)).groups[0].percent).toBe(50)
})
it('期間: 日付が始まり、終わる日が期限になる。逆の日付は断る',async()=>{
  const run=setup()
  expect((await run(owner,{...add,end:'2026-12-22'}))._status).toBe(400)
  await run(owner,{...add,end:'2026-12-25'})
  const r=await run(owner)
  expect(r.periods).toBe(true)
  expect(r.groups[0]).toMatchObject({start:'2026-12-23',day:'2026-12-25'})
})
it('対象外・代理操作・未認証を拒否。取り下げ後に古い画面からは更新できない',async()=>{
  const run=setup(),{id}=await run(owner,add)
  const mark={actor:'a',op:'mark',id,done:true,version:0}
  for(const ctx of [null,b,owner,{...a,shopCode:'SHOPBB'}]) expect((await run(ctx,mark))._status).toBe(403)
  expect((await run(owner,{...mark,actor:'owner'}))._status).toBe(409)
  expect((await run(a,{id,actor:'a',op:'cancel'}))._status).toBe(403)
  expect((await run(owner,{id,actor:'owner',op:'cancel'})).ok).toBe(true)
  expect((await run(a,mark))._status).toBe(409)
  expect((await run(owner)).groups).toEqual([])
})
it('重複・対象外・1人だけの登録では部分的にも作成しない',async()=>{
  const run=setup()
  for(const ids of [['a'],['a','a'],['a','b','unknown']]) expect((await run(owner,{...add,ids}))._status).toBe(400)
  expect((await run(owner)).groups).toEqual([])
})
it('管理者だけが停止中の対象者を交代でき、完了記録を保持する',async()=>{
  const run=setup(),{id}=await run(owner,add)
  await run(a,{actor:'a',op:'mark',id,version:0,done:true})
  const req={actor:'owner',op:'replace',id,from:'b',to:'c'}
  expect((await run(owner,req))._status).toBe(409)
  run.sqlite.exec("UPDATE staff SET status='stopped' WHERE id='b'")
  expect((await run(a,{...req,actor:'a'}))._status).toBe(403)
  expect((await run(owner,{...req,to:'a'}))._status).toBe(409)
  expect((await run(owner,req)).ok).toBe(true)
  expect((await run({...a,staffId:'c'})).groups[0].percent).toBe(50)
  expect((await run(b)).groups).toEqual([])
})

const more={time:'09:00',endTime:'10:00',note:'新しい版で',steps:[{id:'x1',text:'読む'},{id:'x2',text:'試す'}]}
it('時刻・メモ・サブタスク（0073）: 対象者に見え、✓は1人ずつ。済ませた後・ほかの人の分・形の違うものは断る',async()=>{
  const run=setup()
  for(const x of [{time:'25:00'},{endTime:'10:00'},{note:'あ'.repeat(501)},{steps:[{id:'x1',text:''}]}]) expect((await run(owner,{...add,...x}))._status).toBe(400)
  const {id}=await run(owner,{...add,...more})
  expect((await run(a)).details).toBe(true)
  const mine=async ctx=>(await run(ctx)).groups[0].mine
  expect((await run(a)).groups[0]).toMatchObject(more)
  const tick=async(ctx,ids,version,actor=ctx.staffId)=>run(ctx,{actor,op:'steps',id,ids,version})
  expect((await tick(a,['x1','zz'],0)).ok).toBe(true)
  expect((await tick(a,['x2'],0))._status).toBe(409)
  expect((await tick(a,'x1',1))._status).toBe(400)
  expect((await tick(b,['x1'],0,'a'))._status).toBe(403)
  expect((await tick({...a,staffId:'c'},['x1'],0))._status).toBe(409)
  expect(await mine(a)).toEqual({done:false,version:1,ticks:['x1']})
  expect(await mine(b)).toEqual({done:false,version:0})
  expect((await run(a,{actor:'a',op:'mark',id,done:true,version:1})).ok).toBe(true)
  expect((await tick(a,[],2))._status).toBe(409)
  // 引き継いだ人は、前の人の✓を持たない
  await tick(b,['x2'],0); run.sqlite.exec("UPDATE staff SET status='stopped' WHERE id='b'")
  expect((await run(owner,{actor:'owner',op:'replace',id,from:'b',to:'c'})).ok).toBe(true)
  expect((await mine({...a,staffId:'c'})).ticks).toBeUndefined()
})
