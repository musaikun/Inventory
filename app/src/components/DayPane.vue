<script setup lang="ts">
/** 登録・編集のページの日付。よく使う日のボタンと、月のカレンダーをその場に出す（先の予定の混み具合も見える）。小さなメニューの中では DayPick を使う */
import { dayWords } from '../composables/taskFormState'
import TaskRegistrationMonth from './TaskRegistrationMonth.vue'

// quick: 先に並べる日。none: 日付を決めないときの言葉（無ければ出さない）。min: これより前は選べない（''＝過ぎた日も選べる）
const props = defineProps<{ today: string, quick: readonly { label: string, day: string }[], min: string, label: string, none?: string }>()
const day = defineModel<string>({ required: true })
function pick(k: string) { if (k >= props.min) day.value = k }
</script>

<template>
  <div v-if="quick.length || none" class="wf-sg" role="group" :aria-label="label">
    <button v-for="x in quick" :key="x.day" type="button" :aria-pressed="day === x.day" @click="day = x.day">{{ x.label }}</button>
    <button v-if="none" type="button" :aria-pressed="!day" @click="day = ''">{{ none }}</button>
  </div>
  <section class="dpn" :aria-label="`${label}：${day ? dayWords(today, day) : none || ''}`"><TaskRegistrationMonth :today="today" :selected="day" :min="min" @pick="pick" /></section>
</template>

<style scoped>
/* 低い画面では、カレンダーの中だけが流れる（端まで来ると次・前の月） */
.dpn { flex: 1 0 200px; height: 0; display: grid; border-radius: 14px; background: var(--surface); overflow: hidden; }
.dpn :deep(.registration-month) { height: auto; min-height: 0; }
.dpn :deep(.jm-leg) { display: none; }   /* 6週まで入るよう、凡例は出さない（日を選ぶ場面では要らない） */
.dpn :deep(.jm-h) { padding: 4px 6px 0 12px; }
.dpn :deep(.jm-h b) { font-size: 20px; }
.dpn :deep(.jm-nav), .dpn :deep(.jm-today) { height: 44px; }
.dpn :deep(.jm-c) { padding-block: 2px; }
</style>
