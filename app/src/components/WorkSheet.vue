<script setup lang="ts">
/** 業務の詳細の帯から開く1枚（UX-001）。1つ選べば済む操作と記録は下からのシート、中身が変わる設定（page）はページ（FormPage）。行は .l（押して進む）・.tg（切り替え）、消す行は .del */
import FormPage from './FormPage.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'

defineProps<{ title: string, page?: boolean }>()
const emit = defineEmits<{ close: [] }>()
useEscapeKey(() => emit('close'))
</script>

<template>
  <FormPage v-if="page" icon="sliders" :title="title" cancel="閉じる" @close="emit('close')"><div class="ws-in"><slot /></div></FormPage>
  <Teleport v-else to="body">
    <div class="ws pt-fade" @click.self="emit('close')">
      <section role="dialog" aria-modal="true" :aria-label="title" class="pt-sheet">
        <h3>{{ title }}</h3>
        <div class="ws-in"><slot /></div>
        <button type="button" class="ws-x" @click="emit('close')">閉じる</button>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.ws { position: fixed; inset: 0; z-index: 128; display: flex; align-items: flex-end; justify-content: center; background: rgba(12,34,42,.45); }
section { display: flex; flex-direction: column; width: min(100%, 560px); max-height: 88dvh; box-sizing: border-box; padding: 16px 18px calc(14px + env(safe-area-inset-bottom, 0px)); border-radius: 20px 20px 0 0; background: var(--surface); color: var(--text); }
h3 { flex: none; margin: 0; padding-bottom: 6px; font-size: 17px; }
.ws-in { min-height: 0; overflow-y: auto; overscroll-behavior: contain; display: grid; align-content: start; }
.ws-x { flex: none; min-height: 48px; margin-top: 12px; border: 0; border-radius: 12px; background: #e6eef1; color: inherit; font: inherit; font-weight: 700; cursor: pointer; }
.ws-in :deep(h4) { margin: 12px 0 0; font-size: 13px; color: #3f5a62; }
.ws-in :deep(p) { margin: 6px 0; font-size: 14px; line-height: 1.5; }
.ws-in :deep([role=alert]) { color: #a11d1d; }
/* 中の部品（担当・終了・休み・記録）のボタンも、同じ1行の形にそろえる */
.ws-in :deep(:is(.l, .tg, .acts > button, .claim, .cl-h, summary)) { display: grid; align-content: center; gap: 1px; width: 100%; min-height: 52px; box-sizing: border-box; padding: 4px 0; border: 0; border-bottom: 1px solid #dbe6ea; border-radius: 0; background: none; color: var(--text); font: inherit; font-size: 15px; font-weight: 700; line-height: 1.4; text-align: left; text-decoration: none; overflow-wrap: anywhere; cursor: pointer; }
.ws-in :deep(:is(.l, .tg, summary) small) { display: block; font-size: 13px; font-weight: 500; color: #3f5a62; }
.ws-in :deep(:is(.l, .tg, .claim):disabled) { opacity: .5; }
.ws-in :deep(.l:active) { background: #eef4f6; }
.ws-in :deep(.del) { color: #b42318; }
.ws-in :deep(label.tg) { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.ws-in :deep(.tg > input) { appearance: none; flex: none; position: relative; width: 46px; height: 28px; margin: 0; border-radius: 99px; background: #a9bac1; cursor: pointer; transition: background-color .15s; }
.ws-in :deep(.tg > input::after) { content: ''; position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: 50%; background: #fff; transition: transform .15s; }
.ws-in :deep(.tg > input:checked) { background: #24458c; }
.ws-in :deep(.tg > input:checked::after) { transform: translateX(18px); }
.ws-in :deep(.acts) { display: grid; gap: 0; }
.ws-in :deep(:is(.offer, .cl)) { margin: 0; padding: 0; border-radius: 0; background: none; color: inherit; }
.ws-in :deep(summary) { list-style: none; }
.ws-in :deep(summary::-webkit-details-marker) { display: none; }
</style>
