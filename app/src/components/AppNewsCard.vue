<script setup lang="ts">
/** アプリからのお知らせ1件（ホームの「お知らせ」の中・useAppNews） */
import type { AppNews } from '../composables/useAppNews.js'
defineProps<{ news: AppNews }>()
const emit = defineEmits<{ confirm: [] }>()
</script>

<template>
  <article class="an">
    <b>{{ news.title }}</b>
    <p>{{ news.body }}</p>
    <footer>
      <a :href="news.href" target="_blank" rel="noopener">{{ news.link }}</a>
      <button type="button" @click="emit('confirm')">確認しました</button>
    </footer>
  </article>
</template>

<style scoped>
.an { padding: 10px 6px; overflow-wrap: anywhere; }
b { font-size: 15px; }
p { margin: 4px 0; font-size: 14px; line-height: 1.6; }
footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
a, button { display: inline-flex; align-items: center; min-height: 44px; font: inherit; font-size: 14px; font-weight: 700; color: #07536a; }
button { padding: 0 14px; border: 0; border-radius: 12px; background: #fff; cursor: pointer; }
</style>
