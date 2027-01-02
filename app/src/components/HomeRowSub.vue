<script setup lang="ts">
/**
 * ホームの業務の2行目。いつも「時刻（遅れは赤） → 担当 → そのほか」の順で、アイコンも札も使わない（User 2026-12-28「一つのタスクで散らかっている」）。
 * メモや繰り返しは出さず、詳細の画面にまとめる。並べる中身は HomeTop の card。進行中だけ、先頭に「だれが・いつから」（lead）を出す。
 */
defineProps<{ lead?: string, time?: string, tone?: string, who?: string, sub?: string }>()
</script>

<template>
  <span v-if="lead || time || who || sub" class="ht-t2 hrs">
    <span v-if="lead" class="hrs-lead">{{ lead }}</span>
    <span v-if="time" :class="['hrs-time', tone]">{{ time }}</span>
    <span v-if="who" class="hrs-who">{{ who }}</span>
    <span v-if="sub" class="hrs-sub">{{ sub }}</span>
  </span>
</template>

<style scoped>
.hrs { display: flex; flex-wrap: wrap; column-gap: 12px; min-width: 0; font-variant-numeric: tabular-nums; }
.hrs-lead { font-weight: 700; color: var(--icon); }
.hrs-time.late { font-weight: 700; color: #a11d1d; }
.hrs-sub { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
</style>
