<script setup lang="ts">
/** ホームの業務の1行（今日のタスク・進行中・期限超過・アプリから で同じ形）。○で済み、名前で詳細 */
import type { HomeRow } from '../services/homeStatus.js'
import type { Task } from '../composables/useTasks.js'
import HomeRowSub from './HomeRowSub.vue'
import TaskClaimButton from './TaskClaimButton.vue'

withDefaults(defineProps<{
  r: HomeRow
  quick: boolean      // ○でその場で済みにできる（できなければ開く）
  done?: boolean      // 済んだ瞬間の動き
  fresh?: boolean     // 「新」
  bar?: boolean       // 進み具合の棒（進行中）
  plain?: boolean     // 名前だけ（アプリから）
  who?: string
  sub?: string
  right?: string
  tone?: string
  task?: Task
}>(), { done: false, fresh: false, bar: false, plain: false, who: '', sub: '', right: '', tone: '', task: undefined })
const emit = defineEmits<{ check: [], open: [], attention: [id: string] }>()
const pct = (x: number) => `${Math.round(x * 100)}%`
</script>

<template>
  <div :class="['ht-card', { done }]" :data-key="r.key">
    <button type="button" :class="['ht-ck', { open: !quick }]" :aria-label="quick ? `${r.title}を済みにする` : `${r.title}を開く`" @click="emit('check')">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
    </button>
    <button type="button" class="ht-nm" :aria-label="`${r.title}を開く`" @click="emit('open')">
      <span class="ht-t1"><b>{{ r.title }}</b><em v-if="r.kind && !bar" class="ht-kd">{{ r.kind }}</em><i v-if="fresh" class="ht-nw">新</i></span>
      <span v-if="bar" class="ht-bar"><i :style="{ width: pct(r.pct) }"></i><s v-if="r.plan != null" :style="{ left: pct(r.plan) }"></s></span>
      <HomeRowSub v-if="!plain" :who="who" :memo="r.memo" :sub="sub" />
    </button>
    <template v-if="!plain">
      <TaskClaimButton v-if="task" :task="task" @attention="id => emit('attention', id)" />
      <span :class="['ht-rt', tone]">{{ right }}</span>
    </template>
  </div>
</template>

<style scoped src="./HomeTop.css"></style>
