<script setup lang="ts">
/**
 * 業務の詳細・確認の外枠（UX-001・User 2027-01-01）。どの種類の業務も、お気に入り・チェック表・業務管理も、この形で開く。
 * 上から 種類 → 名前（下に紺の線）→ 日付・担当などの行 → 中身。下に帯（WorkDock）を開いたまま置く。文字を書いている間だけ帯を隠す
 */
import { ref, useSlots } from 'vue'
import WorkHead from './WorkHead.vue'
import WorkDock from './WorkDock.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import type { DockGroup, DockTile } from '../composables/workDock.js'

const props = withDefaults(defineProps<{
  icon: string, kind: string, title: string, label?: string, count?: string, done?: boolean
  rows?: readonly { k: string, v: string }[]
  tiles?: readonly DockTile[], groups?: readonly DockGroup[]
  /** 再読み込みで開き直す名前（nav.ts） */
  layer?: string
}>(), { label: '', count: '', done: false, rows: () => [], tiles: () => [], groups: () => [], layer: undefined })
const emit = defineEmits<{ close: [] }>()
const slots = useSlots()
const under = ref(0)   // 開いた帯に隠れる分。下まで送れるように余白を足す
useEscapeKey(() => emit('close'), { key: () => props.layer ?? '' })
</script>

<template>
  <Teleport to="body">
  <div class="wp pt-page" role="dialog" :aria-label="label || `${kind}：${title}`">
    <div class="wp-body">
      <div class="wp-in" :style="{ paddingBottom: `${under}px` }">
        <WorkHead :icon="icon" :kind="kind" :title="title" :count="count" :done="done" />
        <dl v-if="rows.length">
          <template v-for="r in rows" :key="r.k"><dt>{{ r.k }}</dt><dd><span>{{ r.v }}</span><slot v-if="r.k === '担当' && slots.who" name="who" /></dd></template>
        </dl>
        <slot />
      </div>
    </div>
    <WorkDock :tiles="tiles" :groups="groups" @back="emit('close')" @cover="under = $event"><template v-if="$slots.nav" #nav><slot name="nav" /></template><slot name="add" /></WorkDock>
  </div>
  </Teleport>
</template>

<style scoped>
.wp { position: fixed; inset: 0; z-index: 120; display: flex; flex-direction: column; overflow: hidden; background: var(--bg); color: var(--text); }
.wp-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: calc(12px + env(safe-area-inset-top, 0px)) 18px 24px; }
.wp-in { max-width: 684px; margin: 0 auto; }
dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 5px 16px; margin: 12px 0 4px; font-size: 15px; }
dt { min-height: 30px; display: flex; align-items: center; color: #3f5a62; font-weight: 600; }
dd { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 8px; min-height: 30px; margin: 0; font-weight: 700; overflow-wrap: anywhere; }
/* 中の欄はどれも同じ形: 見出しの下に細い線 */
.wp-in :deep(:is(.wp-sec, .tm, .task-files, .tst, .pl)) { display: grid; margin: 14px 0 0; padding: 0; border: 0; border-radius: 0; background: none; }
.wp-in :deep(.wp-note) { margin: 8px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 15px; line-height: 1.65; }
.wp-in :deep(:is(.wp-sec > h3, .tm-h, .task-files > .h, .tst-h, .pl > h3)) { display: flex; align-items: flex-end; justify-content: space-between; gap: 8px; min-height: 36px; margin: 0; padding: 0 0 5px; border-bottom: 1px solid #9db3bb; color: var(--text); font-size: 15px; font-weight: 800; }
/* ソフトウェアのキーボードが出ている間は、書く場所を広く取る */
@media (pointer: coarse) { .wp-body:has(:is(textarea, input:not([type=checkbox], [type=file], [type=date])):focus) + .wd { display: none; } }
</style>
