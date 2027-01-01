<script setup lang="ts">
/** 「何を追加しますか」のページ。種類のボタンを2列に並べる（端数の1つは横いっぱい）。登録の初めと、途中の「種類を変える」で使う */
import FormPage from './FormPage.vue'
import LineIcon from './LineIcon.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'

export interface Choice { k: string, label: string, icon: string, hint: string }
const props = defineProps<{ title: string, choices: readonly Choice[], back?: string, one?: boolean, none?: string }>()
const emit = defineEmits<{ close: [], pick: [k: string] }>()
/** 次のページと入れ替わるときは、閉じる動き（右へ抜ける）を付けない */
const swap = () => document.querySelector('.wk-g')?.closest('.wf')?.classList.remove('pt-page')
function pick(k: string) { swap(); emit('pick', k) }
function close() { if (props.back) swap(); emit('close') }
useEscapeKey(close)
</script>

<template>
  <FormPage icon="plus" :title="title" :cancel="back || 'キャンセル'" @close="close">
    <div @click.capture="swap"><slot /></div>
    <p v-if="!choices.length && none">{{ none }}</p>
    <div :class="['wk-g', { one }]">
      <button v-for="x in choices" :key="x.k" type="button" :data-k="x.k" @click="pick(x.k)"><LineIcon :name="x.icon" size="20" /><b>{{ x.label }}</b><small>{{ x.hint }}</small></button>
    </div>
  </FormPage>
</template>

<style scoped>
p { margin: 4px 0 8px; font-size: 14px; line-height: 1.6; color: #3f5a62; }
.wk-g { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.wk-g.one { grid-template-columns: minmax(0, 1fr); }
.wk-g button { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; column-gap: 8px; min-height: 64px; padding: 7px 8px; border: 0; border-radius: 14px; background: var(--surface); box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); text-align: left; transition: transform .1s, box-shadow .1s; }
.wk-g button:active { transform: translateY(2px); box-shadow: none; }
.wk-g button:last-child:nth-child(odd) { grid-column: 1 / -1; }
.wk-g :deep(svg) { grid-row: span 2; color: var(--icon); }
b { align-self: end; overflow-wrap: anywhere; font-size: 16px; line-height: 1.3; }
small { align-self: start; font-size: 13px; letter-spacing: -.02em; text-wrap: balance; line-height: 1.35; color: #3f5a62; }
@media (prefers-reduced-motion: reduce) { .wk-g button { transition: none; } }
</style>
