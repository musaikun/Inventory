// 全員完了の繰り返し（0069）: 各回は付けたときに作る・休業日は出さない・停止した人は外れる・終了と対象者の変更
import {it,expect,vi,beforeEach,afterEach} from 'vitest'
import {createD1} from './d1Harness.js'
import {groupTasks} from '../src/groupTasks.js'
const code='SHOPAA',owner={shopCode:code,role:'owner',isAdmin:true}
const staff=id=>({shopCode:code,role:'staff',staffId:id})
const day='2026-12-23',next='2026-12-24'   // 水・木
const at=(d,h='12:00')=>vi.setSystemTime(new Date(`${d}T${h}:00+09:00`))
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});at(day)})
afterEach(()=>vi.useRealTimers())
function setup(){
  const h=createD1()
  h.seedStore(code)
  for(const id of ['a','b','c']) h.sqlite.exec(`INSERT INTO staff (id,shop_code,name,role,status,created_at,updated_at) VALUES ('${id}','SHOPAA','${id}','staff','active','2026','2026')`)
  return Object.assign((ctx,input,days)=>groupTasks(h.db, code, ctx, input&&{actor:ctx.staffId??'owner',...input}, { days }),{sqlite:h.sqlite,
    rows:()=>h.sqlite.prepare('SELECT count(*) AS n FROM group_tasks').get().n})
}
const add={op:'add',ids:['a','b'],text:'検温',day,repeat:'daily'}
it('今日の回を出し、付けたときに対象者ぶんの行を作る。次の日は新しい回になる',async()=>{
  const run=setup(),{id}=await run(owner,add)
  expect(run.rows()).toBe(0)
  const [t]=(await run(staff('a'))).groups
  expect(t).toEqual({id:`${id}.${day}`,text:'検温',day,percent:0,mine:{done:false,version:0},rule:id})
  expect((await run(staff('c'))).groups).toEqual([])
  expect((await run(staff('c'),{op:'mark',id:t.id,done:true,version:0}))._status).toBe(409)
  expect(run.rows()).toBe(0)
  expect((await run(staff('a'),{op:'mark',id:t.id,done:true,version:0})).ok).toBe(true)
  expect((await run(staff('b'),{op:'mark',id:t.id,done:true,version:0})).ok).toBe(true)
  expect((await run(owner)).groups).toMatchObject([{id:t.id,percent:100}])
  at(next)
  expect((await run(owner)).groups.map(x=>[x.day,x.percent])).toEqual([[day,100],[next,0]])
  expect((await run(owner,undefined,0)).groups.map(x=>x.day)).toEqual([next])
})
it('先の日・2日前・決まりに無い日の回は作らない',async()=>{
  const run=setup(),{id}=await run(owner,{...add,repeat:'weekly:3'})
  for(const d of [next,'2026-12-30','x']) expect((await run(staff('a'),{op:'mark',id:`${id}.${d}`,done:true,version:0}))._status).toBe(409)
  at('2026-12-25')
  expect((await run(staff('a'),{op:'mark',id:`${id}.${day}`,done:true,version:0}))._status).toBe(409)
  expect((await run(owner)).groups).toEqual([])
  expect(run.rows()).toBe(0)
})
it('店の休業日には出さない。停止した人は次の回の対象から外れる',async()=>{
  const run=setup()
  await run(owner,add)
  run.sqlite.exec("UPDATE staff SET status='stopped' WHERE id='b'")
  expect((await run(owner)).groups[0].members).toEqual([{id:'a',at:null}])
  run.sqlite.prepare('INSERT INTO store_closed VALUES (?,?,?)').run(code,JSON.stringify({week:[],dates:[[day,day]]}),'1')
  expect((await run(owner)).groups).toEqual([])
})
it('この回だけの取り下げは次の日に残る。終了と対象者の変更は作った人と管理者、古い版は断る',async()=>{
  const run=setup(),{id}=await run(owner,add)
  expect((await run(staff('a'),{op:'cancel',id:`${id}.${day}`}))._status).toBe(403)
  expect(run.rows()).toBe(0)
  expect((await run(owner,{op:'cancel',id:`${id}.${day}`})).ok).toBe(true)
  expect((await run(owner)).groups).toEqual([])
  for(const op of ['end','members']) expect((await run(staff('a'),{op,id,version:0,ids:['a','c']}))._status).toBe(403)
  expect((await run(owner,{op:'members',id,version:0,ids:['a','z']}))._status).toBe(400)
  expect((await run(owner,{op:'members',id,version:0,ids:['a','c']})).ok).toBe(true)
  expect((await run(owner,{op:'end',id,version:0}))._status).toBe(409)
  at(next)
  expect((await run(staff('c'))).groups).toHaveLength(1)
  expect((await run(staff('c'))).rules[0]).not.toHaveProperty('ids')
  expect((await run(owner,{op:'end',id,version:1})).ok).toBe(true)
  const after=await run(owner)
  expect([after.groups,after.rules[0].end]).toEqual([[],day])
})
it('終わる日を決めて作れる。その日までは対象者の変更と終了ができ、過ぎたら出さず変えられない',async()=>{
  const run=setup(),{id}=await run(owner,{...add,end:next})
  expect((await run(owner,{op:'members',id,version:0,ids:['a','c']})).ok).toBe(true)
  at(next)
  expect((await run(owner)).groups).toHaveLength(1)
  at('2026-12-25')
  expect((await run(owner)).groups).toEqual([])
  expect((await run(owner,{op:'end',id,version:1}))._status).toBe(409)
})
it('過ぎた日から・使えない人・知らない繰り返しでは作らない',async()=>{
  const run=setup()
  for(const x of [{day:'2026-12-22'},{ids:['a','z']},{repeat:'yearly'}]) expect((await run(owner,{...add,...x}))._status).toBe(400)
  expect((await run(owner)).rules).toEqual([])
})
it('時刻・メモ・サブタスク（0073）は毎回同じものが出て、✓は回ごとに新しくなる',async()=>{
  const more={time:'09:00',endTime:'10:00',note:'入口から',steps:[{id:'x1',text:'額'}]}
  const run=setup(),{id}=await run(owner,{...add,...more}),first=async()=>(await run(staff('a'))).groups.at(-1)
  expect(await first()).toMatchObject({...more,mine:{done:false,version:0}})
  expect((await run(staff('c'),{op:'steps',id:`${id}.${day}`,ids:['x1'],version:0}))._status).toBe(409)
  expect((await run(staff('a'),{op:'steps',id:`${id}.${day}`,ids:['x1'],version:0})).ok).toBe(true)
  expect(await first()).toMatchObject({...more,mine:{done:false,version:1,ticks:['x1']}})
  at(next)
  expect(await first()).toMatchObject({...more,day:next,mine:{done:false,version:0}})
  expect((await run(owner)).rules[0]).toMatchObject(more)
})
