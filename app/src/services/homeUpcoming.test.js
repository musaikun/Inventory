import {it,expect} from 'vitest'
import {homeUpcoming} from './homeUpcoming.js'
it('月をまたいで先のものを全部。予定・期間の開始終了を区別。始まっている進行中と、始めた先の日の業務は「今日」に出るので入れない',()=>{
 const items=homeUpcoming([
   {id:'e',date:'2026-01-31',category:'event',deadline:'2026-02-02',text:'キャンペーン'},
   {id:'t',date:'2026-01-30',deadline:'2026-02-06',text:'申請',progress:'doing'},
   {id:'p',date:'2026-01-31',dueTime:'10:00',category:'event',text:'業者訪問'},
   {id:'x',date:'2026-02-07',text:'翌週'},
   {id:'s',date:'2026-02-03',text:'始めた',startedAt:'2026-01-30T00:00:00Z'},
   {id:'y',date:'2026-02-04',text:'済み',doneAt:'2026-01-30'},
 ],'2026-01-30')
 expect(items.map(x=>x.kind)).toEqual(['予定','開始','終了','タスク'])
})
it('期間のあるタスクは始まりの1件だけ。始まったら「今日」に出るので入れない',()=>{
 const t=(id,date)=>({id,date,deadline:'2026-02-06',text:id})
 expect(homeUpcoming([t('先','2026-02-01'),t('今','2026-01-10')],'2026-01-20').map(x=>[x.id,x.date])).toEqual([['先','2026-02-01']])
})
