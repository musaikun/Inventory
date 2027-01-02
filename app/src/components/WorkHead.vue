<script setup lang="ts">
/** 業務の画面の上（UX-001）: 種類 → 名前（下に紺の線）。詳細・業務管理・カレンダー・記録で同じ形 */
import LineIcon from './LineIcon.vue'

withDefaults(defineProps<{ icon: string, kind: string, title: string, count?: string, done?: boolean }>(), { count: '', done: false })
</script>

<template>
  <div class="wh">
    <div class="wp-kind"><LineIcon :name="icon" size="17" />{{ kind }}</div>
    <h2 :class="{ done }">{{ title }}<small v-if="count">{{ count }}</small></h2>
  </div>
</template>

<style scoped>
.wp-kind { display: flex; align-items: center; gap: 6px; font-size: 14px; font-weight: 700; color: var(--icon); }
.wp-kind :deep(svg) { fill: none; }
h2 { display: flex; align-items: baseline; gap: 10px; margin: 0; padding: 4px 0 8px; border-bottom: 2px solid #24458c; font-size: 19px; font-weight: 800; line-height: 1.4; overflow-wrap: anywhere; }
h2.done { color: #526570; text-decoration: line-through; }
h2 small { flex: none; font-size: 14px; font-weight: 700; }
</style>
