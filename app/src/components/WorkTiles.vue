<script setup lang="ts">
/** 帯のボタンの並び（3つずつ）。押せないものは平らな枠で残す。つながっているものは状態を緑で出す */
import LineIcon from './LineIcon.vue'
import type { DockTile } from '../composables/workDock.js'

defineProps<{ tiles: readonly DockTile[], label: string }>()
</script>

<template>
  <div class="wd-g" role="group" :aria-label="label">
    <button v-for="t in tiles" :key="t.k" type="button" :data-k="t.k" :class="{ on: t.on }" :disabled="!t.run" :aria-pressed="t.pressed" @click="t.run?.()">
      <span>{{ t.label }}</span><b v-if="t.n != null">{{ t.n }}</b><i v-else>{{ t.sub }}</i><LineIcon :name="t.icon" size="19" />
    </button>
  </div>
</template>

<style scoped>
button { font: inherit; border: 0; cursor: pointer; }
.wd-g { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.wd-g button { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-content: space-between; min-height: 60px; box-sizing: border-box; padding: 6px 10px 7px 11px; border-radius: 14px; background: var(--surface); color: var(--text); text-align: left; box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); transition: transform .1s, box-shadow .1s; }
.wd-g span { grid-column: 1 / -1; font-size: 14px; font-weight: 700; line-height: 1.3; letter-spacing: -.02em; white-space: nowrap; }
.wd-g b { font-size: 23px; line-height: 1; font-variant-numeric: tabular-nums; }
.wd-g i { align-self: end; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-style: normal; font-size: 13px; font-weight: 700; line-height: 1.3; color: #3f5a62; }
.wd-g .on i { color: #1b6b3a; }
.wd-g :deep(svg) { align-self: end; color: var(--icon); fill: none; }
.wd-g button:active { transform: translateY(2px); box-shadow: none; }
.wd-g button:disabled { transform: none; background: none; box-shadow: inset 0 0 0 1.5px #cad8de; color: #566b74; cursor: default; }
.wd-g button:disabled :deep(svg) { opacity: .5; }
.wd-g [aria-pressed=true], .wd-g [aria-pressed=true]:disabled { background: #24458c; color: #fff; box-shadow: 0 2px 0 #142c5e; }
.wd-g [aria-pressed=true] :is(i, b), .wd-g [aria-pressed=true] :deep(svg) { color: #fff; opacity: 1; }
@media (prefers-reduced-motion: reduce) { .wd-g button { transition: none; } }
</style>
