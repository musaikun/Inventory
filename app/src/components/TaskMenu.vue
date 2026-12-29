<script setup lang="ts">
/** ホームの業務を長押しすると下から出るメニュー（UX-001・User 2026-12-28）。同じ操作は詳細の画面にもある */
import { computed, ref, watch } from 'vue'
import LineIcon from './LineIcon.vue'
import TaskQuick from './TaskQuick.vue'
import TaskClaimButton from './TaskClaimButton.vue'
import CopyDatesSheet from './CopyDatesSheet.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { aliveTasks, canEditTask, canRemoveTask, type Task } from '../composables/useTasks.js'
import { canCopy, copySub, copyTask, copyWho, deleteTask } from '../composables/taskActions.js'

const props = defineProps<{ taskId: string }>()
const emit = defineEmits<{ close: [], open: [t: Task], edit: [t: Task] }>()
const t = computed(() => aliveTasks.value.find(x => x.id === props.taskId) ?? null)
watch(t, v => { if (!v) emit('close') })
useEscapeKey(() => emit('close'))
// 長押しした指を離したときの click が、出たばかりのメニューに当たっても押したことにしない
let pressed = false
const press = () => { pressed = true }
const guard = (e: MouseEvent) => { if (!pressed && e.detail) { e.stopPropagation(); e.preventDefault() } }
const copying = ref(false)
function copy(x: { dates: string[], who: string }) { copyTask(props.taskId, x); emit('close') }
const remove = () => { if (t.value && deleteTask(t.value)) emit('close') }
</script>

<template>
  <Teleport to="body">
    <div v-if="t" class="tm-bg pt-fade" @pointerdown.capture="press" @click.capture="guard" @click.self="emit('close')">
      <section role="dialog" aria-modal="true" :aria-label="`${t.text}の操作`" class="tm pt-sheet">
        <h3>{{ t.text }}</h3>
        <TaskQuick :task="t" @done="emit('close')" />
        <div class="tm-l">
          <TaskClaimButton :task="t" menu />
          <button v-if="canEditTask(t)" type="button" @click="emit('edit', t)"><LineIcon name="pencil" size="20" tone />日付・時刻・担当を変える</button>
          <button v-if="canCopy(t)" type="button" @click="copying = true"><LineIcon name="file" size="20" tone />別の日にコピー</button>
          <button type="button" @click="emit('open', t)"><LineIcon name="note" size="20" tone />詳しく見る</button>
          <button v-if="canRemoveTask(t)" type="button" class="del" @click="remove"><LineIcon name="trash" size="20" />削除する</button>
        </div>
        <button type="button" class="tm-x" @click="emit('close')">閉じる</button>
      </section>
    </div>
  </Teleport>
  <CopyDatesSheet v-if="copying && t" :title="t.text" :sub="copySub(t)" :source="t.date" :who="copyWho(t)" @close="copying = false" @copy="copy" />
</template>

<style scoped>
.tm-bg { position: fixed; inset: 0; z-index: 125; display: flex; align-items: flex-end; justify-content: center; background: rgba(6, 34, 43, .42); }
.tm { width: min(100%, 520px); max-height: 88dvh; overflow: auto; box-sizing: border-box; display: grid; gap: 12px; padding: 20px 18px calc(14px + env(safe-area-inset-bottom, 0px)); border-radius: 22px 22px 0 0; background: #fff; color: #12303a; }
.tm h3 { margin: 0; font-size: 19px; line-height: 1.4; overflow-wrap: anywhere; }
.tm-l { display: grid; }
.tm-l > :deep(button) { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 50px; padding: 0 4px; border: 0; border-top: 1px solid #e3ebee; border-radius: 0; background: none; color: inherit; font: inherit; font-size: 15.5px; font-weight: 600; text-align: left; text-decoration: none; cursor: pointer; }
.tm-l > .del { color: #a11d1d; }
.tm-x { min-height: 46px; border: 0; border-radius: 12px; background: #eef3f5; color: inherit; font: inherit; font-weight: 700; cursor: pointer; }
</style>
