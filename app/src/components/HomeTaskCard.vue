<script setup lang="ts">
/** ホームの業務の1行（今日のタスク・進行中・期限超過・アプリから で同じ形）。右の○で済み、名前で詳細。
 * 名前の下は「時刻・遅れ → 担当 → そのほか」の順の1行と、あれば進み具合のバー。左は「・」、✓は右の同じ列（ホームのどの欄も同じ）。長押しでメニュー（User 2026-12-28）
 * ○で済みにできないもの（ほかの人の担当・チェック表など）は、押すと完了するように見えないよう › で開く。参加申請はその場で承認・お断り（User 2026-12-25） */
import LineIcon from './LineIcon.vue'
import type { HomeRow } from '../services/homeStatus.js'
import type { Task } from '../composables/useTasks.js'
import HomeRowSub from './HomeRowSub.vue'
import HomeBars from './HomeBars.vue'
import type { HomeBar } from '../services/homeBars.js'
import TaskClaimButton from './TaskClaimButton.vue'
import JoinAsk from './JoinAsk.vue'
import { isAdmin } from '../composables/useAuth.js'
import { hasTaskMenu } from '../composables/taskActions.js'
import { useHold } from '../composables/useHold.js'

const props = withDefaults(defineProps<{
  r: HomeRow
  quick: boolean      // ○でその場で済みにできる（できなければ › で開く）
  done?: boolean      // 済んだ瞬間の動き
  fresh?: boolean     // まだ開いていない（名前を太字に）
  plain?: boolean     // 名前と sub だけ（アプリから）
  lead?: string       // だれが・いつから（進行中）
  who?: string
  sub?: string
  right?: string
  tone?: string
  task?: Task
  bars?: readonly HomeBar[]   // サブタスクと期限の進み具合
}>(), { done: false, fresh: false, plain: false, lead: '', who: '', sub: '', right: '', tone: '', task: undefined, bars: () => [] })
const emit = defineEmits<{ check: [], open: [], attention: [id: string], menu: [id: string] }>()
const hold = useHold(() => { if (props.task) emit('menu', props.task.id) }, () => !props.plain && hasTaskMenu(props.task))
</script>

<template>
  <div :class="['ht-card', { done, fresh, ask: task?.kind === 'staff_join' && isAdmin }]" :data-key="r.key"
    @pointerdown="hold.pointerdown" @pointermove="hold.pointermove" @pointerup="hold.pointerup" @pointercancel="hold.pointercancel" @pointerleave="hold.pointerleave"
    @contextmenu="hold.contextmenu" @click.capture="hold.clickCapture">
    <button type="button" class="ht-nm" :aria-label="`${fresh ? '新しい業務 ' : ''}${r.title}を開く`" @click="emit('open')">
      <span class="ht-t1"><b>{{ r.title }}</b></span>
      <HomeRowSub :lead="lead" :time="plain ? '' : right" :tone="tone" :who="plain ? '' : who" :sub="sub" />
      <HomeBars v-if="bars.length" :bars="bars" />
    </button>
    <TaskClaimButton v-if="task && !plain" :task="task" @attention="id => emit('attention', id)" />
    <button v-if="quick" type="button" class="ht-ck" :aria-label="`${r.title}を済みにする`" @click="emit('check')">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
    </button>
    <span v-else class="ht-to" aria-hidden="true" @click="emit('open')"><LineIcon name="right" /></span>
    <JoinAsk v-if="task?.kind === 'staff_join' && isAdmin" :task="task" />
  </div>
</template>

<style scoped src="./HomeTop.css"></style>
