<script setup lang="ts">
/** 登録した業務の日付をその場で変える（今日・明日・日を選ぶ・いつか）。詳細の帯の「日付を変える」と、ホームの長押しのメニューが使う。UX-001 */
import { computed, ref } from 'vue'
import DayPick from './DayPick.vue'
import { moveDay } from '../composables/taskActions.js'
import { dayPlus } from '../composables/taskFormState'
import type { Task } from '../composables/useTasks.js'
import { localDateKey } from '../utils/localDate.js'

const props = defineProps<{ task: Task }>()
const emit = defineEmits<{ done: [] }>()
const today = localDateKey(), quick = [{ label: '今日', day: today }, { label: '明日', day: dayPlus(today, 1) }]
const err = ref('')
const day = computed({ get: () => props.task.date, set: d => { err.value = moveDay(props.task, d); if (!err.value) emit('done') } })
</script>

<template>
  <div class="dm">
    <DayPick v-model="day" :today="today" :quick="quick" :min="today" label="日付" none="いつか" />
    <p v-if="err" role="alert">{{ err }}</p>
  </div>
</template>

<style src="./sheetForm.css"></style>
<style scoped>
.dm :deep(button) { font-family: inherit; cursor: pointer; }
.dm p { margin: 6px 0 0; font-size: 13.5px; color: #a11d1d; }
</style>
