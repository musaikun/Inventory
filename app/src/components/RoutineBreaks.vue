<script setup lang="ts">
import {computed,ref} from 'vue'
import {saveBreaks,type Checklist} from '../composables/useChecklists.js'
import {validBreaks} from '../../../shared/routineBreaks.js'
import {localDateKey} from '../utils/localDate.js'
import InlinePick from './InlinePick.vue'

const props=defineProps<{cl:Checklist,editable:boolean}>()
const periods=computed(()=>validBreaks(props.cl.breaks)?props.cl.breaks:[])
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
    <summary>お休み{{ periods.length?' · '+periods.length+'件':'' }}</summary>
    <div v-for="([a,b],i) in periods" :key="i">
      {{ a }}{{ b===a?'':' 〜 '+b }}
      <button v-if="editable && b>=localDateKey()" type="button" :disabled="busy" @click="save(i)">解除</button>
    </div>
    <template v-if="editable">
      <InlinePick v-model="from" include-value mode="date" label="休む日" />
      <InlinePick v-model="until" include-value mode="date" label="終了日（1日だけなら空欄）" />
      <small>実施済みの記録は残ります。終了日の翌日から通常の予定に戻ります。</small>
      <button type="button" :disabled="busy || !from || from<localDateKey() || (!!until && until<from)" @click="save()">{{ until && until!==from?'期間を休止':'この日をスキップ' }}</button>
      <button v-if="until" type="button" @click="until=''">終了日をクリア</button>
      <p v-if="error" role="alert">{{ error }}</p>
    </template>
  </details>
</template>
<style scoped>
details{font-size:14px;overflow-wrap:anywhere}
summary,button{color:#096778;line-height:44px;cursor:pointer}
button{font:inherit;border:0;background:transparent;min-height:44px}
button:disabled{opacity:.5}
small{display:block}
</style>
