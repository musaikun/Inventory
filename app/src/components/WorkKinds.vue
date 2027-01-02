<script setup lang="ts">
/** 「何を追加しますか」のページ。種類のボタンを縦に並べる。いつも一番上の同じ場所に置き、続き・お気に入りはその下。登録の初めと、途中の「種類を変える」で使う */
import FormPage from './FormPage.vue'
import LineIcon from './LineIcon.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'

export interface Choice { k: string, label: string, icon: string, hint: string }
const props = defineProps<{ title: string, choices: readonly Choice[], back?: string }>()
const emit = defineEmits<{ close: [], pick: [k: string] }>()
/** 次のページと入れ替わるときは、閉じる動き（右へ抜ける）を付けない */
const swap = () => document.querySelector('.wk-g')?.closest('.wf')?.classList.remove('pt-page')
function pick(k: string) { swap(); emit('pick', k) }
function close() { if (props.back) swap(); emit('close') }
useEscapeKey(close)
</script>

<template>
  <FormPage icon="plus" :title="title" :cancel="back || 'キャンセル'" @close="close">
    <div class="wk-g">
      <button v-for="x in choices" :key="x.k" type="button" :data-k="x.k" @click="pick(x.k)"><LineIcon :name="x.icon" size="20" /><b>{{ x.label }}</b><small>{{ x.hint }}</small><LineIcon name="right" size="18" /></button>
    </div>
    <div @click.capture="swap"><slot /></div>
  </FormPage>
</template>

<style scoped>
.wk-g { display: grid; gap: 10px; }
.wk-g button { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; column-gap: 12px; min-height: 72px; padding: 8px 14px; border: 0; border-radius: 14px; background: var(--surface); box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); text-align: left; transition: transform .1s, box-shadow .1s; }
.wk-g button:active { transform: translateY(2px); box-shadow: none; }
.wk-g :deep(svg) { grid-row: 1 / span 2; color: var(--icon); }
.wk-g :deep(svg:last-child) { grid-column: 3; }
b { grid-area: 1 / 2; align-self: end; overflow-wrap: anywhere; font-size: 17px; line-height: 1.3; }
small { grid-area: 2 / 2; align-self: start; font-size: 14px; line-height: 1.35; color: #3f5a62; }
@media (prefers-reduced-motion: reduce) { .wk-g button { transition: none; } }
</style>
