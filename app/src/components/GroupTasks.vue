<script setup lang="ts">
import {computed,ref} from 'vue'
import {staffNames,isAdmin,can} from '../composables/useAuth.js'
import {useGroupTasks,type GroupItem} from '../composables/useGroupTasks.js'
import {useLayerWhile} from '../composables/useEscapeKey.js'
import {askConfirm} from '../composables/askConfirm.js'
import {localDateKey} from '../utils/localDate.js'
import InlinePick from './InlinePick.vue'
import TaskFiles from './TaskFiles.vue'
import {repeatWords} from '../services/repeatWords.js'

const creating=ref(false),text=ref(''),day=ref(''),ids=ref<string[]>([])
const shownId=ref('')
function close(){creating.value=false; ids.value=[]; text.value=''}
const {items,rules,repeats,ready,tried,failed,busy,error,saveError,save,load}=useGroupTasks(()=>{close();shownId.value=''})
function open(){
  if(!ready.value||!can('task.create')||staffNames.value.length<2) return
  day.value=localDateKey()
  error.value=''
  creating.value=true
}
function show(t:GroupItem){ error.value=''; shownId.value=t.id }
defineExpose({open,show,ready,tried,failed,load,busy,error,saveError,items,repeats,toggle,save})
useLayerWhile(()=>creating.value,()=>{if(!busy.value) close()})
useLayerWhile(()=>!!shownId.value,()=>{shownId.value=''})
const shown=computed(()=>items.value.find(t=>t.id===shownId.value))
const rule=computed(()=>rules.value.find(r=>r.id===shown.value?.rule))
// 添付を変えられるのは、作った人と管理者（作った人かどうかは Worker が返す）
const filesEditable=computed(()=>!!shown.value&&(shown.value.rule?!!rule.value?.editable&&!rule.value.end:shown.value.percent<100))
const name=(id:string)=>staffNames.value.find(p=>p.id===id)?.name||'在籍なし'
async function submit(){
  if(await save({op:'add',text:text.value.trim(),day:day.value,ids:ids.value})) close()
}
/** 自分の分の付け外し。保存できたら true */
async function toggle(t:GroupItem){
  return !!t.mine && !!await save({op:'mark',id:t.id,done:!t.mine.done,version:t.mine.version})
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
</script>
<template>
  <Teleport to="body">
    <div v-if="shown" class="group-shade pt-fade" @click.self="shownId=''">
      <section class="group-sheet pt-sheet" role="dialog" aria-modal="true" aria-label="全員完了">
        <header><b>{{ shown.text }}</b><button type="button" @click="shownId=''">閉じる</button></header>
        <div><small>全員完了 · {{ rule ? repeatWords(rule.start, rule.repeat)+' · '+shown.day+' の回' : shown.day+' まで' }} · {{ shown.percent }}%</small>
          <progress :aria-label="shown.text+'の進捗'" :value="shown.percent" max="100" />
        </div>
        <p v-if="error" role="alert">{{ error }}</p>
        <button v-if="shown.mine" type="button" :class="{primary:!shown.mine.done}" :disabled="busy" @click="toggle(shown)">{{ shown.mine.done?'自分の完了を戻す':'自分の分を完了' }}</button>
        <template v-if="isAdmin && shown.members">
          <div v-for="m in shown.members" :key="m.id" class="member">
            <select v-if="!m.at && staffNames.length && !staffNames.some(p=>p.id===m.id)" aria-label="在籍しない人の引き継ぎ先" :disabled="busy" @change="replaceMember(shown,m.id,$event)">
              <option value="">在籍なし · 引き継ぐ</option>
              <option v-for="p in staffNames.filter(p=>!shown?.members?.some(x=>x.id===p.id))" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
            <span v-else>{{ name(m.id) }}</span><span>{{ m.at?new Date(m.at).toLocaleString('ja-JP')+' 完了':'未完了' }}</span>
          </div>
          <button v-if="shown.percent<100" type="button" :disabled="busy" @click="cancel(shown)">{{ shown.rule?'この回だけ取り下げる':'取り下げる' }}</button>
        </template>
        <TaskFiles :id="shown.rule ?? shown.id" of="group" :editable="filesEditable" />
        <small v-if="rule?.editable">対象者の変更・繰り返しの終了は、メニューの「業務管理 → 繰り返し」から。</small>
        <button type="button" :disabled="busy" @click="load">進捗を更新</button>
      </section>
    </div>
  </Teleport>
  <Teleport to="body">
    <div v-if="creating" class="group-shade pt-fade" @click.self="!busy && close()">
      <form class="group-sheet pt-sheet" role="dialog" aria-modal="true" aria-label="複数人に（全員完了）" @submit.prevent="submit">
        <header><b>複数人に（全員完了）</b><button type="button" :disabled="busy" @click="close">閉じる</button></header>
        <label>業務名<input v-model="text" required maxlength="200" placeholder="例 新しい手順の確認" /></label>
        <InlinePick v-model="day" include-value mode="date" label="期限" />
        <fieldset><legend>対象者を2人以上選択 · {{ ids.length }}人</legend>
          <label v-for="p in staffNames" :key="p.id"><input v-model="ids" type="checkbox" :value="p.id" />{{ p.name }}</label>
        </fieldset>
        <small>選んだ全員が完了すると、タスクが完了します。登録後は対象者を変更できません。</small>
        <p v-if="error" role="alert">{{ error }}</p>
        <button class="primary" :disabled="busy || !text.trim() || !day || ids.length<2 || ids.length>100">登録</button>
      </form>
    </div>
  </Teleport>
</template>
<style scoped>
header,.member{display:flex;justify-content:space-between;align-items:center;gap:10px;overflow-wrap:anywhere}
small,progress{display:block;font-size:13px;margin-top:5px}
progress{width:100%;height:7px;accent-color:var(--accent)}
button{font:inherit;color:#303130;border:none;background:none;min-height:44px;cursor:pointer}
.primary{background:var(--accent);color:var(--on-accent);border-radius:12px;font-weight:bold;padding:0 18px}
button:disabled{opacity:.5}
.member select{min-height:44px;max-width:70%}
.member{font-size:14px;padding:6px 0}
.group-shade{position:fixed;inset:0;z-index:210;display:flex;align-items:flex-end;justify-content:center;background:#102c4055}
.group-sheet{background:var(--surface,#fff);border-radius:22px 22px 0 0;width:min(100%,520px);max-height:86dvh;overflow:auto;box-sizing:border-box;padding:16px 20px calc(18px + env(safe-area-inset-bottom));display:grid;gap:12px}
.group-sheet>label{display:grid;gap:6px}
.group-sheet>label input{font-size:16px;padding:12px;border:1px solid var(--border,#cad7db);border-radius:12px;min-width:0}
fieldset{border:0;padding:0;min-width:0}
fieldset label{display:flex;align-items:center;gap:10px;min-height:44px;overflow-wrap:anywhere}
input[type=checkbox]{accent-color:var(--accent);width:20px;height:20px}
[role=alert]{color:#a43a35}
</style>
