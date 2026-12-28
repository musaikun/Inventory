<script setup lang="ts">
import LineIcon from './LineIcon.vue'
// 品目の表の上の「N / M 件入力済み」の行。入力画面以外（在庫の閲覧など）は親が既定のスロットで差し替える。
// InventoryTable.vue から分けた（REF-001）
defineProps<{ filled: number; total: number; preview?: boolean; tappable?: boolean; orderMode?: boolean }>()
const emit = defineEmits<{ tap: [] }>()
</script>

<template>
  <div class="section-header">
    <!-- 連続入力は常にON（User決定 2026-10-17・トグルは外した） -->
    <div></div>
    <div class="header-right">
      <slot>
        <button v-if="!preview && tappable" type="button" class="progress progress-tap" title="自分の変更履歴を見る" @click="emit('tap')">
          <strong>{{ filled }}</strong> / {{ total }} 件{{ orderMode ? '確認済み' : '入力済み' }}<span class="progress-more" aria-hidden="true"><LineIcon name="right" /></span>
        </button>
        <span v-else-if="!preview" class="progress">
          <strong>{{ filled }}</strong> / {{ total }} 件{{ orderMode ? '確認済み' : '入力済み' }}
        </span>
      </slot>
    </div>
  </div>
</template>

<style scoped>
/* .progress-tap は .progress より前に置く（同じ強さ。文字の大きさと色は .progress が勝つ） */
.progress-tap { border: none; background: none; font: inherit; color: inherit; cursor: pointer; padding: 4px 2px; }
.progress-more { margin-left: 4px; color: var(--primary); font-weight: 800; }

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 4px 10px;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.progress {
  font-size: 12px;
  color: var(--text-muted);
}

.progress strong {
  color: var(--primary);
  font-weight: 700;
}
</style>
