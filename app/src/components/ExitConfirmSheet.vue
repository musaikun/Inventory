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

<style scoped src="./nameModal.css"></style>
<style scoped>
/* 終了確認は、どのレイヤーが開いていても最前面に出す */
.exit-modal-overlay { z-index: 4000; }
.exit-modal-ok { background: var(--danger); }
</style>
