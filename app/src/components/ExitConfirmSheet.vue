<script setup lang="ts">
// アプリの終了の確認。戻るで最後の1枚まで来たときだけ出る（App.vue から移した・TS-001 段階A）
const emit = defineEmits(['cancel', 'confirm'])
</script>

<template>
  <div class="name-modal-overlay exit-modal-overlay" @click.self="emit('cancel')">
    <div class="name-modal-sheet" role="dialog" aria-modal="true" aria-label="アプリを終了しますか？">
      <div class="sheet-handle"></div>
      <div class="name-modal-title">アプリを終了しますか？</div>
      <div class="name-modal-prev">入力した内容は保存されています</div>
      <div class="name-modal-actions">
        <button class="btn btn-secondary" @click="emit('cancel')">キャンセル</button>
        <button class="btn btn-primary exit-modal-ok" @click="emit('confirm')">終了する</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 終了確認は、どのレイヤーが開いていても最前面に出す */
.exit-modal-overlay { z-index: 4000; }
.exit-modal-ok { background: var(--danger); }

/* 下からのシート（components/NameModal.vue と同じ形） */
.name-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.5);
  z-index: 3000;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.name-modal-sheet {
  background: #fff;
  border-radius: 20px 20px 0 0;
  padding: 20px 20px 40px;
  width: 100%;
  max-width: 480px;
  box-shadow: 0 -4px 24px rgba(0,0,0,0.15);
  animation: pt-up var(--pt-dur) var(--pt-ease);   /* 下から（D-066・style.css） */
}

.name-modal-title {
  font-size: 16px;
  font-weight: 800;
  color: var(--text);
  margin-bottom: 14px;
  text-align: center;
}

.name-modal-prev {
  font-size: 12px;
  color: var(--text-muted);
  text-align: center;
  margin-bottom: 10px;
}

.name-modal-actions {
  display: flex;
  gap: 10px;
}

.name-modal-actions .btn {
  flex: 1;
  padding: 14px;
  font-size: 15px;
}
</style>
