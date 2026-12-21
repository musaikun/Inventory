<script setup lang="ts">
/**
 * 画面の中の切り替え（見せ方・モード）のタブ。共通の形（D-066）: 文字だけのタブと、下を滑る短い線。
 * 横に払って切り替える画面では、指の位置を progress（0〜タブ数-1 の小数）で渡すと線が指についてくる。
 * 新しく切り替えを持つ画面もこれを使う（上にタブ＋横に払う）。
 */
import { computed } from 'vue'

/** タブ1つ（k: 値・label: 字・aria: 読み上げ） */
export interface ModeTab { k: string, label: string, aria?: string }
const props = withDefaults(defineProps<{
  tabs: ModeTab[]
  modelValue: string
  progress?: number | null      // 払っている途中の位置。null なら選んでいるタブ
  color?: string                // 線と選んだ文字の色（モードの色）
  label?: string
}>(), { progress: null, color: '', label: '切り替え' })
const emit = defineEmits(['update:modelValue'])
const idx = computed(() => Math.max(0, props.tabs.findIndex(t => t.k === props.modelValue)))
const pos = computed(() => (props.progress == null ? idx.value : Math.max(0, Math.min(props.tabs.length - 1, props.progress))))
</script>

<template>
  <div class="mt" role="tablist" :aria-label="label" :style="{ '--n': tabs.length, '--p': pos, ...(color ? { '--c': color } : {}) }">
    <button
      v-for="t in tabs" :key="t.k" type="button" role="tab"
      :aria-selected="t.k === modelValue" :aria-label="t.aria || undefined" :class="{ on: t.k === modelValue }"
      @click="emit('update:modelValue', t.k)"
    >{{ t.label }}</button>
    <i :class="['mt-bar', { drag: progress != null }]" aria-hidden="true"></i>
  </div>
</template>

<style scoped>
.mt { position: relative; flex: none; display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); margin: 2px 12px 4px; }
.mt button { border: none; background: none; padding: 10px 4px 12px; font: inherit; font-size: 14px; font-weight: 700; letter-spacing: .02em;
  color: var(--text-muted, #6b8790); cursor: pointer; transition: color .2s; -webkit-tap-highlight-color: transparent; }
.mt button.on { color: var(--c, var(--primary, #0e7490)); font-weight: 800; }
.mt-bar { position: absolute; left: 0; bottom: 4px; width: calc(100% / var(--n)); height: 3px; display: flex; justify-content: center; pointer-events: none;
  transform: translateX(calc(var(--p) * 100%)); transition: transform var(--pt-dur, .26s) var(--pt-ease, ease); }
.mt-bar::after { content: ''; width: 24px; height: 3px; border-radius: 3px; background: var(--c, var(--primary, #0e7490)); transition: background .2s; }
.mt-bar.drag { transition: none; }
@media (prefers-reduced-motion: reduce) { .mt-bar { transition: none; } }
</style>
