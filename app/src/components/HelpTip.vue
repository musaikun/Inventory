<script setup lang="ts">
/**
 * 「?」を押したときだけ出す説明（UI-006・User 2026-12-03）。
 * 以前は ✕ で消せる説明（DismissibleHint）を最初から全部出していて文字が多かった。
 * 説明は画面に置かず、必要なところにだけ小さな「?」を置く。押すと吹き出しで開き、外を押すと閉じる。
 * 吹き出しは画面の端からはみ出さないよう、押した位置から計算して固定で出す。
 */
import { ref, nextTick, onBeforeUnmount } from 'vue'

defineProps({
  label: { type: String, default: '説明' },
})

const open = ref(false)
const btn = ref<HTMLElement | null>(null)
const pos = ref({ top: 0, left: 0, width: 280 })

function place() {
  const r = btn.value?.getBoundingClientRect()
  if (!r) return
  const vw = window.innerWidth || 360
  const width = Math.min(300, vw - 24)
  const left = Math.max(12, Math.min(r.left + r.width / 2 - width / 2, vw - width - 12))
  pos.value = { top: r.bottom + 6, left, width }
}
function onOutside(e: PointerEvent) {
  if (e.target instanceof Node && btn.value?.contains(e.target)) return
  close()
}
function close() {
  open.value = false
  document.removeEventListener('pointerdown', onOutside, true)
  window.removeEventListener('scroll', close, true)
  window.removeEventListener('resize', close)
}
async function toggle() {
  if (open.value) { close(); return }
  place()
  open.value = true
  await nextTick()
  document.addEventListener('pointerdown', onOutside, true)
  window.addEventListener('scroll', close, true)
  window.addEventListener('resize', close)
}
onBeforeUnmount(close)
</script>

<template>
  <span class="htp">
    <button
      ref="btn" type="button" class="htp-b" :aria-label="label" :aria-expanded="open ? 'true' : 'false'"
      @click.stop="toggle"
    >?</button>
    <Teleport to="body">
      <div
        v-if="open" class="htp-pop" role="tooltip"
        :style="{ top: pos.top + 'px', left: pos.left + 'px', width: pos.width + 'px' }"
        @pointerdown.stop
      ><slot /></div>
    </Teleport>
  </span>
</template>

<style scoped>
.htp { display: inline-flex; vertical-align: middle; flex: none; }
.htp-b {
  width: 22px; height: 22px; border-radius: 50%; padding: 0;
  border: 1.5px solid currentColor; background: none; color: var(--text-sub, #64748b);
  font-size: 12px; font-weight: 700; line-height: 1; cursor: pointer; opacity: .75;
}
.htp-b:hover, .htp-b:focus-visible, .htp-b[aria-expanded='true'] { opacity: 1; }
.htp-pop {
  position: fixed; z-index: 10050; box-sizing: border-box;
  padding: 10px 12px; border-radius: 12px;
  background: #0f172a; color: #f1f5f9; font-size: 13px; line-height: 1.6; font-weight: 400; text-align: left;
  box-shadow: 0 8px 24px rgba(15, 23, 42, .25);
}
.htp-pop :deep(b) { color: #fff; }
.htp-pop :deep(p) { margin: 0 0 6px; }
.htp-pop :deep(p:last-child) { margin-bottom: 0; }
</style>
