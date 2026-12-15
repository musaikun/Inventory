<script setup lang="ts">
/**
 * ホームのカードの2行目: 担当の名前、メモがあれば線のアイコン、残りの一言（User 2026-12-15）。
 * メモの文はここに出さない（担当をメモに書かなくてよいように、担当は名前で出す）。メモはカードを開いて読む。
 * 並べる中身は services/homeStatus.js（who・memo）と HomeTop の rowSub。
 */
import LineIcon from './LineIcon.vue'

defineProps<{ who?: string, memo?: boolean, sub?: string }>()
</script>

<template>
  <span v-if="who || memo || sub" class="ht-t2 hrs">
    <b v-if="who" class="hrs-who"><LineIcon name="user" size="1.05em" />{{ who }}</b>
    <span v-if="memo" class="hrs-memo" role="img" aria-label="メモあり" title="メモあり"><LineIcon name="note" size="1.05em" /></span>
    <span v-if="sub" class="hrs-sub">{{ sub }}</span>
  </span>
</template>

<style scoped>
.hrs { display: flex; align-items: center; gap: 6px; min-width: 0; }
.hrs-who { display: inline-flex; align-items: center; gap: 2px; flex: none; font-weight: 800; color: var(--primary, #0e7490); }
.hrs-memo { display: inline-flex; flex: none; color: #64748b; }
.hrs-sub { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
