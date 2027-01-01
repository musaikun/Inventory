<script setup lang="ts">
/** 人が書いた文を出す。中の URL・メール・電話番号は押して開ける（決まりは utils/textLinks.ts） */
import { computed } from 'vue'
import { textParts } from '../utils/textLinks.js'

const props = defineProps<{ text: string }>()
const parts = computed(() => textParts(props.text))
</script>

<template>
  <template v-for="(p, i) in parts" :key="i"><a v-if="p.href" class="lt" :href="p.href" :target="p.href.startsWith('http') ? '_blank' : undefined" rel="noopener noreferrer">{{ p.text }}</a><template v-else>{{ p.text }}</template></template>
</template>

<style scoped>
/* 指で押しやすいよう、行の間まで押せる */
.lt { padding: 6px 0; color: #1d4fa8; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; overflow-wrap: anywhere; }
</style>
