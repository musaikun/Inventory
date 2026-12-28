<script setup lang="ts">
import LineIcon from './LineIcon.vue'
import {extendedTasks} from '../composables/taskFeatures.js'
import MonthPicker from './MonthPicker.vue'
import {frequency} from '../../../shared/monthRules.js'
import { computed, ref } from 'vue'
import { can, staffNames } from '../composables/useAuth.js'
import { usePersonalTasks, scheduled, type PersonalItem, type Repeat } from '../composables/usePersonalTasks.js'
import { useLayerWhile } from '../composables/useEscapeKey.js'
import { askConfirm } from '../composables/askConfirm.js'
import InlinePick from './InlinePick.vue'
import TaskFiles from './TaskFiles.vue'
import {repeatWords} from '../services/repeatWords.js'

const emit=defineEmits<{copy:[draft:{name:string,day:string}]}>()
const panel=ref<'list'|'form'|null>(null)
const editing=ref<PersonalItem|null>(null)
const text=ref(''),day=ref(''),repeat=ref<'once'|'daily'|'weekly'|'monthly'>('once')
const labels=computed(()=>({once:'繰り返さない',daily:'毎日',weekly:'毎週',...(extendedTasks.value?{monthly:'毎月'}:{})}))
const months=ref<string[]>([]),weeks=ref<number[]>([])
const rule=computed<Repeat>(()=> {
  if(repeat.value==='monthly') return `monthly:${months.value.join(',')}`
  if(repeat.value==='weekly' && weeks.value.length) return `weekly:${[...weeks.value].sort().join(',')}`
  return repeat.value
})
function close(){
  panel.value=null
  editing.value=null
  text.value=''
  day.value=''
  repeat.value='once'
}
const {items,ready,tried,failed,busy,error,saveError,today,active,done,on,save,load}=usePersonalTasks(close)
const team=computed(()=>staffNames.value.some(p=>!p.owner))
const locked=computed(()=>!!editing.value?.completed.length)
const finished=computed(()=>editing.value?.repeat==='once' && locked.value)
const describe=(t:PersonalItem)=>repeatWords(t.day,t.repeat)
function open(t?:PersonalItem){
  if(!ready.value || busy.value) return
  editing.value=t ?? null
  text.value=t?.text ?? ''
  day.value=t?.day ?? today.value
  const r=t?.repeat??'once'
  repeat.value=r==='once'||r==='daily'?r:r.startsWith('monthly:')?'monthly':'weekly'
  months.value=r.startsWith('monthly:')?r.slice(8).split(','):[String(new Date(day.value).getUTCDate())]
  weeks.value=r.startsWith('weekly:')?r.slice(7).split(',').map(Number):[]
  panel.value='form'
}
function manage(){ close(); panel.value='list'; void load() }
function leave(){ if(!busy.value) close() }
useLayerWhile(()=>!!panel.value,leave)
async function submit(){
  if(!frequency(rule.value)||!text.value.trim() || !day.value || finished.value) return
  if(await save({op:editing.value?'edit':'add',text:text.value.trim(),day:day.value,repeat:rule.value},editing.value ?? undefined)) close()
}
/** 付け外し。保存できたら true */
async function toggle(t:PersonalItem) {
  const ok=!!await save({op:'mark',on:on(t),done:!done(t)},t)
  if(ok && editing.value===t) close()
  return ok
}
async function remove(t:PersonalItem) {
  if(await askConfirm({title:'個人タスクを削除',body:'このタスクと実施記録・添付を削除します。',ok:'削除',danger:true}) &&
    editing.value===t && await save({op:'remove'},t)) close()
}
async function copy(t:PersonalItem) {
  if(!await askConfirm({title:'共有タスクとして作成',body:'名前と日付だけを登録画面にコピーします。元のタスクと実施記録は自分のみに残ります。',ok:'登録画面へ'})) return
  if(editing.value!==t || !can('task.create')) return
  close()
  emit('copy',{name:t.text,day:t.day>today.value?t.day:today.value})
}
defineExpose({ready,tried,failed,load,busy,error,saveError,items,active,today,scheduled:(t:PersonalItem)=>scheduled(t,today.value),done,describe,toggle,open,manage,save})
</script>
<template>
  <Teleport to="body">
    <div v-if="ready && panel" class="private-shade pt-fade" @click.self="leave">
      <section role="dialog" aria-modal="true" aria-label="自分のみ" class="private-sheet pt-sheet">
        <header><b>自分のみ（非公開）</b><button type="button" @click="leave">{{ panel==='form' && !editing?'キャンセル':'閉じる' }}</button></header>
        <p>管理者や他のスタッフには表示されません。</p>
        <p v-if="error" role="alert">{{ error }}</p>
        <template v-if="panel==='list'">
          <button type="button" class="primary" @click="open()"><LineIcon name="plus" /> 個人タスクを追加</button>
          <button v-for="t in items" :key="t.id" type="button" class="line" @click="open(t)">
            <span>{{ t.text }}</span><small><template v-if="done(t)"><LineIcon name="check" /> 完了 </template>{{ describe(t) }} <LineIcon name="right" /></small>
          </button>
        </template>
        <form v-else @submit.prevent="submit">
          <label>{{ editing?'名称':'業務名' }}<input v-model="text" required maxlength="200" placeholder="例&#x3000;備品を発注する" :disabled="finished || busy" /></label>
          <label>繰り返し<select v-model="repeat" :disabled="locked || busy">
            <option v-for="(label,key) in labels" :key="key" :value="key">{{ label }}</option>
          </select></label>
          <InlinePick v-if="!locked" v-model="day" include-value mode="date" :label="repeat==='once'?'日付':'開始日'" />
          <p v-else>{{ day }} · 実施 {{ editing?.completed.length }}回</p>
          <MonthPicker v-if="repeat==='monthly' && !locked" v-model="months" :start="day" />
          <fieldset v-if="extendedTasks && repeat==='weekly' && !locked">
            <legend>曜日（未選択なら開始日の曜日）</legend>
            <label v-for="(w,i) in '日月火水木金土'" :key="i"><input v-model="weeks" type="checkbox" :value="i" />{{ w }}</label>
          </fieldset>
          <p v-if="locked && editing">{{ describe(editing) }}</p>
          <TaskFiles v-if="editing" :id="editing.id" of="personal" :editable="!finished" />
          <button v-if="!finished" type="submit" class="primary" :disabled="busy || !frequency(rule) || !text.trim() || !day">{{ editing?'保存':'登録' }}</button>
          <template v-if="editing">
            <button v-if="done(editing)" type="button" :disabled="busy" @click="toggle(editing)">未完了に戻す</button>
            <button v-if="team && can('task.create')" type="button" :disabled="busy" @click="copy(editing)">共有タスクとして作成</button>
            <button type="button" class="remove" :disabled="busy" @click="remove(editing)">削除</button>
          </template>
          <button v-if="items.length" type="button" :disabled="busy" @click="manage">予定・完了済みを含む一覧</button>
        </form>
      </section>
    </div>
  </Teleport>
</template>
<style scoped>
.private-sheet fieldset{display:flex;justify-content:space-between;border:0;padding:0;margin:0;min-width:0}
.private-sheet fieldset label{display:grid;justify-items:center;padding:6px;gap:4px}
.private-sheet .line small{max-width:45%;white-space:normal;overflow-wrap:anywhere}
.private-sheet button { border:0; background:none; color:inherit; min-height:44px; font:inherit; cursor:pointer }
.line,.private-sheet header { display:flex; align-items:center; justify-content:space-between; gap:8px }
.line { width:100%; text-align:left }
small { font-size:12px; white-space:nowrap }
.line span { flex:1; text-align:left; font-weight:650; overflow-wrap:anywhere }
.private-shade { position:fixed; inset:0; z-index:210; display:flex; align-items:flex-end; justify-content:center; background:#102c4055 }
.private-sheet { background:var(--surface,#fff); padding:16px 20px calc(18px + env(safe-area-inset-bottom)); width:min(100%,520px); box-sizing:border-box; border-radius:22px 22px 0 0; max-height:88dvh; overflow-y:auto }
.private-sheet form,.private-sheet label { display:grid; gap:10px; font-size:15px }
.private-sheet p { font-size:13px; margin:4px 0 16px; color:var(--text-muted) }
.private-sheet [role=alert],.private-sheet .remove { color:#a43a35 }
.private-sheet input,.private-sheet select { font:inherit; font-size:16px; padding:12px; border:1px solid var(--border,#cad7db); border-radius:12px; min-width:0 }
.private-sheet .primary { width:100%; border-radius:12px; color:var(--on-accent); background:var(--accent); margin:8px 0; font-weight:700 }
.private-sheet button:disabled { opacity:.5 }
</style>
