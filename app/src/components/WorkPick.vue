<script setup lang="ts">
/** 「お気に入りから追加」「完了タスクをもう一度」のページ（UX-001）。名前で探して1つ選ぶと、同じ中身の登録の画面が開く */
import { computed, ref } from 'vue'
import FormPage from './FormPage.vue'
import WorkItems, { type WorkItem } from './WorkItems.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'

const props = defineProps<{ icon: string, title: string, items: readonly WorkItem[], none: string }>()
const emit = defineEmits<{ close: [], pick: [id: string] }>()
const MAX = 50
const q = ref(''), word = computed(() => q.value.trim().toLowerCase())
const list = computed(() => props.items.filter(x => x.text.toLowerCase().includes(word.value)).slice(0, MAX))
useEscapeKey(() => emit('close'))
</script>

<template>
  <FormPage :icon="icon" :title="title" cancel="戻る" @close="emit('close')">
    <template #top><div class="q"><input v-model="q" type="search" class="wf-t" aria-label="名前で探す" placeholder="名前で探す" autocomplete="off" enterkeyhint="search" @keydown.enter.prevent /></div></template>
    <WorkItems :label="title" :items="list" :none="word ? '見つかりません' : none" @pick="id => emit('pick', id)" />
  </FormPage>
</template>

<style scoped>
.q { padding-top: 14px; }
</style>
