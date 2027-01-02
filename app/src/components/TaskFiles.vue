<script setup lang="ts">
import LineIcon from './LineIcon.vue'
import {computed,ref,watch,onUnmounted} from 'vue'
import {shopCode} from '../composables/storeShopCode.js'
import {apiFetch,ApiError} from '../utils/api.js'
import {isRecord} from '../composables/configShape.js'
import {TASK_FILES_MAX,taskFileAccept,taskFileWords,readyTaskFile} from '../composables/taskUploads.js'
import {audioType} from '../../../shared/taskFiles.js'
import {askConfirm} from '../composables/askConfirm.js'

// of: 添付の持ち主の種類（なし = 共有の業務）。対応しない Worker は 404 を返し、欄を出さない
const props=withDefaults(defineProps<{id:string,editable:boolean,of?:''|'personal'|'group'|'routine'}>(),{of:''})
type Entry={id:string,name:string,size:number}
function valid(v:unknown):v is Entry {
  return isRecord(v)&&typeof v.id==='string'&&typeof v.name==='string'&&typeof v.size==='number'
}
// 画面の見込みに加えて、Worker の返す権限も見る
const canChange=computed(()=>props.editable&&allowed.value)
const path=computed(()=>'/store/'+shopCode.value+'/tasks/'+encodeURIComponent(props.id)+'/files')
const files=ref<Entry[]>([]),ready=ref(false),busy=ref(false),allowed=ref(true),error=ref('')
let session=0
const at=(query='')=>path.value+(props.of?'?of='+props.of+(query?'&'+query:''):query?'?'+query:'')
// 音声はその場で鳴らす（1つずつ）。ほかは端末に保存する
const playing=ref<{id:string,url:string}|null>(null)
function stop(){if(playing.value) URL.revokeObjectURL(playing.value.url);playing.value=null}
async function load(n:number){
  try{
    const data=await apiFetch(at(),{cache:'no-store'})
    if(n!==session||!isRecord(data)||!Array.isArray(data.files)) return
    files.value=data.files.filter(valid)
    if(!files.value.some(f=>f.id===playing.value?.id)) stop()
    allowed.value=data.editable!==false
    ready.value=true
  }catch(e){
    if(n===session&&e instanceof ApiError&&e.status!==404) error.value='添付一覧を取得できませんでした'
  }
}
watch(()=>at(),()=>{
  session++
  stop()
  files.value=[]
  busy.value=ready.value=false
  error.value=''
  if(shopCode.value) void load(session)
},{immediate:true})
onUnmounted(()=>{session++;stop()})
async function request(query:string,options:RequestInit,use?:(data:Blob)=>void){
  if(busy.value) return
  const n=session
  busy.value=true
  error.value=''
  try{
    const data=await apiFetch(at(query),{method:options.method,body:options.body,cache:'no-store'})
    if(n!==session) return
    if(use){
      if(!(data instanceof Blob)) throw new Error()
      use(data)
    }else await load(n)
  }catch(e){
    if(n===session) error.value=e instanceof ApiError?e.message:'通信を確認してください'
  }finally{if(n===session) busy.value=false}
}
const fetchFile=(f:Entry,use:(data:Blob)=>void)=>request('file='+encodeURIComponent(f.id),{method:'GET'},use)
const save=(f:Entry)=>fetchFile(f,data=>{
  const a=document.createElement('a')
  a.href=URL.createObjectURL(data)
  a.download=f.name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
})
function open(f:Entry){
  const type=audioType(f.name)
  if(!type) return save(f)
  if(playing.value?.id===f.id) return stop()
  return fetchFile(f,data=>{stop();playing.value={id:f.id,url:URL.createObjectURL(new Blob([data],{type}))}})
}
async function attach(e:Event){
  const input=e.target
  if(!(input instanceof HTMLInputElement)) return
  const file=input.files?.[0]
  input.value=''
  if(!file) return
  const n=session,ready=await readyTaskFile(file)
  if(n!==session) return
  if(typeof ready==='string'){error.value=ready;return}
  const body=new FormData()
  body.append('file',ready)
  void request('',{method:'POST',body})
}
async function remove(f:Entry){
  const n=session
  if(await askConfirm({title:'添付を削除',body:f.name+' を削除します。',ok:'削除',danger:true})&&n===session&&canChange.value)
    await request('file='+encodeURIComponent(f.id)+'&remove=1',{method:'POST'})
}
</script>
<template>
  <section v-if="(ready && (canChange || files.length)) || error" class="task-files" aria-label="添付ファイル">
    <div class="h"><b>添付ファイル</b>
      <label v-if="ready && canChange && files.length<TASK_FILES_MAX" :class="{off:busy}"><LineIcon name="plus" /> 追加<input type="file" :aria-label="`添付を追加。${taskFileWords}、各5MBまで`" :disabled="busy" :accept="taskFileAccept" @change="attach" /></label>
    </div>
    <template v-for="f in files" :key="f.id">
    <div>
      <button type="button" :disabled="busy" :aria-expanded="audioType(f.name) ? playing?.id===f.id : undefined" @click="open(f)"><LineIcon :name="!audioType(f.name) ? 'download' : playing?.id===f.id ? 'close' : 'play'" tone /> {{ f.name }} · {{ Math.ceil(f.size/1024) }}KB</button>
      <button v-if="canChange" type="button" :disabled="busy" :aria-label="f.name+'を削除'" @click="remove(f)">削除</button>
    </div>
    <div v-if="playing?.id===f.id" class="au">
      <audio controls autoplay :src="playing.url" :aria-label="f.name" @error="error='この端末では再生できません。保存して開いてください'"></audio>
      <button type="button" :disabled="busy" @click="save(f)">保存</button>
    </div>
    </template>
    <small v-if="busy" role="status">通信中…</small>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>
<style scoped>
.task-files{display:grid;padding:4px 14px;background:var(--surface,#fff);border-radius:14px;font-size:14px}
div{display:flex;justify-content:space-between;gap:8px}
button{min-height:44px;background:none;border:0;color:#303130;font:inherit;overflow-wrap:anywhere;text-align:left}
div:not(.au)>button+button{flex:none;color:#a43a35}
.au{align-items:center;padding-bottom:8px}
audio{flex:1;min-width:0;height:44px}
.au button{flex:none;padding:0 8px;font-weight:700}
.h{align-items:center;min-height:44px}
label{position:relative;display:flex;align-items:center;gap:4px;min-height:44px;padding:0 4px;font-weight:700;color:#303130;cursor:pointer}
label.off{opacity:.5}
label:focus-within{outline:2px solid #2f3130;border-radius:8px}
input{position:absolute;inset:0;width:100%;opacity:0;cursor:pointer;font-size:0}
small,p{margin:0 0 10px}
</style>
