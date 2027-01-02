<script setup lang="ts">
/**
 * ホームの一覧の中の区分（引き受けられる・担当者未定・自分以外・完了済み）。見出しと件数はいつも出し、押すと中身を開閉する（UX-001・User 2026-12-28）。
 * 閉じていても分かるよう、遅れがあれば「!」、まだ開いていないものがあれば「新」を出し、遅れの件数は赤くする
 */
import { useHomeOpen, type HomeSectionKey } from '../composables/homeOpen.js'

const props = withDefaults(defineProps<{
  k: HomeSectionKey
  title: string
  n: number            // 中にある数
  note?: string        // 見出しに添える一言（進行中 1）
  late?: boolean
  fresh?: boolean      // まだ開いていないものがある
}>(), { late: false, fresh: false, note: '' })
const { isOpen, toggle } = useHomeOpen(props.k)
</script>

<template>
  <section class="sub" :aria-label="title">
    <!-- 開閉はブラウザ（動きは utils/fold.ts）。ここは初めの状態と、覚えることだけ -->
    <details :open="isOpen()">
      <summary class="hs-h" @click="toggle"><b>{{ title }}</b><small v-if="note">{{ note }}</small>
        <em v-if="late" class="al" role="img" aria-label="対応が必要なものがあります">!</em><em v-if="fresh" role="img" aria-label="新しいものがあります">新</em><i :class="{ late }" role="img" :aria-label="`${n}件${late ? '・遅れあり' : ''}`">{{ n }}</i></summary>
      <div class="hs-in"><slot /></div>
    </details>
  </section>
</template>

<style scoped>
.sub { min-width: 0; border-top: 1px solid var(--ln); }
.hs-h { display: flex; align-items: center; gap: 8px; min-height: 44px; box-sizing: border-box; color: var(--text); list-style: none; cursor: pointer; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
.hs-h::-webkit-details-marker { display: none; }
.hs-h::after { content: ''; flex: none; width: 7px; height: 7px; margin: -4px 7px 0 1px; border: solid #526570; border-width: 0 2px 2px 0; transform: rotate(45deg); transition: transform .28s, margin .28s; }
details[open]:not(.folding) > .hs-h::after { margin-top: 5px; transform: rotate(225deg); }
.hs-h b { padding-left: 3px; font-size: 14px; font-weight: 700; }
.hs-h small { font-size: 13px; font-weight: 700; color: var(--icon); }
.hs-h em { flex: none; height: 20px; min-width: 20px; box-sizing: border-box; padding: 0 5px; border-radius: 10px; background: var(--accent); color: var(--on-accent); font-style: normal; font-size: 12px; font-weight: 800; line-height: 20px; text-align: center; }
.hs-h em + em { margin-left: -3px; }
.hs-h em.al { background: #c2362f; color: #fff; }
.hs-h i { margin-left: auto; font-style: normal; font-size: 14px; font-weight: 700; font-variant-numeric: tabular-nums; }
.hs-h i.late { color: #a3231f; }
.hs-in { display: grid; min-width: 0; }
@media (prefers-reduced-motion: reduce) { .hs-h::after { transition: none; } }
</style>
