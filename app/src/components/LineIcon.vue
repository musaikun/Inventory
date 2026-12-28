<script setup lang="ts">
/**
 * 線のアイコン（User決定 2026-11-05: 絵文字のアイコンはやめて、全部ラインアイコンに）。
 * 形は Lucide（ISC ライセンス・lucide-vue-next）。色は文字の色（currentColor）、大きさは文字に合わせる（1.15em）。
 * 使い方: <LineIcon name="clipboard" />。名前は下の ICONS のキー
 */
import { computed, type Component } from 'vue'
import { ICONS } from '../utils/lineIcons.js'
import { toneOf } from '../utils/iconTone'

const props = defineProps({
  name: { type: String, required: true },
  size: { type: [String, Number], default: '1.15em' },
  stroke: { type: [String, Number], default: 2 },
  tone: { type: Boolean, default: false },   // 名前ごとの色を付ける（付けなければ文字の色）
})
const ICON_OF: Readonly<Record<string, Component | undefined>> = ICONS
const comp = computed(() => ICON_OF[props.name] ?? null)
</script>

<template>
  <component :is="comp" v-if="comp" class="li-ic" :data-ic="name" :size="size" :stroke-width="stroke" :style="tone ? { color: toneOf(name) } : undefined" aria-hidden="true" focusable="false" />
</template>

<style scoped>
.li-ic { display: inline-block; vertical-align: -0.2em; flex: none; }
.lucide-star-icon { fill: #f0bd45; }
</style>
