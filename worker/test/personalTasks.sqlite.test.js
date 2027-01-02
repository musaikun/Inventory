import { it,expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { personalTasks } from '../src/personalTasks.js'
import { STORE_TASK_ROUTES } from '../src/storeTaskRoutes.js'
import { handleTasksGet } from '../src/taskStore.js'
const code='SHOPAA', member={shopCode:code,staffId:'a'}, owner={shopCode:code,staffId:null,isAdmin:true}
const data={actor:'a',op:'add',text:'資格の勉強',day:'2026-12-23',repeat:'weekly'}
function setup(){
  const h=createD1()
  h.seedStore(code)
  h.sqlite.exec("INSERT INTO staff (id,shop_code,name,role,status,created_at,updated_at) VALUES ('a','SHOPAA','佐藤','staff','active','2026','2026')")
  const call=(input,ctx=member)=>personalTasks(h.db,code,ctx,input)
  return {h,call}
}
it('管理者・オーナー・他店・未認証から読み書きできず、共有一覧と変更履歴に残らない',async()=>{
  const {call,h}=setup()
  expect((await call(data)).ok).toBe(true)
  const [task]=(await call()).personal
  for (const ctx of [owner,{...member,staffId:'b',isAdmin:true}]){
    expect((await call(undefined,ctx)).personal).toEqual([])
    expect((await call({...task,actor:'a',op:'remove'},ctx))._status).toBe(403)
    expect((await call({...task,actor:ctx.staffId || 'owner',op:'remove'},ctx))._status).toBe(409)
  }
  expect((await call(undefined,null))._status).toBe(403)
  expect((await call(undefined,{...member,shopCode:'SHOPBB'}))._status).toBe(403)
  expect(await handleTasksGet(h.db,code,null,{admin:true,viewer:'owner'})).toEqual([])
  expect(h.rows('select * from change_log')).toHaveLength(0)
  expect((await call()).personal).toHaveLength(1)
})
it('週ごとに実施を管理し同じ版は二重更新できない。履歴のある周期は変更不可',async()=>{
  const {call}=setup()
  await call(data)
  const current=async()=>({...((await call()).personal[0]),actor:'a'})
  const t=await current()
  const op={...t,op:'mark',done:true,on:t.day}
  expect((await call({...op,on:'2026-12-24'}))._status).toBe(400)
  expect((await call(op)).ok).toBe(true)
  expect((await call(op))._status).toBe(409)
  expect((await call({...await current(),op:'edit',repeat:'daily'}))._status).toBe(400)
  await call({...await current(),op:'mark',on:'2026-12-30',done:true})
  expect((await current()).completed).toEqual(['2026-12-23','2026-12-30'])
  await call({...await current(),op:'mark',on:t.day,done:false})
  expect((await current()).completed).toEqual(['2026-12-30'])
  expect((await call({...await current(),op:'remove'})).ok).toBe(true)
  expect((await call()).personal).toEqual([])
})
it('終わる日: 始まりより前は断る。送ってこない古い端末では残り、繰り返しは終わる日の後に付けられない',async()=>{
  const {call}=setup()
  expect((await call({...data,end:'2026-12-22'}))._status).toBe(400)
  await call({...data,repeat:'daily',end:'2026-12-25'})
  const current=async()=>{ const r=await call(); expect(r.periods).toBe(true); return {...r.personal[0],actor:'a'} }
  const t=await current()
  expect(t.end).toBe('2026-12-25')
  expect((await call({...t,op:'mark',done:true,on:'2026-12-26'}))._status).toBe(400)
  expect((await call({...t,op:'mark',done:true,on:'2026-12-25'})).ok).toBe(true)
  const {end:_,...old}=await current()
  expect((await call({...old,op:'edit',text:'復習'})).ok).toBe(true)
  expect(await current()).toMatchObject({text:'復習',end:'2026-12-25'})
  expect((await call({...await current(),op:'edit',end:null})).ok).toBe(true)
  expect((await current()).end).toBeNull()
})
it('本人のトークンからIDを確定。応答をキャッシュさせない',async()=>{
  const {h}=setup()
  const token=h.seedToken(code)
  const boss=h.seedToken(code,'boss')
  h.sqlite.prepare("UPDATE auth_tokens SET staff_id='a' WHERE token=?").run(token)
  async function send(auth,personalTask){
    const method=personalTask?'POST':'GET'
    const url=new URL('https://test.invalid/store/SHOPAA/tasks?personal=1')
    const request=new Request(url,{method,headers:{Authorization:'Bearer '+auth},body:personalTask?JSON.stringify({personalTask}):undefined})
    return STORE_TASK_ROUTES.find(r=>r.pattern==='/tasks' && r.methods.includes(method)).handler({url,request,code,env:{DB:h.db},origin:'',allowedOrigin:''})
  }
  expect((await send(boss,data)).status).toBe(403)
  expect((await send(token,data)).status).toBe(200)
  const res=await send(token)
  expect(res.headers.get('Cache-Control')).toContain('no-store')
  expect((await res.json()).personal[0].text).toBe(data.text)
  expect((await (await send(boss)).json()).personal).toEqual([])
})
it('スタッフ削除では本人の分だけ消し、オーナーの個人用と他の業務は保持',async()=>{
  const {handleStaffAction}=await import('../src/staffAction.js')
  const {h,call}=setup()
  await call(data)
  await call({...data,actor:'owner',repeat:'once'},owner)
  const token=h.seedToken(code)
  const req=new Request('https://test.invalid/',{headers:{Authorization:'Bearer '+token}})
  const r=await handleStaffAction(h.db, req, { code: code, id: 'a' }, 'delete')
  expect(r._status).toBeUndefined()
  expect(h.rows('select actor_id from personal_tasks')).toEqual([{actor_id:'owner'}])
})
it('不正な日付を拒否し、完了した単発タスクは戻してから直す',async()=>{
  const {call}=setup()
  expect((await call({...data,day:'2026-02-29'}))._status).toBe(400)
  await call({...data,repeat:'once'})
  const current=async()=>({...((await call()).personal[0]),actor:'a'})
  await call({...await current(),op:'mark',on:data.day,done:true})
  expect((await call({...await current(),op:'edit',text:'訂正'}))._status).toBe(400)
  await call({...await current(),op:'mark',on:data.day,done:false})
  expect((await call({...await current(),op:'edit',text:'訂正'})).ok).toBe(true)
})

const steps=[{id:'x1',text:'テキスト'},{id:'x2',text:'問題集'}]
it('時刻・メモ・サブタスク（0072）: 送ってこない古い端末では残り、null で外せる。形の違うものは断る',async()=>{
  const {call}=setup(), current=async()=>({...((await call()).personal[0]),actor:'a'})
  for (const bad of [{time:'25:00'},{time:900},{note:'あ'.repeat(501)},{steps:'x'},{steps:[{id:'x1',text:' '}]},{steps:Array.from({length:21},(_,i)=>({id:'s'+i,text:'a'}))}]) expect((await call({...data,...bad}))._status).toBe(400)
  await call({...data,repeat:'daily',time:'09:00',note:' 第3章から ',steps})
  expect((await call()).details).toBe(true)
  expect(await current()).toMatchObject({time:'09:00',note:'第3章から',steps,ticks:{}})
  const {time:_t,note:_n,steps:_s,ticks:_k,...old}=await current()
  expect((await call({...old,op:'edit',text:'復習'})).ok).toBe(true)
  expect(await current()).toMatchObject({text:'復習',time:'09:00',note:'第3章から',steps})
  await call({...await current(),op:'edit',time:null,note:null,steps:[]})
  expect(await current()).toMatchObject({time:null,note:null,steps:[]})
})
it('サブタスクの✓は日ごと。無い項目・出ない日は付けない。ほかの人からは見えず触れない',async()=>{
  const {call,h}=setup(), current=async()=>({...((await call()).personal[0]),actor:'a'})
  await call({...data,repeat:'daily',note:'内緒',steps})
  const tick=async(on,ids,ctx)=>call({...await current(),op:'steps',on,ids},ctx)
  expect((await tick('2026-12-22',['x1']))._status).toBe(400)
  expect((await tick(data.day,'x1'))._status).toBe(400)
  expect((await tick(data.day,['x1'],owner))._status).toBe(403)
  expect((await tick(data.day,['x1','zz'])).ok).toBe(true)
  await tick('2026-12-24',['x2'])
  expect((await current()).ticks).toEqual({'2026-12-23':['x1'],'2026-12-24':['x2']})
  await tick('2026-12-24',[])
  expect((await current()).ticks).toEqual({'2026-12-23':['x1']})
  expect((await call(undefined,owner)).personal).toEqual([])
  expect(h.rows('select * from change_log')).toHaveLength(0)
})
it('1回だけの業務は、日付を動かしてもサブタスクの✓が残る。毎日の✓は新しい90日分まで',async()=>{
  const {call,h}=setup(), current=async()=>({...((await call()).personal[0]),actor:'a'})
  await call({...data,repeat:'once',steps})
  await call({...await current(),op:'steps',on:data.day,ids:['x2']})
  await call({...await current(),op:'edit',day:'2026-12-30'})
  expect((await current()).ticks).toEqual({'2026-12-30':['x2']})
  const day=n=>new Date(Date.UTC(2026,11,23+n)).toISOString().slice(0,10)
  h.sqlite.prepare("UPDATE personal_tasks SET start_day=?, frequency='daily', ticks_json=?").run(data.day,JSON.stringify(Object.fromEntries(Array.from({length:90},(_,i)=>[day(i),['x1']]))))
  await call({...await current(),op:'steps',on:day(90),ids:['x1']})
  const days=Object.keys((await current()).ticks).sort()
  expect([days.length,days[0],days.at(-1)]).toEqual([90,day(1),day(90)])
})

it('終わりの時刻（0073）: 始まりより後だけ。送ってこない古い端末では、始まりより後のままなら残る',async()=>{
  const {call}=setup(), current=async()=>({...((await call()).personal[0]),actor:'a'})
  for (const bad of [{endTime:'10:00'},{time:'10:00',endTime:'10:00'},{time:'10:00',endTime:'9:0'}]) expect((await call({...data,...bad}))._status).toBe(400)
  await call({...data,time:'10:00',endTime:'11:30'})
  expect((await call()).more).toBe(true)
  const old=async time=>{ const {endTime:_,...x}=await current(); return call({...x,op:'edit',time}) }
  await old('10:30'); expect(await current()).toMatchObject({time:'10:30',endTime:'11:30'})
  await old('12:00'); expect(await current()).toMatchObject({time:'12:00',endTime:null})
})
