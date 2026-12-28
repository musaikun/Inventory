<script setup lang="ts">
import LineIcon from './LineIcon.vue'
// ルームの参加者。押すとその人の変更履歴へ（親が開いて招待を閉じる）。
// 名前は参加者の情報から来るので unknown のまま出す。押したら同じもの（actorId なども付いたまま）を返す
export interface SyncPerson { id: string; name: unknown; isMe: boolean; isDone: boolean }

defineProps<{ people: readonly SyncPerson[] }>()
const emit = defineEmits<{ view: [person: SyncPerson] }>()
</script>

<template>
  <div class="participants-section">
    <div class="participants-title">参加者（{{ people.length }}名）</div>
    <div class="participants-list">
      <button v-for="p in people" :key="p.id" class="participant-item" title="タップで変更履歴を見る" @click="emit('view', p)">
        <span class="participant-dot" :class="{ me: p.isMe, done: p.isDone }"></span>
        <span class="participant-name">{{ p.name }}</span>
        <span v-if="p.isMe" class="participant-me">あなた</span>
        <span v-if="p.isDone" class="participant-status done"><LineIcon name="check" /> 完了</span>
        <span v-else class="participant-status working">作業中</span>
        <span class="participant-chevron"><LineIcon name="right" /></span>
      </button>
    </div>
  </div>
</template>

<style scoped>
/* ── 参加者リスト ── */
.participants-section {
  margin-bottom: 16px;
}
.participants-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-muted);
  margin-bottom: 8px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.participants-list {
  border: 1.5px solid var(--border);
  border-radius: 10px;
  background: #f6fafb;
  overflow: hidden;
}
.participant-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border: none;
  border-bottom: 1px solid var(--border);
  font-size: 14px;
  width: 100%;
  background: none;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.participant-item:last-child { border-bottom: none; }
.participant-item:active { background: #edf5f7; }
.participant-chevron {
  margin-left: auto;
  color: var(--text-muted, #587076);
  font-size: 18px;
  font-weight: 700;
}
.participant-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--text-muted);
  flex-shrink: 0;
}
.participant-dot.me { background: var(--accent-ink); }
.participant-dot.done { background: var(--success, #22c55e); }
.participant-name { flex: 1; font-weight: 600; }
.participant-me {
  font-size: 11px;
  font-weight: 700;
  color: var(--primary);
  background: var(--primary-weak);
  padding: 2px 8px;
  border-radius: 6px;
}
.participant-status {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 6px;
  white-space: nowrap;
}
.participant-status.done {
  color: #166534;
  background: #dcfce7;
}
.participant-status.working {
  color: var(--text-muted);
  background: #edf5f7;
}
</style>
