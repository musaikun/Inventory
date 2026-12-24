// 添付の持ち主ごとの、見られる人・変えられる人（自分のみ・全員完了・定期）
import {it,expect} from 'vitest'
import {createD1} from './d1Harness.js'
import {fileOwner,purgeFiles,copyRoutineFiles} from '../src/fileOwner.js'
const code='SHOPAA',owner={shopCode:code,role:'owner',isAdmin:true}
const staff=(id,groups)=>({shopCode:code,role:'staff',staffId:id,isAdmin:false,groups})
function setup(){
  const h=createD1()
  h.seedStore(code)
  h.sqlite.exec(`
    INSERT INTO personal_tasks(shop_code,actor_id,id,body,start_day,frequency,completed_json,updated_at) VALUES
      ('SHOPAA','a','p1','x','2026-12-01','once','{}','1'),('SHOPAA','a','p2','x','2026-12-01','once','{"2026-12-01":true}','1');
    INSERT INTO group_tasks(shop_code,id,actor_id,creator,body,due_day,done_at) VALUES ('SHOPAA','g1','a','c','x','2026-12-01','1'),('SHOPAA','g1','b','c','x','2026-12-01',NULL);
    INSERT INTO group_rules(shop_code,id,creator,body,start_day,frequency,members_json) VALUES ('SHOPAA','r1','c','x','2026-12-01','daily','["a","b"]');
    INSERT INTO checklists(id,shop_code,name,items_json,repeat_mode,start_date,assign_mode,created_by_id,created_at,updated_at) VALUES ('cl1','SHOPAA','x','[]','daily','2026-12-01','anyone','a','1','1')`)
  return {h,can:async(who,of,id,shop=code)=>(await fileOwner(h.db,shop,who,of,id))?.editable??null}
}
it('自分のみは本人だけ（管理者にも無いものとして返す）。済んだ1回のものは見るだけ',async()=>{
  const {can}=setup()
  expect([await can(staff('a'),'personal','p1'),await can(staff('a'),'personal','p2'),await can(owner,'personal','p1'),await can(staff('b'),'personal','p1')]).toEqual([true,false,null,null])
})
it('全員完了は対象者が見て、作った人と管理者が変える。全員が終えた・取り下げた・終えた決まりは変えられない',async()=>{
  const {h,can}=setup()
  for(const id of ['g1','r1']) expect([await can(staff('a'),'group',id),await can(staff('c'),'group',id),await can(owner,'group',id),await can(staff('z'),'group',id)]).toEqual([false,true,true,null])
  h.sqlite.exec("UPDATE group_tasks SET done_at='1'; UPDATE group_rules SET end_day='2026-12-02'")
  expect([await can(owner,'group','g1'),await can(owner,'group','r1')]).toEqual([false,false])
  h.sqlite.exec("UPDATE group_tasks SET cancelled_at='1'")
  expect(await can(owner,'group','g1')).toBeNull()
})
it('定期は店の人が見て、作った人と管理者が変える。消したもの・別の店・知らない種類は無い',async()=>{
  const {h,can}=setup()
  expect([await can(staff('a'),'routine','cl1'),await can(owner,'routine','cl1'),await can(staff('b'),'routine','cl1'),await can(owner,'routine','cl1','SHOPBB'),await can(owner,'x','cl1')]).toEqual([true,true,false,null,null])
  h.sqlite.exec("UPDATE checklists SET deleted_at='1'")
  expect(await can(owner,'routine','cl1')).toBeNull()
})
it('片付けは渡した場所だけ。先の日から変えた定期には添付を写す',async()=>{
  const m=new Map([['SHOPAA/personal-files/a/p1/u/f',1],['SHOPAA/personal-files/a/p10/u/f',1],['SHOPAA/routine-files/cl1/u/f',new ArrayBuffer(2)]])
  const bucket={list:async({prefix})=>({objects:[...m.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false}),
    get:async k=>({arrayBuffer:async()=>m.get(k)}),put:async(k,v)=>{m.set(k,v)},delete:async ks=>{ks.forEach(k=>m.delete(k))}}
  await purgeFiles(bucket,'SHOPAA/personal-files/a/p1/')
  await copyRoutineFiles(bucket,code,'cl1','cl2')
  expect([...m.keys()].sort()).toEqual(['SHOPAA/personal-files/a/p10/u/f','SHOPAA/routine-files/cl1/u/f','SHOPAA/routine-files/cl2/u/f'])
})
