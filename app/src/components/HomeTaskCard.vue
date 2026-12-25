<script setup lang="ts">
/** ホームの業務の1行（今日のタスク・進行中・期限超過・アプリから で同じ形）。○で済み、名前で詳細。
 * ○で済みにできないもの（ほかの人の担当・チェック表など）は、押すと完了するように見えないよう → で開く。参加申請はその場で承認・お断り（User 2026-12-25） */
import type { HomeRow } from '../services/homeStatus.js'
import type { Task } from '../composables/useTasks.js'
import HomeRowSub from './HomeRowSub.vue'
import TaskClaimButton from './TaskClaimButton.vue'
import JoinAsk from './JoinAsk.vue'
import { isAdmin } from '../composables/useAuth.js'

withDefaults(defineProps<{
  r: HomeRow
  quick: boolean      // ○でその場で済みにできる（できなければ → で開く）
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
  <div :class="['ht-card', { done, ask: task?.kind === 'staff_join' && isAdmin }]" :data-key="r.key">
    <button v-if="quick" type="button" class="ht-ck" :aria-label="`${r.title}を済みにする`" @click="emit('check')">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
    </button>
    <span v-else class="ht-to" aria-hidden="true" @click="emit('open')">→</span>
    <button type="button" class="ht-nm" :aria-label="`${r.title}を開く`" @click="emit('open')">
      <span class="ht-t1"><b>{{ r.title }}</b><em v-if="r.kind && !bar" class="ht-kd">{{ r.kind }}</em><i v-if="fresh" class="ht-nw">新</i></span>
      <span v-if="bar" class="ht-bar"><i :style="{ width: pct(r.pct) }"></i><s v-if="r.plan != null" :style="{ left: pct(r.plan) }"></s></span>
      <HomeRowSub v-if="!plain" :who="who" :memo="r.memo" :sub="sub" />
    </button>
    <template v-if="!plain">
      <TaskClaimButton v-if="task" :task="task" @attention="id => emit('attention', id)" />
      <span :class="['ht-rt', tone]">{{ right }}</span>
    </template>
    <JoinAsk v-if="task?.kind === 'staff_join' && isAdmin" :task="task" />
  </div>
</template>

<style scoped src="./HomeTop.css"></style>
