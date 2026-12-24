import {localDateKey} from '../utils/localDate.js'
import {timeWords} from '../../../shared/taskTime.js'
import {isEvent} from './taskFields.js'
import type {Task} from '../composables/useTasks.js'

export function homeUpcoming(tasks:readonly Task[],today:string){
  const end=new Date(today+'T12:00:00')
  end.setDate(end.getDate()+7)
  const last=localDateKey(end)
  const out:{id:string,date:string,time:string,words:string,title:string,kind:string,type:'task'|'event'|'progress'}[]=[]
  const within=(day:unknown):day is string=>typeof day==='string'&&day>today&&day<=last
  for(const t of tasks){
    if(t.deletedAt||t.doneAt||t.kind||t.id.startsWith('auto_')) continue
    const event=isEvent(t)
    if(within(t.date)) out.push({id:t.id,date:t.date,time:t.dueTime||'',words:timeWords(t.dueTime,t.endTime,event?null:t.timeMode),title:t.text,
      kind:event?(t.deadline&&t.deadline>t.date?'開始':'予定'):'タスク',type:event?'event':t.progress?'progress':'task'})
    if(within(t.deadline)&&(!t.date||t.deadline>t.date))
      out.push({id:t.id,date:t.deadline,time:'',words:'',title:t.text,kind:event?'終了':'期限',type:event?'event':t.progress?'progress':'task'})
  }
  return out.sort((a,b)=>a.date.localeCompare(b.date)||(a.time||'99').localeCompare(b.time||'99'))
}
