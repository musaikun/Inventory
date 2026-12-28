<script setup lang="ts">
/**
 * 行スワイプのお手本（User決定 2026-12-07）。見せるだけで、操作はさせない。
 * - 作りものの行の上で指のアイコンが右・左へ払う動きを2周流して、自分で消える
 * - 品目は登録しない（行は絵だけ）。画面の操作は止めない（pointer-events を通す。✕ だけ押せる）
 * - 端末ごとに1回（useHints の id。各種設定の「消した説明を戻す」でもう一度出る）
 */
import { ref, onMounted, onUnmounted } from 'vue'
import { isHintShown, dismissHint } from '../composables/useHints.js'
import LineIcon from './LineIcon.vue'

const props = defineProps({
  order: { type: Boolean, default: false },   // 発注のとき（左＝発注 0・右＝あとで）
})
const id = props.order ? 'swipe-demo-order' : 'swipe-demo-count'
const LOOP_MS = 4000
const shown = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
function close() { shown.value = false; clearTimeout(timer) }
onMounted(() => {
  if (!isHintShown(id)) return
  dismissHint(id)                 // 1回流したら出さない
  shown.value = true
  timer = setTimeout(close, LOOP_MS * 2 + 300)
})
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <Transition name="sd">
    <div v-if="shown" class="sd" role="status" aria-label="行を払う操作のお手本">
      <button type="button" class="sd-x" aria-label="お手本を閉じる" @click="close"><LineIcon name="close" /></button>
      <div class="sd-stage" aria-hidden="true">
        <div class="sd-band r">{{ order ? 'あとで' : 'あとで数える' }}</div>
        <div class="sd-band l">{{ order ? '発注 0' : '0' }}</div>
        <div class="sd-row"><span class="sd-nm">キャベツ</span><span class="sd-q">{{ order ? '発注 2' : '3 玉' }}</span></div>
        <span class="sd-finger"><LineIcon name="pointer" /></span>
      </div>
      <p class="sd-cap">
        <span class="c1">右へ払うと「{{ order ? 'あとで' : 'あとで数える' }}」</span>
        <span class="c2">左へ払うと {{ order ? '発注数 0' : '0' }}</span>
      </p>
    </div>
  </Transition>
</template>

<style scoped>
.sd { position: fixed; left: 50%; bottom: calc(92px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%); z-index: 60;
  width: min(340px, calc(100vw - 32px)); box-sizing: border-box; padding: 12px 12px 10px; border-radius: 16px;
  background: rgba(18, 48, 58, .94); color: #fff; box-shadow: 0 12px 32px rgba(0, 0, 0, .28); pointer-events: none; }
.sd-x { pointer-events: auto; position: absolute; top: 4px; right: 4px; width: 32px; height: 32px; border: none; background: none; color: #cfe3e8; font-size: 14px; font-weight: 800; cursor: pointer; }
.sd-stage { position: relative; height: 48px; border-radius: 10px; overflow: hidden; background: #fff; }
.sd-band { position: absolute; inset: 0; display: flex; align-items: center; padding: 0 12px; font-size: 13px; font-weight: 900; color: #fff; }
.sd-band.r { background: #d97706; animation: sd-r 4s infinite; }
.sd-band.l { background: #dc2626; justify-content: flex-end; animation: sd-l 4s infinite; }
.sd-row { position: absolute; inset: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 14px; background: #fff; color: #12303a; font-size: 14px; font-weight: 800; animation: sd-row 4s cubic-bezier(.4, 0, .2, 1) infinite; }
.sd-q { color: #4c6a72; font-weight: 700; }
.sd-finger { position: absolute; top: 10px; left: 40%; font-size: 26px; color: #12303a; filter: drop-shadow(0 2px 2px rgba(0, 0, 0, .25)); animation: sd-finger 4s cubic-bezier(.4, 0, .2, 1) infinite; }
.sd-cap { position: relative; margin: 8px 0 0; height: 20px; font-size: 13px; font-weight: 800; text-align: center; }
.sd-cap span { position: absolute; inset: 0; }
.sd-cap .c1 { animation: sd-c1 4s infinite; }
.sd-cap .c2 { animation: sd-c2 4s infinite; }
/* 0〜50% 右へ払って戻る・50〜100% 左へ払って戻る */
@keyframes sd-row {
  0%, 8% { transform: translateX(0); }
  28%, 36% { transform: translateX(46%); }
  46%, 58% { transform: translateX(0); }
  78%, 86% { transform: translateX(-46%); }
  96%, 100% { transform: translateX(0); }
}
@keyframes sd-finger {
  0%, 8% { transform: translateX(0) scale(1); opacity: 1; }
  28%, 36% { transform: translateX(110px) scale(.95); opacity: 1; }
  44% { opacity: 0; transform: translateX(110px); }
  50% { opacity: 0; transform: translateX(0); }
  58% { opacity: 1; transform: translateX(0) scale(1); }
  78%, 86% { transform: translateX(-110px) scale(.95); opacity: 1; }
  94% { opacity: 0; transform: translateX(-110px); }
  100% { opacity: 0; transform: translateX(0); }
}
@keyframes sd-r { 0%, 50% { opacity: 1; } 50.01%, 100% { opacity: 0; } }
@keyframes sd-l { 0%, 50% { opacity: 0; } 50.01%, 100% { opacity: 1; } }
@keyframes sd-c1 { 0%, 46% { opacity: 1; } 50%, 96% { opacity: 0; } 100% { opacity: 1; } }
@keyframes sd-c2 { 0%, 46% { opacity: 0; } 50%, 96% { opacity: 1; } 100% { opacity: 0; } }
.sd-enter-active, .sd-leave-active { transition: opacity .25s, transform .25s; }
.sd-enter-from, .sd-leave-to { opacity: 0; transform: translateX(-50%) translateY(12px); }
@media (prefers-reduced-motion: reduce) {
  .sd-row, .sd-finger { animation: none; }
}
</style>
