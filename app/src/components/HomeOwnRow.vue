<script setup lang="ts">
/**
 * 自分のみ（非公開）・全員完了の1行と、済んだ業務の1行（UX-001）。今日・繰り返しで同じ形。
 * 付けられないもの（自分の分が済んだ全員完了・閲覧だけの管理者）は › で開く
 */
import LineIcon from './LineIcon.vue'
import HomeBars from './HomeBars.vue'
import type { TodayRow } from '../services/homeToday.js'

defineProps<{ r: TodayRow, busy?: boolean }>()
const emit = defineEmits<{ open: [], check: [] }>()
</script>

<template>
  <button v-if="r.done" type="button" class="ht-card fin" :data-key="r.key" :aria-label="`${r.title}を開く`" @click="emit('open')">
    <span class="ht-nm"><span class="ht-t1"><b>{{ r.title }}</b></span></span><span class="yes" aria-hidden="true"><LineIcon name="check" /></span>
  </button>
  <div v-else :class="['ht-card', r.src]" :data-key="r.key">
    <button type="button" class="ht-nm" :aria-label="`${r.title}を開く`" @click="emit('open')">
      <span class="ht-t1"><b>{{ r.title }}</b></span>
      <span v-if="r.sub" class="ht-t2">{{ r.sub }}</span>
      <HomeBars v-if="r.bars?.length" :bars="r.bars" />
    </button>
    <button v-if="r.markable" type="button" class="ht-ck" :disabled="busy" :aria-label="`${r.title}を済みにする`" @click="emit('check')">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
    </button>
    <span v-else class="ht-to" aria-hidden="true" @click="emit('open')"><LineIcon name="right" /></span>
  </div>
</template>

<style scoped src="./HomeTop.css"></style>
<style scoped>
.yes { flex: none; width: 22px; text-align: center; font-weight: 900; color: #15803d; }
.fin b { color: #526570; text-decoration: line-through; }
</style>
