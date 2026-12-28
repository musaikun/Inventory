<script setup lang="ts">
// 長押しメニュー（LINE風: 返信 / 送信取り消し）。取り消しは自分のメッセージだけ。
import LineIcon from './LineIcon.vue'

defineProps<{ text: string; mine: boolean }>()
const emit = defineEmits<{ reply: []; unsend: []; close: [] }>()
</script>

<template>
  <div class="action-overlay pt-fade" @click.self="emit('close')">
    <div class="action-sheet pt-sheet">
      <div class="action-preview">{{ text }}</div>
      <button class="action-item" @click="emit('reply')"><LineIcon name="undo" /> 返信</button>
      <button
        v-if="mine"
        class="action-item danger"
        @click="emit('unsend')"
      ><LineIcon name="trash" /> 送信を取り消す</button>
      <button class="action-item cancel" @click="emit('close')">キャンセル</button>
    </div>
  </div>
</template>

<style scoped>
/* ── 長押しメニュー ── */
.action-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.35);
  z-index: 600;
  display: flex;
  align-items: flex-end;
}
.action-sheet {
  width: 100%;
  background: #fff;
  border-radius: 18px 18px 0 0;
  padding: 8px 12px calc(10px + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.action-preview {
  font-size: 12px;
  color: var(--text-muted);
  padding: 10px 12px 8px;
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-bottom: 4px;
}
.action-item {
  width: 100%;
  padding: 14px 12px;
  background: none;
  border: none;
  border-radius: 10px;
  font-size: 15px;
  font-weight: 700;
  color: var(--text);
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.action-item:active { background: #edf5f7; }
.action-item.danger { color: var(--danger, #dc2626); }
.action-item.cancel { color: var(--text-muted); text-align: center; }
</style>
