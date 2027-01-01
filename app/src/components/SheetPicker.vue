<script setup lang="ts">
/** チェック表を付ける・替える・見る（詳細の「チェック表」のシートの中身。タスクと繰り返しで同じ・UX-001） */
import { computed } from 'vue'
import { sheetOf } from '../composables/workLinks.js'
import { checklistTemplates, type TaskTemplate } from '../composables/useTemplates.js'
import { saveStepsAsChecklist, useStepsToChecklist } from '../composables/stepsToChecklist.js'
import { askConfirm } from '../composables/askConfirm.js'
import type { WorkOpen } from '../composables/workDock.js'

const props = defineProps<{ items?: readonly unknown[] | null, name: string }>()
const emit = defineEmits<{ pick: [t: TaskTemplate], go: [x: WorkOpen], say: [m: string] }>()
const items = computed(() => props.items ?? [])
const now = computed(() => sheetOf(items.value)), others = computed(() => checklistTemplates.value.filter(t => t.id !== now.value?.id))
const canKeep = useStepsToChecklist(items)
async function keep() { const n = await saveStepsAsChecklist(items.value, props.name); if (n) emit('say', `チェック表「${n}」に登録しました`) }
async function pick(t: TaskTemplate) {
  if (items.value.length && !await askConfirm({ title: `「${t.name}」に入れ替えますか？`, body: '今のサブタスクと、付けた✓は無くなります。', ok: '入れ替える' })) return
  emit('pick', t)
}
</script>

<template>
  <button v-if="now" type="button" class="l" @click="emit('go', { type: 'template', id: now.id })">「{{ now.name }}」を見る</button>
  <button v-if="canKeep" type="button" class="l" @click="keep">このサブタスクをチェック表として登録<small>ほかの業務でも使えるようになります</small></button>
  <template v-if="others.length">
    <h4>{{ items.length ? 'ほかのチェック表に入れ替える' : 'チェック表からサブタスクを入れる' }}</h4>
    <button v-for="t in others" :key="t.id" type="button" class="l" @click="pick(t)">{{ t.name }}<small>{{ t.data?.items?.length ?? 0 }}個</small></button>
  </template>
  <p v-else-if="!now">使えるチェック表はまだありません</p>
  <h4>業務管理</h4>
  <button type="button" class="l" @click="emit('go', { type: 'hub', tab: 'sheets' })">チェック表の一覧を見る</button>
</template>
