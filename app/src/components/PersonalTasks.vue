<script setup lang="ts">
import { computed, ref } from 'vue'
import { can, staffNames } from '../composables/useAuth.js'
import { usePersonalTasks, scheduled, stepsOn, type PersonalItem } from '../composables/usePersonalTasks.js'
import { askConfirm } from '../composables/askConfirm.js'
import TaskAddSheet from './TaskAddSheet.vue'
import TaskFiles from './TaskFiles.vue'
import WorkItems from './WorkItems.vue'
import LinkText from './LinkText.vue'
import WorkPage from './WorkPage.vue'
import WorkSheet from './WorkSheet.vue'
import DayPick from './DayPick.vue'
import {workDock} from '../composables/workDock.js'
import {okToFinish} from '../composables/taskActions.js'
import {ownDetails} from '../composables/taskFeatures.js'
import {dayPlus} from '../composables/taskFormState'
import type {RegistrationTargets} from '../composables/registrationTargets.js'
import {repeatWords} from '../services/repeatWords.js'

const emit=defineEmits<{copy:[draft:{name:string,day:string}]}>()
const panel=ref<'show'|'form'|null>(null)   // 詳細・登録と編集
const editing=ref<PersonalItem|null>(null)
// サブタスクの✓: 続けて押しても落とさないよう、手元で先に付けて、終わりの形だけを順に送る
interface Tick { id:string, day:string, ids:string[] }
const ticking=ref<Tick|null>(null)
const startAt=ref<'day'|'memo'|'list'>('day')   // 編集で初めに開く欄
function close(){
  ticking.value=null
  panel.value=null
  editing.value=null
}
const {items,ready,tried,failed,busy,error,saveError,today,active,done,on,save,load}=usePersonalTasks(close)
const team=computed(()=>staffNames.value.some(p=>!p.owner))
const describe=(t:PersonalItem)=>repeatWords(t.day,t.repeat,t.end)
const shown=computed(()=>items.value.find(t=>t.id===editing.value?.id)??editing.value)
/** 行から: 今ある1件は詳細、無ければ新しく登録 */
function open(t?:PersonalItem){
  if(!ready.value || busy.value) return
  editing.value=t ?? null
  if(t) panel.value='show'
  else form()
}
function form(t?:PersonalItem,at:'day'|'memo'|'list'='day'){
  startAt.value=at
  editing.value=t ?? null
  panel.value='form'
}
/** 登録・編集をやめる（編集は詳細へ戻る） */
function leave(){ if(editing.value) panel.value='show'; else close() }
// 登録と編集の画面はほかの業務と同じ（TaskAddSheet）。保存だけをここで受ける
const targets:RegistrationTargets={personal:item=>save({op:editing.value?'edit':'add',...item},editing.value??undefined)}
/** 付け外し。保存できたら true */
async function toggle(from:PersonalItem) {
  await sending   // 付けたばかりのサブタスクを数え落とさない
  const t=items.value.find(x=>x.id===from.id)
  if(!t) return false
  const to=!done(t)
  if(to && !await okToFinish({text:t.text,steps:stepsOn(t,on(t))})) return false
  const now=items.value.find(x=>x.id===t.id)
  return !!now && !!await save({op:'mark',on:on(now),done:to},now)
}
const steps=computed(()=>{
  const t=shown.value, mine=ticking.value
  if(!t) return []
  const list=stepsOn(t,on(t))
  return mine?.id===t.id && mine.day===on(t) ? list.map(s=>({...s,done:mine.ids.includes(s.id)})) : list
})
const canTick=computed(()=>!!shown.value && scheduled(shown.value,today.value) && !done(shown.value))
let sending:Promise<void>|null=null
function tick(id:string){
  const t=shown.value
  if(!t || !canTick.value) return
  const ids=steps.value.filter(s=>s.done!==(s.id===id)).map(s=>s.id)
  ticking.value={id:t.id,day:on(t),ids}
  sending??=sendTicks()
}
async function sendTicks(){
  try {
    let want:Tick|null=ticking.value
    while(want){
      const {id,day,ids}=want, now=items.value.find(x=>x.id===id)
      if(!now || !await save({op:'steps',on:day,ids},now)) break
      want=ticking.value?.ids===ids?null:ticking.value
    }
  } finally { sending=null; ticking.value=null }
}
async function remove(t:PersonalItem) {
  if(await askConfirm({title:`「${t.text}」を削除しますか？`,body:'実施記録・添付を削除します。',ok:'削除する',danger:true}) &&
    editing.value?.id===t.id && await save({op:'remove'},t)) close()
}
async function copy(t:PersonalItem) {
  if(!await askConfirm({title:'共有の業務にコピーしますか？',body:'名前と日付だけを登録画面にコピーします。元のタスクと実施記録は自分のみに残ります。',ok:'登録画面へ'})) return
  if(editing.value?.id!==t.id || !can('task.create')) return
  close()
  emit('copy',{name:t.text,day:t.day>today.value?t.day:today.value})
}
const sheet=ref<''|'day'|'log'|'end'>('')
const SHEET={day:'日付を変える',log:'記録',end:'終わらせる'}
const quick=computed(()=>[{label:'今日',day:today.value},{label:'明日',day:dayPlus(today.value,1)}])
async function move(t:PersonalItem,day:string){
  if(t.end && day>t.end) error.value=`終わる日（${t.end.replaceAll('-','/')}）より後にはできません。期間は「編集」で変えられます`
  else if(day!==t.day) await save({op:'edit',text:t.text,day,repeat:t.repeat},t)
  sheet.value=''
}
const logs=computed(()=>[...(shown.value?.completed??[])].sort().reverse())
const dock=computed(()=>{
  const t=shown.value
  if(!t) return workDock({})
  const once=t.repeat==='once', open=!(once && t.completed.length)
  return workDock({
    done:{label:!done(t)?'済みにする':scheduled(t,today.value)?'済みを戻す':'済み',pressed:done(t),run:scheduled(t,today.value)?()=>toggle(t):undefined},
    later:{run:once&&open?()=>{sheet.value='day'}:undefined},
    memo:{run:open&&ownDetails.value?()=>form(t,'memo'):undefined},
    log:{sub:t.completed.length?`${t.completed.length}回`:'',run:()=>{sheet.value='log'}},
    edit:{run:open?()=>form(t):undefined},
    repeat:{sub:once?(open?'にする':''):describe(t),on:!once,run:open&&!t.completed.length?()=>form(t):undefined},
    copy:{sub:'共有の業務へ',run:team.value&&can('task.create')?()=>copy(t):undefined},
    end:{run:()=>{sheet.value='end'}},
  })
})
defineExpose({ready,tried,failed,load,busy,error,saveError,items,active,today,scheduled:(t:PersonalItem)=>scheduled(t,today.value),done,describe,toggle,open,save})
</script>
<template>
  <WorkPage
    v-if="ready && panel && shown" icon="user" kind="自分のみ" :title="shown.text" :done="done(shown)"
    :rows="[{k:shown.repeat!=='once'?'繰り返し':shown.end?'期間':'日付',v:describe(shown)},...(shown.time?[{k:'時刻',v:shown.time.replace(/^0/,'')}]:[]),{k:'見える人',v:'自分だけ（非公開）'}]" :tiles="dock.tiles" :groups="dock.groups" @close="close"
  >
    <p v-if="error" role="alert">{{ error }}</p>
    <WorkItems v-if="steps.length" title="サブタスク" :count="`${steps.filter(s=>s.done).length} / ${steps.length}`" :items="steps.map(s=>({id:s.id,text:s.text,tick:canTick,state:s.done?'done':''}))" @pick="tick" />
    <section v-if="shown.note" class="wp-sec" aria-label="メモ"><h3>メモ</h3><p class="note"><LinkText :text="shown.note" /></p></section>
    <TaskFiles :id="shown.id" of="personal" :editable="!(shown.repeat==='once' && shown.completed.length)" />
    <WorkSheet v-if="sheet" :title="SHEET[sheet]" @close="sheet=''">
      <DayPick v-if="sheet==='day'" :model-value="shown.day" :today="today" :quick="quick" :min="today" label="日付" @update:model-value="move(shown,$event)" />
      <template v-else-if="sheet==='log'">
        <p v-for="d in logs" :key="d">{{ d.replaceAll('-','/') }} 済み</p>
        <p v-if="!logs.length">まだ記録はありません</p>
      </template>
      <button v-else type="button" class="l del" :disabled="busy" @click="remove(shown)">削除する<small>実施の記録と添付も消えます。元に戻せません</small></button>
    </WorkSheet>
  </WorkPage>
  <TaskAddSheet v-if="ready && panel==='form'" start-kind="own" :targets="targets" :start-at="startAt" :edit-own="editing ? {...editing} : undefined" @close="leave" />
</template>
<style scoped>
.note { margin:8px 0 0; white-space:pre-wrap; overflow-wrap:anywhere; font-size:15px; line-height:1.65 }
[role=alert] { color:#a43a35; font-size:14px }
</style>
