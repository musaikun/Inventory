<script setup lang="ts">
import {extendedTasks} from '../composables/taskFeatures.js'
import {computed} from 'vue'
import {monthLabel,specialMonth,upcoming} from '../../../shared/monthRules.js'
const props=defineProps<{start:string}>()
const days=defineModel<string[]>({required:true})
const rule=computed(()=>days.value[0]??'')
const mode=computed({
  get:()=>specialMonth(rule.value)?rule.value.charAt(0):'date',
  set:(v:string)=>{days.value=v==='date'?[]:[v==='W'?'W11':v==='E'?'E2':'B0']},
})
const week=computed({get:()=>rule.value.charAt(1),set:(v:string)=>{days.value=['W'+v+rule.value.charAt(2)]}})
const weekday=computed({get:()=>rule.value.charAt(2),set:(v:string)=>{days.value=['W'+rule.value.charAt(1)+v]}})
const offset=computed({get:()=>rule.value,set:(v:string)=>{days.value=[v]}})
const next=computed(()=>upcoming(props.start,days.value))
function toggle(x:string){
  days.value=days.value.includes(x)?days.value.filter(d=>d!==x):
    [...days.value,x].sort((a,b)=>(a==='L'?32:Number(a))-(b==='L'?32:Number(b)))
}
</script>
<template>
  <div class="month-picker">
    <select v-if="extendedTasks" v-model="mode" aria-label="毎月の指定方法">
      <option value="date">日付・月末</option><option value="W">第何曜日・最終曜日</option>
      <option value="E">月末の何日前</option><option value="B">営業日で指定</option>
    </select>
    <div v-if="mode==='date'" class="ta-mdays">
      <button v-for="n in 31" :key="n" type="button" :aria-pressed="days.includes(String(n))" :class="{on:days.includes(String(n))}" @click="toggle(String(n))">{{ n }}</button>
      <button type="button" class="end" :aria-pressed="days.includes('L')" :class="{on:days.includes('L')}" @click="toggle('L')">月末</button>
    </div>
    <div v-else-if="mode==='W'" class="pair">
      <select v-model="week" aria-label="週"><option v-for="n in 5" :key="n" :value="String(n)">第{{ n }}</option><option value="L">最終</option></select>
      <select v-model="weekday" aria-label="曜日"><option v-for="(d,i) in '日月火水木金土'" :key="d" :value="String(i)">{{ d }}曜日</option></select>
    </div>
    <select v-else v-model="offset" aria-label="月末からの日数">
      <option v-for="n in (mode==='E'?27:16)" :key="n" :value="mode+(mode==='E'?n:n-1)">{{ monthLabel(mode+(mode==='E'?n:n-1)) }}</option>
    </select>
    <button type="button" class="clear" @click="days=[]">指定をクリア</button>
    <small v-if="mode==='B'">土日と日本の祝日を除きます。店舗独自の休業日は含めて数えます。</small>
    <small v-if="rule.startsWith('W5')">第5がない月はお休みです。毎月実施する場合は「最終」を選んでください。</small>
    <small v-if="days.some(d=>Number(d)>28)">指定日がない月は月末です。月末から数える場合は「月末の何日前」を選べます。</small>
    <small v-if="next.length" aria-live="polite">次回から {{ next.join('、') }}</small>
  </div>
</template>
<style scoped>
.month-picker{display:grid;gap:8px;min-width:0}
select,button{border:0;border-radius:10px;background:var(--surface,#fff);color:inherit;font:inherit;min-height:44px;min-width:0;padding:0 4px}
select{font-size:16px;border:1px solid var(--border,#ccd9dd);width:100%}
.pair{display:flex;gap:8px}
.ta-mdays{display:grid;grid-template-columns:repeat(7,1fr);gap:2px}
.end{grid-column:span 2}
.month-picker button.on{background:var(--accent);color:var(--on-accent)}
.clear{justify-self:end;font-size:14px}
small{line-height:1.6}
</style>
