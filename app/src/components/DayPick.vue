<script setup lang="ts">
/** 業務の登録・編集の日付。「今日・明日・日を選ぶ」のボタンと、月のカレンダー（先の予定の混み具合も見える） */
import { computed, ref } from 'vue'
import LineIcon from './LineIcon.vue'
import TaskRegistrationMonth from './TaskRegistrationMonth.vue'
import { useLayerWhile } from '../composables/useEscapeKey.js'
import { dayPlus } from '../composables/taskFormState'

// quick: 先に並べる日。none: 日付を決めないときの言葉（無ければ出さない）。min: これより前は選べない（''＝過ぎた日も選べる）
const props = defineProps<{ today: string, quick: readonly { label: string, day: string }[], min: string, label: string, none?: string }>()
const day = defineModel<string>({ required: true })
const open = ref(false)
useLayerWhile(() => open.value, () => { open.value = false })
const other = computed(() => !!day.value && !props.quick.some(x => x.day === day.value))
const words = computed(() => {
  const d = new Date(`${day.value}T12:00:00`), year = day.value.slice(0, 4) === props.today.slice(0, 4) ? '' : `${d.getFullYear()}/`
  return day.value === props.today ? '今日' : day.value === dayPlus(props.today, 1) ? '明日' : `${year}${d.getMonth() + 1}/${d.getDate()}（${'日月火水木金土'.charAt(d.getDay())}）`
})
function pick(k: string) { if (k >= props.min) { day.value = k; open.value = false } }
</script>

<template>
  <div :class="['wf-sg', { n4: quick.length + (none ? 2 : 1) === 4 }]" role="group" :aria-label="label">
    <button v-for="x in quick" :key="x.day" type="button" :aria-pressed="day === x.day" @click="day = x.day">{{ x.label }}</button>
    <button type="button" data-day-open aria-haspopup="dialog" :aria-pressed="other" @click="open = true">{{ other ? words : '日を選ぶ' }}</button>
    <button v-if="none" type="button" :aria-pressed="!day" @click="day = ''">{{ none }}</button>
  </div>
  <Teleport to="body">
    <div v-if="open" class="dp-bg pt-fade" @click.self="open = false">
      <section role="dialog" aria-modal="true" :aria-label="label" class="pt-sheet">
        <header><b>{{ label }}</b><button type="button" aria-label="閉じる" @click="open = false"><LineIcon name="close" size="20" /></button></header>
        <TaskRegistrationMonth :today="today" :selected="day" :min="min" @pick="pick" />
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.dp-bg { position: fixed; inset: 0; z-index: 140; display: flex; align-items: flex-end; justify-content: center; background: rgba(12,34,42,.45); }
.dp-bg section { width: min(100%, 600px); box-sizing: border-box; padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px)); border-radius: 20px 20px 0 0; background: var(--surface); color: var(--text); overflow: hidden; }
.dp-bg header { display: flex; align-items: center; justify-content: space-between; min-height: 52px; padding: 0 8px 0 18px; font-size: 17px; }
.dp-bg header button { display: grid; place-items: center; width: 44px; height: 44px; border: 0; background: none; color: inherit; cursor: pointer; }
</style>
