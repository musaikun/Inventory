<script setup lang="ts">
/** 「完了タスクをもう一度」のページ（UX-001）。済んだ業務から1つ選ぶと、同じ中身の登録の画面が開く */
import { computed, ref } from 'vue'
import FormPage from './FormPage.vue'
import WorkItems from './WorkItems.vue'
import { aliveTasks } from '../composables/useTasks.js'
import { isMeId } from '../composables/useDeviceId.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { againItems, againTemplate, againWords } from '../services/workAgain.js'

const emit = defineEmits<{ close: [], pick: [template: ReturnType<typeof againTemplate>] }>()
const q = ref(''), list = computed(() => againItems(aliveTasks.value, q.value))
function pick(id: string) { const t = list.value.find(x => x.id === id); if (t) emit('pick', againTemplate(t, isMeId(t.createdById))) }
useEscapeKey(() => emit('close'))
</script>

<template>
  <FormPage icon="history" title="完了タスクをもう一度" cancel="戻る" @close="emit('close')">
    <template #top><input v-model="q" type="search" class="wf-t" aria-label="名前で探す" placeholder="名前で探す" autocomplete="off" enterkeyhint="search" @keydown.enter.prevent /></template>
    <WorkItems label="完了したタスク" :items="list.map(t => ({ id: t.id, text: t.text, sub: againWords(t), go: true }))" :none="q.trim() ? '見つかりません' : '完了したタスクはまだありません'" @pick="pick" />
  </FormPage>
</template>
