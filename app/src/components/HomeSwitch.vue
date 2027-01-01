<script setup lang="ts">
/**
 * ホーム ⇄ メニューの切り替え（上の行の右端・User 2027-01-01）。いつも見えて、1回押すだけ。行き先の名前を出す。
 * メニューを開いたことがない端末には、吹き出しで場所を教える。開いたら（押しても、横に払っても）もう出さない。
 */
import { ref, watch } from 'vue'
import LineIcon from './LineIcon.vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

const props = defineProps<{ menu: boolean; hold?: boolean }>()   // hold: 品目の用意の案内が出ている間は、吹き出しを重ねない
const emit = defineEmits<{ go: [menu: boolean] }>()
const tip = ref(!localStorage.getItem(STORAGE_KEYS.menuTip))
watch(() => props.menu, on => {
  if (!on || !tip.value) return
  tip.value = false
  try { localStorage.setItem(STORAGE_KEYS.menuTip, '1') } catch { /* 覚えられなければ次も出す */ }
}, { immediate: true })
</script>

<template>
  <div class="ht-sw">
    <button type="button" class="ht-sw-b" @click="emit('go', !menu)"><LineIcon :name="menu ? 'home' : 'grid'" size="22" /><span>{{ menu ? 'ホーム' : 'メニュー' }}</span></button>
    <Transition name="ht-tip"><button v-if="tip && !hold" type="button" class="ht-tip" @click="emit('go', true)"><b>メニューはここ</b><small>横に払っても開けます</small></button></Transition>
  </div>
</template>

<style scoped>
.ht-sw { position: relative; flex: none; margin: -8px -8px -8px 0; }
.ht-sw button { font: inherit; border: 0; cursor: pointer; touch-action: manipulation; }
.ht-sw-b { display: grid; justify-items: center; align-content: center; gap: 1px; min-width: 52px; height: 48px; padding: 0; border-radius: 12px; background: none; color: var(--icon); }
.ht-sw-b span { font-size: 12px; font-weight: 700; line-height: 1.2; white-space: nowrap; }
.ht-sw-b:active { background: #dfe8f8; }
.ht-sw .ht-tip { position: absolute; top: calc(100% + 7px); right: 0; padding: 8px 12px 9px; border-radius: 14px; background: #24458c; color: #fff; text-align: left; white-space: nowrap; box-shadow: 0 8px 22px rgba(30,58,123,.33);
  transform-origin: calc(100% - 26px) -8px; animation: ht-tip-in .35s .7s cubic-bezier(.3,1.4,.5,1) backwards; }
.ht-tip::before { content: ''; position: absolute; top: -6px; right: 19px; width: 14px; height: 14px; border-radius: 3px; background: inherit; transform: rotate(45deg); }
.ht-tip b, .ht-tip small { position: relative; display: block; line-height: 1.4; }
.ht-tip b { font-size: 15px; }
.ht-tip small { font-size: 12px; }
.ht-tip-leave-active { transition: opacity .2s, transform .2s; }
.ht-tip-leave-to { opacity: 0; transform: scale(.7); }
@keyframes ht-tip-in { from { opacity: 0; transform: scale(.6); } }
@media (prefers-reduced-motion: reduce) { .ht-sw .ht-tip { animation: none; transition: none; } }
/* PC は2つを並べるので要らない */
@media (min-width: 1024px) { .ht-sw { display: none; } }
</style>
