<script setup lang="ts">
/**
 * 下から出る入力のシート。見出し・中身・下に固定の「キャンセル」と「登録／保存」。
 * 業務の登録・編集（TaskAddSheet）とチェック表（ChecklistEditSheet）で同じ形にする（UX-001・User 2027-01-01）
 */
import LineIcon from './LineIcon.vue'

withDefaults(defineProps<{ icon: string, title: string, ok: string, cancel?: string, disabled?: boolean, busy?: boolean, err?: string, locked?: boolean }>(), { cancel: 'キャンセル', err: '' })
const emit = defineEmits<{ close: [], submit: [] }>()
</script>

<template>
  <Teleport to="body">
    <div class="wf-bg pt-fade" @click.self="emit('close')">
      <form class="wf pt-sheet" role="dialog" aria-modal="true" :aria-label="title" @submit.prevent="emit('submit')">
        <header><LineIcon :name="icon" size="21" /><b>{{ title }}</b><slot name="head" /></header>
        <div class="wf-in" :inert="locked || undefined"><slot /></div>
        <p v-if="err" class="wf-err" role="alert">{{ err }}</p>
        <footer>
          <button type="button" :disabled="busy" @click="emit('close')">{{ cancel }}</button>
          <button type="submit" class="wf-ok" :disabled="busy || disabled">{{ ok }}</button>
        </footer>
      </form>
    </div>
  </Teleport>
</template>

<style src="./sheetForm.css"></style>
