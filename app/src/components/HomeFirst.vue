<script setup lang="ts">
/** 登録した直後のホームに出す最初の一歩（品目の用意）。品目が入るか「今はしない」で消える（User 2026-11-13・2027-01-02） */
defineProps<{ canImport: boolean, canCount: boolean }>()
const emit = defineEmits<{ import: [], count: [], hide: [] }>()
</script>

<template>
  <section class="ht-first" aria-label="はじめに">
    <b>まず、品目を用意します</b>
    <button type="button" class="off" @click="emit('hide')">今はしない</button>
    <small>{{ canImport && canCount ? '今ある表を取り込むか、数えながらその場で登録できます。' : canImport ? '今ある表を取り込めます。' : '数えながらその場で登録できます。' }}</small>
    <div class="ht-first-acts">
      <button v-if="canImport" type="button" class="pri" @click="emit('import')">ファイルから取り込む<small>CSV・Excel・PDF</small></button>
      <button v-if="canCount" type="button" :class="{ pri: !canImport }" @click="emit('count')">数えながら登録する<small>棚卸を始める</small></button>
    </div>
  </section>
</template>

<style scoped>
.ht-first { margin: 0; padding: 14px; border-radius: 14px; background: var(--surface, #fff); box-shadow: 0 1px 4px rgba(0,0,0,.05); display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 4px 8px; }
.ht-first > b { font-size: 15px; font-weight: 800; color: var(--text); }
.ht-first > small { font-size: 13px; color: var(--text-muted); line-height: 1.6; }
.ht-first-acts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
.ht-first-acts button { min-height: 56px; border-radius: 14px; border: 1px solid var(--border, #d6e6ea); background: var(--surface, #fff); color: var(--text); font-size: 14px; font-weight: 800; cursor: pointer; display: grid; gap: 2px; align-content: center; padding: 6px 8px; }
.ht-first-acts button.pri { border: none; background: var(--grad-btn); color: var(--on-grad); }
.ht-first-acts button small { font-size: 12px; font-weight: 700; opacity: .8; }
.ht-first > small, .ht-first-acts { grid-column: 1 / -1; }
.off { min-height: 44px; margin: -12px -6px -10px 0; padding: 0 6px; border: 0; background: none; color: var(--icon); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
</style>
