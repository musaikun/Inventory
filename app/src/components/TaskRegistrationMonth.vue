<script setup lang="ts">
import JournalMonth from './JournalMonth.vue'
import {eventsOn,tasksOn} from '../composables/useTasks.js'
import {checklistsForDay} from '../composables/useChecklists.js'

const props=defineProps<{today:string,selected:string,min:string}>()
const emit=defineEmits<{pick:[key:string]}>()
function info(date:string){
  const future=date>props.today
  const tasks=tasksOn(date)
  const lists=checklistsForDay(date)
  const done=tasks.filter(t=>t.doneAt).length+lists.filter(l=>l.complete).length
  const count=tasks.length+lists.length
  const labels=[...eventsOn(date).map(t=>t.text),...tasks.filter(t=>!t.doneAt).map(t=>t.text),
    ...lists.filter(l=>!l.complete&&l.cl.repeat!=='daily').map(l=>l.cl.name||'')]
  return {st:!count?'':count===done?'y':future?'f':done?'p':date<props.today?'x':'',
    tags:labels.map(label=>({label:label.slice(0,8),kind:'plan',future}))}
}
</script>
<template>
  <div class="registration-month">
    <JournalMonth :today="today" :focus="selected||min" :selected="selected" :earliest="min" :info="info" @pick="d=>emit('pick',d)" />
  </div>
</template>
<style scoped>
.registration-month{height:min(54dvh,500px)}
</style>
