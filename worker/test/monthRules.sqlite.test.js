import {it,expect} from 'vitest'
import {createD1} from './d1Harness.js'
import {handleChecklistUpsert,handleChecklistMark,handleChecklistsGet,cleanDays} from '../src/checklistHandler.js'
import {personalTasks} from '../src/personalTasks.js'
const code='SHOPAA'
it('月末指定と休止を保存。旧端末から編集しても休止は残り、その日の新規実施は不可',async()=>{
  const h=createD1()
  h.seedStore(code)
  const row={id:'r1',name:'閉店',repeat:'monthly',repeatDays:'WL1',startDate:'2025-01-01'}
  const breaks=[['2025-01-27','2025-01-28']]
  const a=await handleChecklistUpsert(h.db,code,{...row,breaks})
  expect(a.checklist).toMatchObject({repeatDays:'WL1',breaks})
  await handleChecklistUpsert(h.db,code,{...row,name:'閉店準備',baseUpdatedAt:a.checklist.updatedAt})
  expect((await handleChecklistsGet(h.db,code,100)).checklists[0].breaks).toEqual(breaks)
  expect((await handleChecklistMark(h.db, { code: code, id: 'r1', date: '2025-01-27' }, {itemId:'_',state:'done'}, {id:'owner'}))._status).toBe(409)
  expect((await handleChecklistUpsert(h.db,code,{...row,breaks:[['2026-02-30','2026-03-01']]}))._status).toBe(400)
  expect(cleanDays('monthly','B1')).toBe('B1')
  expect(cleanDays('monthly','3,E2')).toBeNull()
})
it('個人用でも最終曜日を検証する',async()=>{
  const h=createD1()
  h.seedStore(code)
  const call=input=>personalTasks(h.db,code,{shopCode:code,staffId:null},input)
  await call({actor:'owner',op:'add',text:'締め',day:'2026-02-01',repeat:'monthly:WL1'})
  const mark={...(await call()).personal[0],actor:'owner',op:'mark',done:true}
  expect((await call({...mark,on:'2026-02-16'}))._status).toBe(400)
  expect((await call({...mark,on:'2026-02-23'})).ok).toBe(true)
})
