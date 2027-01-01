<script setup lang="ts">
/** 早い操作のあとの「元に戻す」。どの画面の上にも出す（中身は composables/undoBar.ts） */
import { computed, onUnmounted } from 'vue'
import { undoBar, undoDocks, runUndoBar, clearUndoBar } from '../composables/undoBar.js'
onUnmounted(clearUndoBar)
// 業務の詳細・業務管理では、開いている帯のすぐ上
const up = computed(() => ({ '--undo-up': `${undoDocks.at(-1)?.h ?? 0}px` }))
</script>

<template>
  <Teleport to="body">
    <div v-if="undoBar" class="ub" :style="up" role="status"><span>{{ undoBar.text }}</span><button v-if="undoBar.back" type="button" @click="runUndoBar">{{ undoBar.label }}</button></div>
  </Teleport>
</template>

<style scoped>
.ub { position: fixed; left: 50%; bottom: calc(max(84px + env(safe-area-inset-bottom, 0px), var(--undo-up, 0px) + 10px)); transform: translateX(-50%); z-index: 215; display: flex; align-items: center; gap: 12px; width: max-content; max-width: calc(100vw - 24px); box-sizing: border-box;
  min-height: 56px; padding: 6px 6px 6px 16px; border-radius: 14px; background: #2f3130; color: #fff; font-size: 14px; font-weight: 700; box-shadow: 0 8px 24px rgba(0,0,0,.25); }
.ub > span:only-child { padding-right: 10px; }
.ub button { flex: none; min-height: 44px; border: 0; border-radius: 10px; padding: 0 14px; background: #fff; color: #2f3130; font: inherit; cursor: pointer; }
</style>
