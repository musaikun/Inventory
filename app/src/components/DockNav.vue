<script setup lang="ts">
/** 帯の上の段の真ん中: 前・今日・次（カレンダーの月と日・繰り返しの記録）。いつも3つとも同じ場所に置く（UX-001・共通ルール） */
import LineIcon from './LineIcon.vue'

withDefaults(defineProps<{ unit: '月' | '日', now: boolean, label?: string }>(), { label: '今日' })
const emit = defineEmits<{ step: [n: number], today: [] }>()
</script>

<template>
  <div class="dn" role="group" :aria-label="`${unit}を送る`">
    <button type="button" :aria-label="`前の${unit}`" @click="emit('step', -1)"><LineIcon name="up" size="20" stroke="2.6" /></button>
    <button type="button" :disabled="now" @click="emit('today')">{{ label }}</button>
    <button type="button" :aria-label="`次の${unit}`" @click="emit('step', 1)"><LineIcon name="down" size="20" stroke="2.6" /></button>
  </div>
</template>

<style scoped>
.dn { grid-column: 2; display: flex; }
button { display: grid; place-items: center; min-width: 44px; height: 44px; padding: 0; border: 0; background: none; color: var(--icon); font: inherit; font-size: 14.5px; font-weight: 700; white-space: nowrap; cursor: pointer; }
button:active { opacity: .6; }
button:disabled { color: #6b8089; font-weight: 500; cursor: default; }
</style>
