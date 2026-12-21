<script setup lang="ts">
// 完了した棚卸の変更履歴（新しい順）。詳細画面と共有の閲覧画面で同じものを出す。
import { toEpochMs } from '../services/participantStats.js'
import { auditActionLabel, auditActionClass } from '../utils/auditAction.js'
import { isRecord } from '../composables/configShape.js'
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  entries?: unknown[]   // 新しい順に並べたもの（snapshotAuditLog）
}>(), { entries: () => [] })
// 記録の1行は端末から来た値。操作の名前だけ文字にそろえ、ほかはそのまま出す
const rows = computed(() => props.entries.map((e): Record<string, unknown> & { action: string } => {
  const r: Record<string, unknown> = isRecord(e) ? e : {}
  return { ...r, action: typeof r.action === 'string' ? r.action : '' }
}))

// server を経由すると数値の時刻が文字列で返ることがあり、そのまま Date に渡すと
// Invalid Date になる。toEpochMs で数値へ揃えてから整形する。
function fmtTime(ts: unknown) {
  const ms = toEpochMs(ts)
  if (ms == null) return ''
  return new Date(ms).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })
}

const isFlag = (action: string) => action === 'flag_recount' || action === 'unflag_recount'
</script>

<template>
  <div v-if="!rows.length" class="empty-msg">変更履歴がありません</div>
  <div v-for="entry in rows" :key="String(entry.id)" class="log-entry">
    <div class="log-left">
      <span class="log-time">{{ fmtTime(entry.timestamp) }}</span>
      <span class="log-person">{{ entry.enteredBy || '—' }}</span>
    </div>
    <div class="log-right">
      <div class="log-item">{{ entry.ingredient }}</div>
      <div class="log-detail">
        <span :class="['action-badge', auditActionClass(entry.action)]">{{ auditActionLabel(entry.action) }}</span>
        <span v-if="entry.totalQty != null && !isFlag(entry.action)" class="log-qty">
          {{ entry.totalQty }}{{ entry.unit }}
        </span>
        <span v-if="entry.delta && entry.action === 'add'" class="log-delta">+{{ entry.delta }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.empty-msg { text-align: center; color: var(--text-muted, #4c6a72); font-size: 13px; padding: 32px 16px; }
.log-entry {
  display: flex;
  gap: 10px;
  background: white;
  border-radius: 12px;
  padding: 10px 14px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
}
.log-left {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  flex-shrink: 0;
  min-width: 64px;
}
.log-time { font-size: 12px; font-weight: 700; color: var(--text-primary, #12303a); font-variant-numeric: tabular-nums; }
.log-person {
  font-size: 11px;
  color: var(--text-muted, #4c6a72);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 64px;
}
.log-right { flex: 1; min-width: 0; }
.log-item {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary, #12303a);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-bottom: 4px;
}
.log-detail { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.action-badge { font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 20px; }
.act-new     { background: #dcfce7; color: #15803d; }
.act-add     { background: var(--primary-soft); color: var(--primary-deep); }
.act-over    { background: #fef9c3; color: #854d0e; }
.act-remove  { background: #fee2e2; color: #b91c1c; }
.act-flag    { background: #fff7ed; color: #9a3412; }
.log-qty { font-size: 13px; font-weight: 700; color: var(--text-primary, #12303a); }
.log-delta { font-size: 11px; color: var(--primary, var(--primary-bright)); font-weight: 600; }
</style>
