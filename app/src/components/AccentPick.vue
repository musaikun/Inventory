<script setup lang="ts">
/** ボタンの色を選ぶ（設定の「この端末」）。押すとその場で全画面の色が変わる */
import LineIcon from './LineIcon.vue'
import { ACCENTS, accent, setAccent } from '../composables/useAccent'
</script>

<template>
  <div class="ap" role="radiogroup" aria-label="ボタンの色">
    <button v-for="a in ACCENTS" :key="a.id" type="button" role="radio" :aria-checked="accent === a.id" @click="setAccent(a.id)">
      <i :class="a.id"><LineIcon v-if="accent === a.id" name="check" size="18" :stroke="3" /></i>{{ a.label }}
    </button>
  </div>
</template>

<style scoped>
.ap { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); padding: 0 8px 10px; }
.ap button { display: grid; justify-items: center; gap: 4px; padding: 6px 0; border: 0; background: none; color: var(--text); font: inherit; font-size: 12.5px; font-weight: 700; cursor: pointer; }
.ap i { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; color: #fff; }
.ap button[aria-checked=true] i { box-shadow: 0 0 0 2px #fff, 0 0 0 4px var(--text); }
/* 見本の色。値は style.css の --accent と同じ（テストで照らす） */
.mustard { background: #e8b23a; }
.ap .mustard { color: #2b2925; }
.crimson { background: #8f2f45; }
.grass { background: #617a1b; }
.brown { background: #7a5236; }
.ink { background: #2f3130; }
</style>
