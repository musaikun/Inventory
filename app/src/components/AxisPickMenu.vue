<script setup lang="ts">
// 品目を長押しして、その品目の分類先をその場で選ぶ（REF-001 で AxisAssignFocus から分けた）。
// 開いたら最初の選択肢へ焦点を移し、Tab は中で回す。
import LineIcon from './LineIcon.vue'
import { ref, watch, nextTick } from 'vue'
import type { PickOption, pickAnchorStyle } from '../services/axisPick.js'

const props = defineProps<{
  item: string
  /** 押した行の近くへ出す位置。取れない環境は null（画面下） */
  anchor: ReturnType<typeof pickAnchorStyle>
  options: PickOption[]
}>()
const emit = defineEmits<{ choose: [name: string], backdrop: [], close: [] }>()

const el = ref<HTMLElement | null>(null)
watch(() => props.item, () => nextTick(() => el.value?.querySelector<HTMLElement>('.af-pick-opt')?.focus()), { immediate: true })

function trapFocus(e: KeyboardEvent): void {
  if (e.key !== 'Tab') return
  const focusable = [...(el.value?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])]
  const first = focusable[0], last = focusable[focusable.length - 1]
  if (!first || !last) return
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
}
</script>

<template>
  <div class="af-pick-back" @click.self="emit('backdrop')">
    <div
      ref="el" class="af-pick" :class="{ float: !anchor }" :style="anchor ?? undefined"
      role="dialog" aria-modal="true" :aria-label="`${item} の分類先`"
      @keydown.esc.prevent="emit('close')" @keydown="trapFocus"
    >
      <div class="af-pick-head">
        <span class="af-pick-name">{{ item }}</span>
        <button class="af-pick-close" aria-label="閉じる" @click="emit('close')"><LineIcon name="close" /></button>
      </div>
      <div class="af-pick-list">
        <button
          v-for="o in options" :key="o.name"
          :class="['af-pick-opt', { on: o.on }]"
          :aria-pressed="o.on ? 'true' : 'false'"
          @click="emit('choose', o.name)"
        >
          <span class="af-pick-mark"><LineIcon :name="o.on ? 'check' : 'plus'" /></span>
          <span class="af-pick-gname">{{ o.name }}</span>
          <span v-if="o.why" class="af-pick-why">{{ o.why }}</span>
          <span class="af-pick-count">{{ o.count }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 品目から分類先を選ぶ（行の長押し）。画面下端に固定せず押した行の近くへ出す。
   下端固定だと親指の移動距離が毎回そのまま乗り、速さを狙った機能の意味が薄れる。 */
.af-pick-back { position: fixed; inset: 0; z-index: 68; background: rgba(15, 23, 42, 0.18); }
.af-pick {
  position: fixed; left: 14px; right: 14px; max-width: 560px; margin-inline: auto;
  display: flex; flex-direction: column; overflow: hidden;
  background: #fff; border: 1px solid #d6e6ea; border-radius: 14px;
  box-shadow: 0 12px 34px rgba(15, 23, 42, 0.28);
  animation: af-pick-in 0.14s ease-out;
}
/* 行の位置が取れない環境（測れない WebView）では画面下から出す */
.af-pick.float { bottom: 16px; max-height: 60vh; }
@keyframes af-pick-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }
.af-pick-head { display: flex; align-items: center; gap: 8px; padding: 10px 8px 8px 14px; border-bottom: 1px solid #edf5f7; flex-shrink: 0; }
.af-pick-name { flex: 1; min-width: 0; font-size: 14px; font-weight: 800; color: #12303a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.af-pick-close { flex-shrink: 0; border: none; background: none; font-size: 16px; color: #587076; cursor: pointer; padding: 4px 8px; }
.af-pick-list { flex: 1; min-height: 0; overflow-y: auto; padding: 6px; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; }
.af-pick-opt {
  width: 100%; box-sizing: border-box; display: flex; align-items: center; gap: 9px;
  background: #fff; border: 1px solid #edf5f7; border-radius: 10px;
  padding: 10px 12px; margin-bottom: 5px; cursor: pointer; text-align: left;
  -webkit-tap-highlight-color: transparent;
}
.af-pick-opt:active { background: #edf5f7; }
.af-pick-opt:focus-visible { outline: 2px solid var(--primary, #2f3130); outline-offset: 2px; }
.af-pick-opt.on { background: #f3f4f3; border-color: var(--primary-border, #c5c9c7); }
.af-pick-mark { width: 22px; height: 22px; flex-shrink: 0; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 800; color: #bfd6dc; border: 1.5px solid #d6e6ea; }
.af-pick-opt.on .af-pick-mark { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
.af-pick-gname { flex: 1; min-width: 0; font-size: 15px; font-weight: 700; color: #12303a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.af-pick-why { flex-shrink: 0; font-size: 10px; font-weight: 800; color: var(--accent-ink); background: #f3f4f3; border-radius: 6px; padding: 2px 7px; }
.af-pick-count { flex-shrink: 0; min-width: 20px; text-align: right; font-size: 12px; font-weight: 700; color: #587076; }
@media (prefers-reduced-motion: reduce) {
  .af-pick { animation: none; }
}
</style>
