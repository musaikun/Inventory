<script setup lang="ts">
// ゲストの参加の受付: 受け付け中か止めているかと、止める／再開するボタン。
defineProps<{ closed: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <div class="accepting-card" :class="{ closed: closed }">
    <div class="accepting-info">
      <span class="accepting-dot"></span>
      <div>
        <div class="accepting-status">{{ closed ? 'ゲストの受付を止めています' : '参加を受け付け中' }}</div>
        <div class="accepting-sub">{{ closed ? '招待リンク／QRでは入れません。店のスタッフは入れます' : '下の招待リンク／QRを共有して参加してもらいます' }}</div>
      </div>
    </div>
    <button class="accepting-btn" :class="{ reopen: closed }" type="button" @click="emit('toggle')">{{ closed ? '受付を再開' : '受付を止める' }}</button>
  </div>
</template>

<style scoped>
/* ── 参加受付カード ── */
.accepting-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  background: #f0fdf4;
  border: 1.5px solid #86efac;
  border-radius: 12px;
  margin-bottom: 16px;
}
.accepting-info {
  display: flex;
  align-items: center;
  gap: 10px;
}
.accepting-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--success, #22c55e);
  flex-shrink: 0;
  animation: pulse 1.5s ease-in-out infinite;
}
.accepting-status {
  font-size: 13px;
  font-weight: 700;
  color: #166534;
}
.accepting-sub {
  font-size: 11px;
  color: #15803d;
  margin-top: 2px;
}
.accepting-btn {
  flex-shrink: 0;
  padding: 8px 14px;
  font-size: 13px;
  font-weight: 700;
  color: var(--danger, #ef4444);
  background: #fff;
  border: 1.5px solid var(--danger, #ef4444);
  border-radius: 10px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.accepting-btn:active { background: #fef2f2; }
.accepting-card.closed { background: var(--surface-2, #f1f5f9); border-color: var(--border, #cbd5e1); }
.accepting-card.closed .accepting-dot { background: #94a3b8; animation: none; }
.accepting-card.closed .accepting-status, .accepting-card.closed .accepting-sub { color: var(--text-muted, #64748b); }
.accepting-btn.reopen { color: var(--primary, #0e7490); border-color: var(--primary, #0e7490); }
/* 受け付け中の点の脈（scoped の keyframes は部品ごとに名前が変わるので、使う部品に置く） */
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}
</style>
