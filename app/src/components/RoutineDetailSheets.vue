<script setup lang="ts">
/** 繰り返しの詳細の帯から開くシート（UX-001）。どれを開くかは親（RoutineDetailPage）が持つ */
import { computed, ref } from 'vue'
import WorkSheet from './WorkSheet.vue'
import RoutineSkip from './RoutineSkip.vue'
import RoutineBreaks from './RoutineBreaks.vue'
import RoutineEnd from './RoutineEnd.vue'
import ChangeLog from './ChangeLog.vue'
import SheetPicker from './SheetPicker.vue'
import { checklistRuns, canReviseChecklist, newItemId, removeChecklist, restoreChecklist, setChecklistItems, setChecklistPaused, type Checklist } from '../composables/useChecklists.js'
import { canEditTemplate, removeTemplate, type TaskTemplate } from '../composables/useTemplates.js'
import { addRoutineFav, favOfRoutine } from '../composables/workLinks.js'
import { extendedTasks, routineEnd } from '../composables/taskFeatures.js'
import { askConfirm } from '../composables/askConfirm.js'
import { offerUndoBar } from '../composables/undoBar.js'
import { checklistHistory, repeatKind, whenLabel, type SlotRun } from '../services/checklistSchedule.js'
import { errorText } from '../utils/errorText.js'
import type { WorkOpen } from '../composables/workDock.js'

export type RoutineSheet = 'skip' | 'log' | 'fav' | 'repeat' | 'sheet' | 'set' | 'end'
const props = defineProps<{ cl: Checklist, run: SlotRun | null, open: RoutineSheet }>()
const emit = defineEmits<{ close: [], go: [x: WorkOpen], say: [m: string], edit: [] }>()
const TITLE: Record<RoutineSheet, string> = { skip: 'スキップ', log: '記録', fav: 'お気に入り', repeat: '繰り返し', sheet: 'チェック表', set: '設定', end: '終わらせる' }
const fav = computed(() => favOfRoutine(props.cl)), repeats = computed(() => repeatKind(props.cl) !== 'none')
const busy = ref(false), err = ref('')
async function act(fn: () => Promise<unknown>, done = '', failed = '保存できませんでした。通信を確認してください', close = true) {
  if (busy.value) return
  busy.value = true; err.value = ''
  try { await fn(); if (done) emit('say', done); if (close) emit('close') } catch (e) { err.value = errorText(e, failed) } finally { busy.value = false }
}
const hub = (tab: string) => emit('go', { type: 'hub', tab })
const addFav = () => act(() => addRoutineFav(props.cl), 'お気に入りに入れました', 'お気に入りに入れられませんでした')
const unfav = (t: TaskTemplate) => act(() => removeTemplate(t.id), 'お気に入りから外しました', '外せませんでした')
const useSheet = (x: TaskTemplate) => act(() => setChecklistItems(props.cl.id, (x.data?.items ?? []).map(i => ({ id: newItemId(), text: i.text }))), `「${x.name}」を付けました`)
const pause = () => act(() => setChecklistPaused(props.cl.id, !props.cl.paused), '', undefined, false)
async function remove() {
  const { id, name } = props.cl
  if (!await askConfirm({ title: `「${String(name ?? '')}」を削除しますか？`, body: '30日のうちは、業務管理の「削除済み」から戻せます。これまでの記録は残ります。', ok: '削除する', danger: true })) return
  await act(async () => { await removeChecklist(id); offerUndoBar('削除しました', () => restoreChecklist(id).catch(() => undefined)) })
}

// 近い5日の実施（全部は「日ごとの記録」）
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const md = (k: string) => { const d = new Date(`${k}T00:00:00`); return `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）` }
const WORD: Record<string, string> = { done: '済み', partial: '途中', none: '手つかず', open: 'まだ', skip: 'スキップ' }
const days = computed(() => checklistHistory(props.cl, checklistRuns.value, { days: 60 }))
const line = (h: (typeof days.value)[number]) => [WORD[h.status], h.totalSlots > 1 ? `${h.doneSlots} / ${h.totalSlots}回` : h.total > 1 ? `${h.filled} / ${h.total}` : '', h.names.join('・')].filter(Boolean).join(' ')
const hasBreaks = computed(() => extendedTasks.value && Array.isArray(props.cl.breaks))
</script>

<template>
  <WorkSheet :title="TITLE[open]" :page="open === 'set'" @close="emit('close')">
    <p v-if="err" role="alert">{{ err }}</p>
    <RoutineSkip v-if="open === 'skip' && run" :run="run" @done="emit('close')" />
    <template v-else-if="open === 'log'">
      <h4>実施</h4>
      <p v-for="h in days.slice(0, 5)" :key="h.date">{{ md(h.date) }} {{ line(h) }}</p>
      <p v-if="!days.length">まだ記録はありません</p>
      <button type="button" class="l" @click="emit('go', { type: 'records', id: cl.id })">月のカレンダーで見る<small>やった日・抜けた日と、やった率</small></button>
      <button type="button" class="l" @click="emit('go', { type: 'days', id: cl.id })">日ごとの記録を見る<small>実施者・時刻・やらなかった理由（60日）</small></button>
      <h4>変更</h4>
      <ChangeLog target="checklist" :ids="[cl.id]" :folded="false" />
      <h4>業務管理</h4>
      <button type="button" class="l" @click="hub('table')">すべての繰り返しの実施記録を見る</button>
    </template>
    <template v-else-if="open === 'fav'">
      <template v-if="fav">
        <button type="button" class="l" @click="emit('go', { type: 'template', id: fav.id })">登録した内容を見る</button>
        <button v-if="canEditTemplate(fav)" type="button" class="l" :disabled="busy" @click="addFav">今の内容で入れ直す<small>時刻・担当・項目を新しくします</small></button>
        <button v-if="canEditTemplate(fav)" type="button" class="l" :disabled="busy" @click="unfav(fav)">お気に入りから外す<small>この業務はそのまま残ります</small></button>
      </template>
      <button v-else type="button" class="l" :disabled="busy" @click="addFav">お気に入りに入れる<small>次から同じ内容で登録できます</small></button>
      <h4>業務管理</h4>
      <button type="button" class="l" @click="hub('fav')">お気に入りの一覧を見る</button>
    </template>
    <template v-else-if="open === 'repeat'">
      <p>{{ whenLabel(cl) }}</p>
      <button v-if="canReviseChecklist(cl)" type="button" class="l" @click="emit('close'); emit('edit')">{{ repeats ? '繰り返しを変える' : '繰り返しにする' }}<small>曜日・日・時刻は、編集で決めます</small></button>
      <h4>業務管理</h4>
      <button type="button" class="l" @click="hub('repeat')">繰り返しの一覧を見る</button>
    </template>
    <SheetPicker v-else-if="open === 'sheet'" :items="Array.isArray(cl.items) ? cl.items : []" :name="String(cl.name ?? '')" @pick="useSheet" @go="x => emit('go', x)" @say="m => { emit('say', m); emit('close') }" />
    <template v-else-if="open === 'set'">
      <label class="tg"><span>一時停止<small>再開するまで出しません</small></span><input type="checkbox" :checked="!!cl.paused" :disabled="busy" @change="pause" /></label>
      <RoutineEnd v-if="routineEnd" :cl="cl" part="options" />
      <RoutineBreaks v-if="hasBreaks" :cl="cl" editable />
    </template>
    <template v-else-if="open === 'end'">
      <RoutineEnd v-if="routineEnd && repeats" :cl="cl" part="end" />
      <button type="button" class="l del" :disabled="busy" @click="remove">削除する<small>30日のうちは、業務管理の「削除済み」から戻せます</small></button>
    </template>
  </WorkSheet>
</template>
