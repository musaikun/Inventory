import {computed,type Ref} from 'vue'
import {personalOn} from '../../../shared/monthRules.js'
import {groupOn} from '../../../shared/groupRepeat.js'
import {clock} from '../services/ownDetails.js'
import {localDateKey} from '../utils/localDate.js'
import {useGroupTasks} from './useGroupTasks.js'
import {usePersonalTasks} from './usePersonalTasks.js'

const within=(from:string,to:string|null|undefined,date:string)=>from<=date&&date<=(to||from)
export function useCalendarWork(selected:Ref<string>){
  const personal=usePersonalTasks(()=>{})
  const group=useGroupTasks(()=>{})
  function onDay(date:string){
    const mine=personal.items.value.filter(t=>t.repeat==='once'?within(t.day,t.end,date):(!t.end||date<=t.end)&&personalOn(t.day,t.repeat,date)).map(t=>({
      key:'p'+t.id,title:t.text,label:[clock(t),'自分のみ'].filter(Boolean).join(' ・ '),done:t.completed.includes(t.repeat==='once'?t.day:date),daily:t.repeat==='daily',
    }))
    const groups=group.items.value.filter(t=>within(t.start||t.day,t.day,date)).map(t=>({
      key:'g'+t.id,title:t.text,label:[clock(t),'全員完了 '+t.percent+'%'].filter(Boolean).join(' ・ '),done:t.percent===100,daily:group.rules.value.some(r=>r.id===t.rule&&r.repeat==='daily'),
    }))
    // 繰り返しの先の回（今日までの回は一覧に入っている）
    const coming=date<=localDateKey()?[]:group.rules.value.filter(r=>groupOn(r,group.closed.value,date)).map(r=>({
      key:'r'+r.id,title:r.text,label:[clock(r),'全員完了'].filter(Boolean).join(' ・ '),done:false,daily:r.repeat==='daily',
    }))
    return [...mine,...groups,...coming]
  }
  const part=(x:typeof personal|typeof group)=>computed(()=>({tried:x.tried.value,failed:x.failed.value,load:x.load}))
  return {parts:[part(personal),part(group)],onDay,selectedWork:computed(()=>onDay(selected.value))}
}
