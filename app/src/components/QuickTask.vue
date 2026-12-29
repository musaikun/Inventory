<script setup lang="ts">
import LineIcon from './LineIcon.vue'
import {computed,ref,watch} from 'vue'
import {staffNames} from '../composables/useAuth.js'
import {isMeId} from '../composables/useDeviceId.js'
import {draftOf,type TaskForm} from '../composables/taskFormState.js'
import type {RegistrationTargets} from '../composables/quickRegistration.js'
import {uploadTaskFiles} from '../composables/taskUploads.js'
import {extendedTasks,ownFiles,taskOptions} from '../composables/taskFeatures.js'
import {pushSubscribed} from '../composables/usePush.js'
import TaskFilePick from './TaskFilePick.vue'
import QuickTime from './QuickTime.vue'
import {frequency} from '../../../shared/monthRules.js'
import {dateWordLabel,findDateWord,type DateWord} from '../services/dateWords.js'
import {findTimeWord,timeWordLabel,type TimeWord} from '../services/timeWord.js'
import {useTaskRepeat} from '../composables/useTaskRepeat'
import {localDateKey} from '../utils/localDate.js'
import {TASK_TEXT_MAX,TASK_NOTE_MAX} from '../services/taskFields.js'

type Row={id:string,label:string,value:string,set:boolean}
const props=defineProps<{form:TaskForm,rows:Row[],today:string,targets?:RegistrationTargets,canSubmit:boolean,busy:boolean,showNote:boolean,single:boolean,notifyOk:boolean,saved:boolean,kind:string}>()
const emit=defineEmits<{cancel:[],open:[id:string],clear:[id:string],keep:[value:unknown],close:[],sent:[],submit:[],date:[day:string]}>()
const {name,day,who,items,note,repeat,weekdays,monthDays,time,endTime,times,deadline,tbd,adminsOnly,isProg,timeMode,notifyDone,files,carryOver}=props.form
const tomorrow=localDateKey(new Date(new Date(props.today+'T12:00:00').getTime()+86400000))
const expanded=ref(false),ids=ref<string[]>([]),sending=ref(false),message=ref('')
// 自分のみ・全員完了: 登録は済み、添付だけ残っている業務（id が分からなければ ''）
const made=ref<string|null>(null)
const me=computed(()=>staffNames.value.find(p=>isMeId(p.id)))
const team=computed(()=>staffNames.value.some(p=>!p.owner))
const mine=computed(()=>me.value?'p:'+me.value.id:'')
const mode=ref(who.value==='anyone'?'anyone':mine.value&&who.value===mine.value?'self':who.value.startsWith('p:')?'person':who.value==='none'?'none':team.value&&me.value?'self':'anyone')
const initial=mode.value
const initialWho=who.value
const privateMode=computed(()=>mode.value==='private')
const group=computed(()=>mode.value==='group')
const target=computed(()=>privateMode.value||group.value)
const canRepeat=computed(()=>!group.value||!!props.targets?.groupRepeat)
const restricted=computed(()=>!!(items.value.length||time.value||times.value.length||note.value||deadline.value||tbd.value||adminsOnly.value||notifyDone.value||(files.value.length&&!ownFiles.value)||!day.value))
// この組み合わせでは保存できないものがあるまま登録させない（黙って捨てない）
const conflict=computed(()=> (note.value&&!props.showNote)||(!props.single&&(notifyDone.value||(files.value.length>0&&!ownFiles.value)||(repeat.value==='none'&&!!time.value&&timeMode.value==='from')))||
  (isProg.value&&!!time.value)||(!!target.value&&repeat.value!=='none'&&carryOver.value)||(adminsOnly.value&&!props.rows.some(r=>r.id==='vis')))
const invalid=computed(()=>conflict.value||sending.value||!props.canSubmit||
  (group.value&&(ids.value.length<2||ids.value.length>100))||
  (mode.value==='person'&&!staffNames.value.some(p=>'p:'+p.id===who.value))||
  (mode.value==='self'&&!me.value)||(mode.value==='none'&&(repeat.value!=='none'||items.value.length>0)))
function assign(){
  if(mode.value==='person'){
    if(!who.value.startsWith('p:')||who.value===mine.value) who.value=''
  }else who.value=mode.value==='self'?mine.value:mode.value
}
watch(mode,()=>{message.value='';assign()},{flush:'sync'})
if(initial==='self'||initial==='anyone') assign()
const details=computed(()=>props.rows.filter(r=>!['day','who'].includes(r.id)&&(!target.value||canRepeat.value&&r.id==='repeat')))
const chips=computed(()=>{
  const a=details.value.filter(r=>r.set).map(r=>({id:r.id,text:r.id==='deadline'?'締め切り '+r.value:r.value}))
  if(adminsOnly.value&&!a.some(x=>x.id==='vis')) a.push({id:'vis',text:'管理者だけ'})
  if(note.value) a.push({id:'note',text:'メモ'})
  if(files.value.length) a.push({id:'files',text:'添付 '+files.value.length+'件'})
  if(notifyDone.value) a.push({id:'notify',text:'完了通知'})
  return a
})
// 業務名の「金曜」「明後日」「毎週月曜」から、日付・繰り返し・時刻の候補を出す。押すまで何も変えない（名前の一部のこともある・User 2026-12-26）
const {setRepeat}=useTaskRepeat(props.form,props.today)
const nameInput=ref<HTMLInputElement>()
const dateHint=computed(()=>{
  if(repeat.value!=='none') return null
  const w=findDateWord(name.value,props.today)
  if(!w||w.kind==='day'&&w.day===day.value) return null
  return w.kind==='day'||canRepeat.value&&props.rows.some(r=>r.id==='repeat')?w:null
})
// 時刻: 「15時まで」「15時から」「15時〜16時」。時刻を入れられない登録と、もう入っているときは出さない。繰り返しには「から」と終わりが無い
const meaning=computed(()=>props.single&&taskOptions.value)
const timeHints=computed(()=>target.value||isProg.value||time.value||times.value.length||!props.rows.some(r=>r.id==='time')?[]:
  findTimeWord(name.value).filter(w=>!w.from||meaning.value))
const hints=computed(()=>{
  if(props.saved||made.value!==null) return []
  const w=dateHint.value
  return [...(w?[{text:dateWordLabel(w,props.today),use:()=>useDate(w)}]:[]),...timeHints.value.map(t=>({text:timeWordLabel(t,meaning.value),use:()=>useTime(t)}))]
})
function useDate(w:DateWord){
  name.value=w.rest
  if(w.kind==='day') return emit('date',w.day)
  if(w.kind==='weekly') weekdays.value=w.weekdays
  setRepeat(w.kind)
}
function useTime(w:TimeWord){
  name.value=w.rest
  if(repeat.value!=='none'){times.value=[w.time];return}
  if(meaning.value) timeMode.value=w.from?'from':'by'
  time.value=w.time
  endTime.value=w.end
}
function useHint(use:()=>void,e:MouseEvent){
  use()
  if(!e.detail) nameInput.value?.focus()   // キーボードで押したら、消えるボタンから名前へ戻す
}
function keep(){emit('keep',{draft:draftOf(props.form),event:false})}
/** 残りの添付を送る。全部送れたら閉じる。残れば画面に置いて送り直せるようにする */
async function sendFiles(id:string){
  if(files.value.length&&id) files.value=await uploadTaskFiles(id,files.value,privateMode.value?'personal':'group')
  if(!files.value.length){emit('sent');return emit('close')}
  made.value=id
  message.value=id?`業務は登録しました。添付${files.value.length}件を送れませんでした。通信を確認して送り直してください`
    :'業務は登録しました。添付は、登録した業務を開いて足してください'
}
/** 作ったあとの押し直し: 写真だけ送り直す（作れていなければ閉じる） */
async function resendFiles(){
  if(sending.value) return
  if(!made.value) return emit('close')
  sending.value=true
  try{ await sendFiles(made.value) }finally{sending.value=false}
}
/** 繰り返しの決まり（once・daily・weekly:曜日・monthly:日） */
function ruleOf(){
  if(repeat.value==='weekly') return 'weekly:'+weekdays.value.join(',')
  if(repeat.value==='monthly') return 'monthly:'+monthDays.value.join(',')
  return repeat.value==='daily'?'daily':'once'
}
async function submit(){
  if(made.value!==null) return resendFiles()
  if(props.saved) return emit('submit')
  if(invalid.value||props.busy||props.form.open.value) return
  if(!target.value) return emit('submit')
  const text=name.value.trim()
  const rule=ruleOf()
  if(!frequency(rule)||restricted.value||!canRepeat.value&&rule!=='once') return
  sending.value=true
  try{
    const ok=privateMode.value?await props.targets?.personal?.({text,day:day.value,repeat:rule}):
      await props.targets?.group?.({text,day:day.value,ids:ids.value,repeat:rule})
    if(ok) await sendFiles(typeof ok==='string'?ok:'')
    else message.value='登録できませんでした。通信と登録内容を確認してください。'
  }finally{sending.value=false}
}
defineExpose({submit,sending,target,made,dirty:computed(()=>mode.value!==initial||ids.value.length>0||(mode.value==='person'&&who.value!==initialWho))})
</script>
<template>
  <header><strong>業務を追加&#x3000;{{ kind }}</strong>
    <button v-if="name.trim() && !target && !saved" type="button" :disabled="busy" @click="keep">一時保存</button>
  </header>
  <div class="fields" :inert="saved||made!==null">
    <div class="nm"><label>業務名<input ref="nameInput" v-model="name" class="ta-name" aria-label="業務名" placeholder="例&#x3000;備品を発注する" enterkeyhint="done" :maxlength="TASK_TEXT_MAX" /></label>
      <!-- mousedown を止めて、打っている途中のキーボードを閉じない -->
      <div role="status" class="hints"><button v-for="x in hints" :key="x.text" type="button" class="hint" @mousedown.prevent @click="useHint(x.use,$event)">{{ x.text }}</button></div>
    </div>
    <div>{{ repeat!=='none'?'開始日':group?'期限日':'日付' }}
      <div class="dates">
        <button v-for="(d,i) in [today,tomorrow]" :key="d" type="button" :aria-pressed="day===d" @click="emit('date',d)">{{ i?'明日':'今日' }}</button>
        <button type="button" data-row="day" :aria-pressed="!!day && day!==today && day!==tomorrow" @click="emit('open','day')">{{ !day?'日付なし':day===today||day===tomorrow?'日付指定':day.replaceAll('-','/') }}</button>
      </div>
    </div>
    <label v-if="team">担当者
      <select v-model="mode">
        <option v-if="me" value="self">自分</option>
        <option v-if="targets?.personal" :disabled="restricted" value="private">自分のみ（非公開）</option>
        <option value="anyone">誰でもOK</option>
        <option v-if="targets?.group" value="group" :disabled="restricted||(repeat!=='none'&&!targets.groupRepeat)">複数人（全員完了）</option>
        <option value="person">担当者を指定</option>
        <option value="none" :disabled="repeat!=='none'||!!items.length">あとで決める</option>
      </select>
    </label>
    <label v-else-if="targets?.personal" class="check"><input type="checkbox" :checked="privateMode" :disabled="restricted" @change="mode=privateMode?'anyone':'private'" />自分のみ（非公開）</label>
    <label v-if="mode==='person'">担当する人<select v-model="who"><option disabled value="">選択してください</option>
      <option v-for="p in staffNames" :key="p.id" :value="'p:'+p.id">{{ p.name }}</option></select></label>
    <div v-if="group" class="members">
      <label class="check"><input type="checkbox" :checked="ids.length===staffNames.length" @change="ids=ids.length===staffNames.length?[]:staffNames.map(p=>p.id)" />すべて選択（{{ ids.length }}人）</label>
      <label v-for="p in staffNames" :key="p.id" class="check"><input v-model="ids" type="checkbox" :value="p.id" />{{ p.name }}</label>
      <small>2〜100人を選択。{{ repeat==='none'?'全員が完了すると業務が完了します。':'毎回、全員が完了するとその回が完了します。店の休業日には出しません。' }}</small>
    </div>
    <small v-if="privateMode">管理者やほかのスタッフには表示されません。</small>
    <small v-if="mode==='none' && (repeat!=='none'||items.length)">繰り返し・チェック表の担当者は「誰でもOK」または人を選んでください。</small>
    <slot name="checklist" />
    <small v-if="conflict" role="alert">この組み合わせでは保存できない設定があります。下の「×」で外してください。</small>
    <button v-if="canRepeat" class="more" type="button" :aria-expanded="expanded" @click="expanded=!expanded">
      <b><LineIcon :name="expanded ? 'minus' : 'plus'" /> 詳細設定</b><small>{{ chips.length?chips.length+'件設定中':target?'繰り返し':'時刻・繰り返し・メモなど' }}</small>
    </button>
    <div v-if="chips.length" class="chips">
      <button v-for="c in chips" :key="c.id" type="button" :aria-label="c.text+'を外す'" @click="emit('clear',c.id)">{{ c.text }} <LineIcon name="close" /></button>
    </div>
    <div v-if="expanded && canRepeat" class="settings">
      <template v-for="r in details" :key="r.id">
        <QuickTime v-if="r.id==='time'" :form="form" :meaning="single && taskOptions" />
        <button v-else type="button" class="ta-row" :data-row="r.id" @click="emit('open',r.id)">
          {{ r.id==='repeat'?'繰り返し':r.label }}<span class="ta-v">{{ r.value }} <LineIcon name="right" /></span>
        </button>
      </template>
      <label v-if="!target && showNote">メモ<textarea v-model="note" class="ta-memo" rows="3" :maxlength="TASK_NOTE_MAX"></textarea></label>
      <TaskFilePick v-if="ownFiles || !target && single && extendedTasks" v-model="files" />
      <label v-if="!target && notifyOk" class="check"><input v-model="notifyDone" type="checkbox" />完了時に通知を受け取る</label>
      <small v-if="!target && notifyOk && notifyDone && !pushSubscribed">この端末の通知はオフです。受け取るには設定で通知をオンにしてください。</small>
    </div>
  </div>
  <p v-if="message" class="msg" role="alert">{{ message }}</p>
  <div class="note"><slot /></div>
  <footer>
    <button type="button" :disabled="busy||sending" @click="emit('cancel')">{{ saved||made!==null?'閉じる':'キャンセル' }}</button>
    <button type="submit" class="ta-go" :disabled="busy||sending||(!saved&&made===null&&invalid)">{{ made===''?'閉じる':saved||made?'添付を送り直す':(busy||sending)&&files.length?'添付を送信中…':'登録' }}</button>
  </footer>
</template>
<style scoped>
header,footer,.dates,.more,.ta-row,.check,.chips{display:flex;align-items:center;gap:8px}
header,.more,.ta-row{justify-content:space-between}
header{padding:15px 19px 4px;font-size:18px;min-height:36px}
.fields,.settings,label{display:grid;gap:6px;min-width:0}
.fields{overflow:auto;min-height:0;display:flex;flex-direction:column;gap:13px;padding:12px 19px 16px;color:#496579;font-size:14px;overscroll-behavior:contain}
.fields>*{flex:none}
button,input,select,textarea{font:inherit;min-height:46px;box-sizing:border-box;border:1px solid #cadbe5;border-radius:12px;background:white;color:#182f3b;padding:9px 11px;font-weight:650;min-width:0}
input,select,textarea{font-size:16px;width:100%}
input[type=checkbox]{width:20px;min-height:20px;accent-color:#2d2e2d}
input.ta-name{height:51px}
.hints{display:flex;flex-wrap:wrap;gap:0 6px}
.hint{margin-top:8px;border-color:#393a39;color:#313231;min-height:44px;padding:4px 14px}
.dates{margin-top:6px;display:grid;grid-template-columns:1fr 1fr 1.3fr;gap:6px}
.dates button{padding:4px}
button[aria-pressed=true]{border-color:#393a39;background:#f2f3f2;color:#313231}
button[aria-pressed=true]::before{content:'';display:inline-block;width:1em;height:1em;margin-right:4px;vertical-align:-.15em;background:currentColor;-webkit-mask: var(--ic-check) center/contain no-repeat; mask: var(--ic-check) center/contain no-repeat}
.more,header button{border:0;color:#333433;padding:0;min-height:44px}
header button{font-size:14px}
small,.ta-v{color:#526d7e;font-size:13px;font-weight:500}
.chips{flex-wrap:wrap;gap:5px}
.chips button{background:#f3f4f3;border:0;color:#2e2f2e;font-size:13px;overflow-wrap:anywhere}
.check{min-height:44px}
.msg{margin:0;padding:0 19px 8px;font-size:14px}
.note{padding:0 19px}
footer{border-top:1px solid #e2eaef;padding:12px 19px calc(16px + env(safe-area-inset-bottom));display:grid;grid-template-columns:2fr 3fr}
footer button{color:#446073}
footer .ta-go{background:var(--accent);color:var(--on-accent);text-align:center}
footer .ta-go:disabled{background:#8b908e}
[role=alert]{color:#a43a35}
</style>
