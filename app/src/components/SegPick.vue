<script setup lang="ts">
/** 一覧の上の切り替え（期間・状態・履歴の種類）。1回押せば替わり、数と並びを変えない。業務管理のどこでも同じ形（UX-001） */
defineProps<{ options: readonly { k: string, label: string }[], label: string, cols: number }>()
const model = defineModel<string>({ required: true })
</script>

<template>
  <div class="sgp" role="group" :aria-label="label" :style="{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }">
    <button v-for="x in options" :key="x.k" type="button" :data-k="x.k" :aria-pressed="model === x.k" @click="model = x.k">{{ x.label }}</button>
  </div>
</template>

<style scoped>
.sgp { display: grid; gap: 6px; margin-top: 10px; }
button { min-height: 46px; padding: 4px; border: 0; border-radius: 12px; background: var(--surface); color: var(--text); font: inherit; font-size: 14px; font-weight: 700; line-height: 1.25; text-wrap: balance; cursor: pointer; }
button[aria-pressed=true] { background: #24458c; color: #fff; }
</style>
