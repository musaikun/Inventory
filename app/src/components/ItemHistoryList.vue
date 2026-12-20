<script setup lang="ts">
// 数量シートの、この品目の変更履歴（新しい順）。開け閉めは品目名の下のチップが持つ
defineProps<{ entries: readonly HistoryEntry[]; open: boolean }>()

export interface HistoryEntry {
  id: string | number
  ingredient?: string
  action: string
  enteredBy?: string
  timestamp: number | string
  delta?: number | string
  unit?: string
  totalQty?: number | string
}

function formatHistoryTime(ts: number | string) {
  const d = new Date(ts)
  return d.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })
}

function formatAction(action: string) {
  if (action === 'new')       return '登録'
  if (action === 'add')       return '追加'
  if (action === 'overwrite') return '上書'
  if (action === 'remove')    return '削除'
  if (action === 'flag_recount')   return '印 付'
  if (action === 'unflag_recount') return '印 解'
  return action
}
</script>

<template>
  <div class="history-accordion">
    <div v-if="open" class="history-list">
      <div
        v-for="entry in [...entries].reverse()"
        :key="entry.id"
        class="history-row"
      >
        <span class="h-name">{{ entry.enteredBy || '—' }}</span>
        <span class="h-time">{{ formatHistoryTime(entry.timestamp) }}</span>
        <span class="h-qty">{{ entry.action === 'remove' ? '—' : `${entry.delta}${entry.unit}` }}</span>
        <span class="h-action" :class="`action-${entry.action}`">{{ formatAction(entry.action) }}</span>
        <span class="h-total">計{{ entry.totalQty }}{{ entry.unit }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 変更履歴アコーディオン */
.history-accordion {
  margin-bottom: 10px;
  border: 1.5px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
}

.history-list {
  background: #fff;
  max-height: 160px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.history-row {
  display: grid;
  grid-template-columns: 4em 3em 4em 2em 4em;
  align-items: center;
  gap: 4px;
  padding: 5px 10px;
  font-size: 12px;
  border-top: 1px solid #edf5f7;
}

.history-row:first-child { border-top: none; }

.h-name  { font-weight: 700; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.h-time  { color: var(--text-muted); }
.h-qty   { text-align: right; font-weight: 600; color: var(--text); }
.h-action { text-align: center; font-size: 11px; font-weight: 700; border-radius: 4px; padding: 1px 4px; }
.h-total { color: var(--text-muted); font-size: 11px; }

.action-new       { background: #d1fae5; color: #065f46; }
.action-add       { background: var(--primary-soft); color: var(--primary-deep); }
.action-overwrite { background: #fef9c3; color: #854d0e; }
.action-remove    { background: #fee2e2; color: #991b1b; }
.action-flag_recount   { background: #ffedd5; color: #9a3412; }
.action-unflag_recount { background: #edf5f7; color: #3d5a62; }
</style>
