import {computed,type Ref} from 'vue'
import {personalOn} from '../../../shared/monthRules.js'
import {useGroupTasks} from './useGroupTasks.js'
import {usePersonalTasks} from './usePersonalTasks.js'

export function useCalendarWork(selected:Ref<string>){
  const personal=usePersonalTasks(()=>{})
  const group=useGroupTasks(()=>{})
  function onDay(date:string){
    const mine=personal.items.value.filter(t=>personalOn(t.day,t.repeat,date)).map(t=>({
      key:'p'+t.id,title:t.text,label:'自分だけ',done:t.completed.includes(date),daily:t.repeat==='daily',
    }))
    const groups=group.items.value.filter(t=>t.day===date).map(t=>({
      key:'g'+t.id,title:t.text,label:'全員完了 '+t.percent+'%',done:t.percent===100,daily:false,
    }))
    return [...mine,...groups]
  }
  return {onDay,selectedWork:computed(()=>onDay(selected.value))}
}
