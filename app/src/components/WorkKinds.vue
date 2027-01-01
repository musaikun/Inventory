<script setup lang="ts">
/** 「何を追加しますか」。種類のボタンを2列に並べる（端数の1つは横いっぱい）。登録の初めと、途中の「種類を変える」で使う */
import LineIcon from './LineIcon.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'

export interface Choice { k: string, label: string, icon: string, hint: string }
defineProps<{ title: string, choices: readonly Choice[], back?: string, one?: boolean, none?: string }>()
const emit = defineEmits<{ close: [], pick: [k: string] }>()
useEscapeKey(() => emit('close'))
</script>

<template>
  <Teleport to="body">
    <div class="wk-bg pt-fade" @click.self="emit('close')">
      <section role="dialog" aria-modal="true" :aria-label="title" class="pt-sheet">
        <h3>{{ title }}</h3>
        <div class="wk-in">
          <slot />
          <p v-if="!choices.length && none">{{ none }}</p>
          <div :class="['wk-g', { one }]">
            <button v-for="x in choices" :key="x.k" type="button" :data-k="x.k" @click="emit('pick', x.k)"><LineIcon :name="x.icon" size="20" /><b>{{ x.label }}</b><small>{{ x.hint }}</small></button>
          </div>
        </div>
        <button type="button" class="wk-x" @click="emit('close')">{{ back || 'キャンセル' }}</button>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.wk-bg { position: fixed; inset: 0; z-index: 210; display: flex; align-items: flex-end; justify-content: center; background: rgba(12,34,42,.5); }
section { display: flex; flex-direction: column; width: min(100%, 600px); max-height: 92dvh; box-sizing: border-box; padding: 16px 18px calc(14px + env(safe-area-inset-bottom, 0px)); border-radius: 20px 20px 0 0; background: var(--bg); color: var(--text); }
h3 { flex: none; margin: 0 0 10px; font-size: 18px; }
p { margin: 4px 0 8px; font-size: 14px; line-height: 1.6; color: #3f5a62; }
.wk-in { min-height: 0; margin: 0 -6px; padding: 0 6px 6px; overflow-y: auto; overscroll-behavior: contain; }
.wk-g { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.wk-g.one { grid-template-columns: minmax(0, 1fr); }
button { border: 0; color: inherit; font: inherit; cursor: pointer; }
.wk-g button { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; column-gap: 8px; min-height: 64px; padding: 7px 8px; border-radius: 14px; background: var(--surface); box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); text-align: left; transition: transform .1s, box-shadow .1s; }
.wk-g button:active { transform: translateY(2px); box-shadow: none; }
.wk-g button:last-child:nth-child(odd) { grid-column: 1 / -1; }
.wk-g :deep(svg) { grid-row: span 2; color: var(--icon); }
b { align-self: end; overflow-wrap: anywhere; font-size: 16px; line-height: 1.3; }
small { align-self: start; font-size: 13px; letter-spacing: -.02em; text-wrap: balance; line-height: 1.35; color: #3f5a62; }
.wk-x { flex: none; min-height: 50px; margin-top: 12px; border-radius: 13px; background: #dce7eb; font-size: 16px; font-weight: 700; }
@media (prefers-reduced-motion: reduce) { .wk-g button { transition: none; } }
</style>
