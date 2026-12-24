<script setup lang="ts">
/**
 * 種類の色のタグ（User 2026-12-02・モック https://claude.ai/artifact/BVynCT6tmqVzc3B5nyPdKG）。
 * 履歴・入出庫・済んだ業務・削除した業務で同じ色を使う。イベントは月のカレンダーの線と同じ色。
 */
defineProps({ kind: { type: String, required: true }, label: { type: String, default: '' } })
const LABEL: Readonly<Record<string, string>> = { stock: '棚卸', order: '発注', in: '入庫', out: '出庫', gone: '破棄', task: 'やること', routine: '定期', event: 'イベント', progress: '進行中', someday: '日付なし', group: '全員完了' }
</script>

<template>
  <span :class="['ktag', kind]">{{ label || LABEL[kind] || kind }}</span>
</template>

<style scoped>
.ktag { flex: none; display: inline-block; font-size: 10.5px; font-weight: 800; line-height: 1.5; padding: 1px 7px; border-radius: 6px; white-space: nowrap; background: #eef2f4; color: #475569; }
.ktag.stock { background: #e0f2f7; color: #0e7490; }
.ktag.order { background: #ffedd5; color: #c2410c; }
.ktag.in { background: #dcfce7; color: #15803d; }
.ktag.out { background: #fee2e2; color: #b91c1c; }
.ktag.gone { background: #e2e8f0; color: #475569; }
.ktag.task, .ktag.someday { background: #ede9fe; color: #6d28d9; }
.ktag.group { background: #ccfbf1; color: #115e59; }
.ktag.routine { background: #dbeafe; color: #1d4ed8; }
.ktag.event { background: #fff7ed; color: #9a3412; box-shadow: inset 0 0 0 1px #fdba74; }
.ktag.progress { background: #e0e7ff; color: #3730a3; }
</style>
