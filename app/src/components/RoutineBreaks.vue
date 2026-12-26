<script setup lang="ts">
import {computed,ref} from 'vue'
import {saveBreaks,type Checklist} from '../composables/useChecklists.js'
import {validBreaks} from '../../../shared/routineBreaks.js'
import {localDateKey} from '../utils/localDate.js'
import InlinePick from './InlinePick.vue'

const props=defineProps<{cl:Checklist,editable:boolean}>()
const periods=computed(()=>validBreaks(props.cl.breaks)?props.cl.breaks:[])
const md=(k:string)=>`${Number(k.slice(0,4))===new Date().getFullYear()?'':k.slice(0,4)+'/'}${Number(k.slice(5,7))}/${Number(k.slice(8,10))}`
const from=ref(localDateKey()),until=ref(''),busy=ref(false),error=ref('')
async function save(index?:number){
  if(busy.value) return
  const next=periods.value.slice()
  if(index===undefined) next.push([from.value,until.value||from.value])
  else next.splice(index,1)
  if(!validBreaks(next)){error.value='開始日と終了日を確認してください。最大100期間です。';return}
  busy.value=true
  error.value=''
  try{
    await saveBreaks(props.cl,next)
    until.value=''
  }catch(e){error.value=e instanceof Error?e.message:'保存できませんでした'}
  finally{busy.value=false}
}
</script>
<template>
  <details v-if="editable || periods.length">
    <summary><span>期間を決めて休む{{ periods.length?`（${periods.length}件）`:'' }}<small>選んだ日だけ出しません。終わると自動で元に戻ります</small></span></summary>
    <div v-for="([a,b],i) in periods" :key="i">
      {{ md(a) }}{{ b===a?'':'〜'+md(b) }}
      <button v-if="editable && b>=localDateKey()" type="button" :disabled="busy" @click="save(i)">休みを取り消す</button>
    </div>
    <template v-if="editable">
      <InlinePick v-model="from" include-value mode="date" label="休む最初の日" />
      <InlinePick v-model="until" include-value mode="date" label="休む最後の日（1日だけなら空欄）" />
      <small class="n">実施済みの記録は残ります</small>
      <button type="button" :disabled="busy || !from || from<localDateKey() || (!!until && until<from)" @click="save()">{{ until && until!==from?'この期間を休む':'この日を休む' }}</button>
      <button v-if="until" type="button" @click="until=''">最後の日を空欄に戻す</button>
      <p v-if="error" role="alert">{{ error }}</p>
    </template>
  </details>
</template>
<style scoped src="./routineStop.css"></style>
<style scoped>
details{font-size:14px;overflow-wrap:anywhere}
button{color:#096778;line-height:44px;cursor:pointer}
button{font:inherit;font-weight:700;border:0;background:transparent;min-height:44px}
button:disabled{opacity:.5}
.n{display:block;font-size:13px;color:#526570}
</style>
