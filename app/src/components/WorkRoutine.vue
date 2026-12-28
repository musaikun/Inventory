<script setup lang="ts">
/** 業務管理で開いた定期1つ（WorkHub の中）: 編集・停止と再開・お休み・実施記録・変更の記録。直せない人には記録だけ */
import { computed, ref } from 'vue'
import { extendedTasks, routineEnd } from '../composables/taskFeatures.js'
import { canEditChecklist, canReviseChecklist, setChecklistPaused, type Checklist } from '../composables/useChecklists.js'
import { repeatKind } from '../services/checklistSchedule.js'
import { routineLine, routineState } from '../services/routineList.js'
import { localDateKey } from '../utils/localDate.js'
import { errorText } from '../utils/errorText.js'
import RoutineBreaks from './RoutineBreaks.vue'
import RoutineEnd from './RoutineEnd.vue'
import ChangeLog from './ChangeLog.vue'
import TaskFiles from './TaskFiles.vue'

const props = defineProps<{ cl: Checklist }>()
const emit = defineEmits<{ edit: [], records: [], days: [] }>()
const today = localDateKey()
const editable = computed(() => canEditChecklist(props.cl))
const ended = computed(() => routineState(props.cl, today) === 2)
const repeats = computed(() => repeatKind(props.cl) !== 'none')
const busy = ref(false), err = ref('')
async function pause() {
  busy.value = true; err.value = ''
  try { await setChecklistPaused(props.cl.id, !props.cl.paused) } catch (e) { err.value = errorText(e, '保存できませんでした') } finally { busy.value = false }
}
</script>

<template>
  <div class="wr">
    <p class="wr-lead">{{ routineLine(cl, today) }}{{ cl.paused ? ' ・ 停止中' : '' }}</p>
    <button v-if="canReviseChecklist(cl) && !ended" type="button" class="wr-row one" @click="emit('edit')"><span>タスク編集<small>名称・時刻・担当・項目・繰り返し・削除</small></span></button>
    <!-- 止め方は3つ。いつ戻るかの違いが見比べられるよう、並べて1行ずつ書く（User 2026-12-26） -->
    <h3 v-if="editable" class="wr-t">予定を止める</h3>
    <div class="sheet-rows">
      <div v-if="extendedTasks && repeats && Array.isArray(cl.breaks) && (editable || cl.breaks.length)" class="wr-box"><RoutineBreaks :cl="cl" :editable="editable" /></div>
      <button v-if="editable && !ended" type="button" class="wr-row act" :disabled="busy" @click="pause"><span>{{ cl.paused ? '再開する' : '一時停止' }}<small>{{ cl.paused ? '元の繰り返しに戻します' : '「再開する」を押すまで出しません。「停止中」に移ります' }}</small></span></button>
      <div v-if="routineEnd && editable && repeats" class="wr-box"><RoutineEnd :cl="cl" part="end" /></div>
    </div>
    <p v-if="err" class="wr-err" role="alert">{{ err }}</p>
    <p v-if="editable" class="wr-lead">止めても、今までの記録は残ります</p>
    <template v-if="routineEnd && editable && repeats">
      <h3 class="wr-t">出し方</h3>
      <div class="wr-box one"><RoutineEnd :cl="cl" part="options" /></div>
    </template>
    <h3 v-if="editable" class="wr-t">記録と添付</h3>
    <div class="sheet-rows">
      <button type="button" class="wr-row" @click="emit('records')"><span>実施の表<small>月のカレンダーと、やった率</small></span></button>
      <button type="button" class="wr-row" @click="emit('days')"><span>日ごとの記録<small>実施者・時刻・やらなかった理由（60日）</small></span></button>
      <TaskFiles :id="cl.id" of="routine" :editable="canReviseChecklist(cl) && !ended" />
      <div class="wr-box"><ChangeLog target="checklist" :ids="[cl.id]" /></div>
    </div>
    <p v-if="!canReviseChecklist(cl)" class="wr-lead">編集できるのは、登録した人と管理者です</p>
  </div>
</template>

<style scoped>
.wr { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 14px calc(24px + env(safe-area-inset-bottom, 0px)); display: grid; gap: 8px; align-content: start; }
.wr-lead { margin: 0 2px; font-size: 14px; color: #526570; }
.wr-t { margin: 8px 2px 0; font-size: 13px; font-weight: 800; color: #526570; }
.wr-row, .wr-box { background: none; color: inherit; }
.one { border-radius: 12px; background: var(--surface, #fff); }
.sheet-rows > :deep(.task-files) { padding-inline: 6px; border-radius: 0; }
.wr-row { min-height: 56px; padding: 9px 6px; border: 0; display: flex; align-items: center; justify-content: space-between; font: inherit; font-size: 15px; font-weight: 700; text-align: left; cursor: pointer; }
.wr-row::after { content: ''; flex: none; width: 18px; height: 18px; background: #7d949c; -webkit-mask: var(--ic-right) center/contain no-repeat; mask: var(--ic-right) center/contain no-repeat; }
/* 押したその場で変わるもの（画面を開かない）には › を付けない */
.wr-row.act::after { content: none; }
.wr-row small { display: block; margin-top: 2px; font-size: 13px; font-weight: 500; color: #526570; }
.wr-row:disabled { opacity: .5; }
.wr-box { padding: 6px; }
.wr .one { padding-inline: 12px; }
.wr-box :deep(.cl) { margin: 0; }
.wr-err { margin: 0 2px; font-size: 13px; color: #a43a35; }
</style>
