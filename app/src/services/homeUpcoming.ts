import {timeWords} from '../../../shared/taskTime.js'
import {isEvent} from './taskFields.js'
import type {Task} from '../composables/useTasks.js'

/** 終わる日も1件として出すか。タスクと進行中は始まりの1件だけ（始まったら「今日」に出ている） */
const _endShown=(t:Task):boolean=>isEvent(t)?String(t.deadline)>t.date:!t.date&&!t.progress
/** 「これから」: 明日より先の予定・タスク・期限を日ごとに（先はすべて。UX-001・モックに合わせて7日の区切りをやめた） */
export function homeUpcoming(tasks:readonly Task[],today:string){
  const out:{id:string,date:string,time:string,words:string,title:string,kind:string,type:'task'|'event'|'progress'}[]=[]
  const within=(day:unknown):day is string=>typeof day==='string'&&day>today
  for(const t of tasks){
    if(t.deletedAt||t.doneAt||t.kind||t.id.startsWith('auto_')||t.startedAt) continue   // 始めたものは、先の日の分も今日の「作業中」へ
    const event=isEvent(t)
    if(within(t.date)) out.push({id:t.id,date:t.date,time:t.dueTime||'',words:timeWords(t.dueTime,t.endTime,event?null:t.timeMode),title:t.text,
      kind:event?(t.deadline&&t.deadline>t.date?'開始':'予定'):'タスク',type:event?'event':t.progress?'progress':'task'})
    if(within(t.deadline)&&_endShown(t))
      out.push({id:t.id,date:t.deadline,time:'',words:'',title:t.text,kind:event?'終了':'期限',type:event?'event':t.progress?'progress':'task'})
  }
  return out.sort((a,b)=>a.date.localeCompare(b.date)||(a.time||'99').localeCompare(b.time||'99'))
}
