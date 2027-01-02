<script setup lang="ts">
/** 最新の業務を取得できなかった知らせと「再読み込み」（ホーム・業務管理・カレンダーで同じ形）。0件と取り違えないために出す */
const emit = defineEmits<{ retry: [] }>()
</script>

<template>
  <p class="lm" role="alert"><span>最新の業務を取得できませんでした</span><button type="button" @click="emit('retry')">再読み込み</button></p>
</template>

<style scoped>
.lm { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0; font-size: 14px; color: #a43a35; }
button { flex: none; min-height: 44px; padding: 0 4px; border: 0; background: none; font: inherit; font-weight: 700; color: var(--icon); cursor: pointer; }
</style>
