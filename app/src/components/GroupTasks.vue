<script setup lang="ts">
import {computed,ref} from 'vue'
import {staffNames,isAdmin} from '../composables/useAuth.js'
import {useGroupTasks,type GroupItem} from '../composables/useGroupTasks.js'
import {askConfirm} from '../composables/askConfirm.js'
import {okToFinish} from '../composables/taskActions.js'
import {useTicks} from '../composables/useTicks.js'
import {clock,ticked} from '../services/ownDetails.js'
import LinkText from './LinkText.vue'
import WorkItems from './WorkItems.vue'
import TaskFiles from './TaskFiles.vue'
import WorkPage from './WorkPage.vue'
import WorkSheet from './WorkSheet.vue'
import {workDock} from '../composables/workDock.js'
import {groupEnded} from '../../../shared/groupRepeat.js'
import {localDateKey} from '../utils/localDate.js'
import {repeatWords} from '../services/repeatWords.js'

const shownId=ref('')
// サブタスクの✓は1人ずつ。自分が対象でなければ、並びだけを見せる
const {steps,tick,settled,reset}=useTicks(()=>{ const t=shown.value; return t?{id:t.id,day:t.day,steps:ticked(t,t.mine?.ticks)}:null },async({id,ids})=>{
  const mine=items.value.find(x=>x.id===id)?.mine
  return !!mine && !mine.done && !!await save({op:'steps',id,ids,version:mine.version})
})
const {items,rules,repeats,ready,tried,failed,busy,error,saveError,save,load}=useGroupTasks(()=>{shownId.value='';reset()})
function show(t:GroupItem){ error.value=''; shownId.value=t.id }
defineExpose({show,ready,tried,failed,load,busy,error,saveError,items,repeats,toggle,save})
const shown=computed(()=>items.value.find(t=>t.id===shownId.value))
const canTick=computed(()=>!!shown.value?.mine && !shown.value.mine.done)
const rule=computed(()=>rules.value.find(r=>r.id===shown.value?.rule))
// 添付を変えられるのは、作った人と管理者（作った人かどうかは Worker が返す）
const filesEditable=computed(()=>!!shown.value&&(shown.value.rule?!!rule.value?.editable&&!groupEnded(rule.value,localDateKey()):shown.value.percent<100))
const name=(id:string)=>staffNames.value.find(p=>p.id===id)?.name||'在籍なし'
/** 自分の分の付け外し。保存できたら true */
async function toggle(from:GroupItem){
  await settled()   // 付けたばかりのサブタスクを数え落とさない
  const t=items.value.find(x=>x.id===from.id)
  if(!t?.mine) return false
  const to=!t.mine.done
  if(to && !await okToFinish({text:t.text,steps:ticked(t,t.mine.ticks)})) return false
  const mine=items.value.find(x=>x.id===t.id)?.mine
  return !!mine && !!await save({op:'mark',id:t.id,done:to,version:mine.version})
}
async function replaceMember(t:GroupItem,from:string,event:Event){
  const el=event.target
  if(!(el instanceof HTMLSelectElement)||!el.value) return
  const to=el.value
  el.value=''
  if(await askConfirm({title:'対象者の引き継ぎ',body:t.text+' を'+name(to)+'さんに引き継ぎます。',ok:'引き継ぐ'})
    && items.value.includes(t)) await save({op:'replace',id:t.id,from,to})
}
async function cancel(t:GroupItem){
  if(await askConfirm({title:'全員完了を取り下げる',body:t.text+' を全員の一覧から外します。',ok:'取り下げる',danger:true})
    && items.value.includes(t)) await save({op:'cancel',id:t.id})
}
// 詳細の帯。編集・お気に入りなどは全員完了には無い
const ending=ref(false)
const dock=computed(()=>{
  const t=shown.value, mine=t?.mine
  if(!t) return workDock({})
  return workDock({
    done:{label:mine?.done?'自分の分を戻す':'自分の分を済み',pressed:!!mine?.done,run:mine&&!busy.value?()=>toggle(t):undefined},
    repeat:{sub:rule.value?repeatWords(rule.value.start,rule.value.repeat,rule.value.end):'',on:!!rule.value},
    end:{run:isAdmin.value&&t.members&&t.percent<100?()=>{ending.value=true}:undefined},
  })
})
const rows=computed(()=>{
  const t=shown.value,r=rule.value
  return t?[{k:r?'繰り返し':t.start?'期間':'日付',v:r?repeatWords(r.start,r.repeat,r.end):t.start?repeatWords(t.start,'once',t.day):t.day.replaceAll('-','/')+' まで'},...(r?[{k:'この回',v:t.day.replaceAll('-','/')}]:[]),...(t.time?[{k:'時刻',v:clock(t)}]:[]),{k:'進み具合',v:`全員完了 ${t.percent}%`}]:[]
})
</script>
<template>
  <WorkPage v-if="shown" icon="users" kind="複数人に（全員完了）" :title="shown.text" :done="shown.percent===100" :rows="rows" :tiles="dock.tiles" :groups="dock.groups" @close="shownId=''">
    <progress :aria-label="shown.text+'の進捗'" :value="shown.percent" max="100" />
    <p v-if="error" role="alert">{{ error }}</p>
    <WorkItems v-if="steps.length" title="サブタスク" :count="shown.mine?`自分 ${steps.filter(s=>s.done).length} / ${steps.length}`:''" :items="steps.map(s=>({id:s.id,text:s.text,tick:canTick,state:s.done?'done':''}))" @pick="canTick && tick($event)" />
    <section v-if="shown.note" class="wp-sec" aria-label="メモ"><h3>メモ</h3><p class="wp-note"><LinkText :text="shown.note" /></p></section>
    <section v-if="isAdmin && shown.members" class="wp-sec" aria-label="対象者">
      <h3>対象者</h3>
      <div v-for="m in shown.members" :key="m.id" class="member">
        <select v-if="!m.at && staffNames.length && !staffNames.some(p=>p.id===m.id)" aria-label="在籍しない人の引き継ぎ先" :disabled="busy" @change="replaceMember(shown,m.id,$event)">
          <option value="">在籍なし · 引き継ぐ</option>
          <option v-for="p in staffNames.filter(p=>!shown?.members?.some(x=>x.id===p.id))" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <span v-else>{{ name(m.id) }}</span><span>{{ m.at?new Date(m.at).toLocaleString('ja-JP')+' 完了':'未完了' }}</span>
      </div>
    </section>
    <TaskFiles :id="shown.rule ?? shown.id" of="group" :editable="filesEditable" />
    <p v-if="rule?.editable" class="hint">対象者の変更・繰り返しの終了は、メニューの「業務管理 → 繰り返し」から。</p>
    <WorkSheet v-if="ending" title="終わらせる" @close="ending=false">
      <button type="button" class="l del" :disabled="busy" @click="ending=false; cancel(shown)">{{ shown.rule?'この回だけ取り下げる':'取り下げる' }}<small>全員の一覧から外します</small></button>
    </WorkSheet>
  </WorkPage>
</template>
<style scoped>
header,.member{display:flex;justify-content:space-between;align-items:center;gap:10px;overflow-wrap:anywhere}
small,progress{display:block;font-size:13px;margin-top:5px}
.hint{margin-top:10px;font-size:13px;color:#3f5a62}
progress{width:100%;height:7px;accent-color:var(--accent)}
button{font:inherit;color:#303130;border:none;background:none;min-height:44px;cursor:pointer}
button:disabled{opacity:.5}
.member select{min-height:44px;max-width:70%}
.member{min-height:44px;font-size:14px;border-bottom:1px solid #cfdde2}
[role=alert]{color:#a43a35}
</style>
