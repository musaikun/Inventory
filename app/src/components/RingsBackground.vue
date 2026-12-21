<script setup lang="ts">
/**
 * アプリの輪を2本、背景にうっすら置く（ホームと同じ・User決定 2026-11-28）。ログイン前の画面・ログインで使う（2026-11-29）。
 * 2本は別々の速さ（23秒・31秒）で、ほんの少し傾きを変えるだけ。操作とは関係なく動く。
 * 動かすのは HTML 要素の transform だけ（GPU で動く）。動きを減らす設定・アプリが裏にあるときは止める。
 * 親は position: relative（または fixed など）にし、中身はこれより手前（z-index）に置く
 */
import { ref, onMounted, onUnmounted } from 'vue'

const gid = `rb-${Math.random().toString(36).slice(2, 9)}`
const hidden = ref(typeof document !== 'undefined' && document.visibilityState === 'hidden')
const onVis = () => { hidden.value = document.visibilityState === 'hidden' }
onMounted(() => document.addEventListener('visibilitychange', onVis))
onUnmounted(() => document.removeEventListener('visibilitychange', onVis))
</script>

<template>
  <div :class="['rb', { paused: hidden }]" aria-hidden="true">
    <svg width="0" height="0" class="rb-defs"><defs><linearGradient :id="gid" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2563eb" /><stop offset=".55" stop-color="#22d3ee" /><stop offset="1" stop-color="#34d399" /></linearGradient></defs></svg>
    <div class="rb-stage">
      <div class="rb-lay l1">
        <svg viewBox="0 0 380 291"><ellipse class="rl soft" cx="190" cy="152" rx="152" ry="73.5" transform="rotate(-18 190 152)" :stroke="`url(#${gid})`" /><ellipse class="rl" cx="190" cy="152" rx="152" ry="73.5" transform="rotate(-18 190 152)" :stroke="`url(#${gid})`" /></svg>
      </div>
      <div class="rb-lay l2">
        <svg viewBox="0 0 380 291"><ellipse class="rl" cx="190" cy="152" rx="152" ry="73.5" transform="rotate(-18 190 152)" :stroke="`url(#${gid})`" /></svg>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rb { position: absolute; inset: 0; z-index: 0; overflow: hidden; pointer-events: none; }
.rb-defs { position: absolute; }
.rb-stage { position: absolute; left: 50%; top: 56%; width: max(150%, 560px); max-width: 1100px; aspect-ratio: 380 / 291; transform: translate(-50%, -50%); }
.rb-lay { position: absolute; inset: 0; transform-origin: 50% 52%; will-change: transform; }
.rb-lay svg { display: block; width: 100%; height: 100%; overflow: visible; }
.rl { fill: none; stroke-width: 1.6; opacity: .5; vector-effect: non-scaling-stroke; }
.rl.soft { stroke-width: 10; opacity: .09; }
.l1 { animation: rb-a 23s ease-in-out infinite alternate; }
.l2 { animation: rb-b 31s ease-in-out infinite alternate; }
.l2 .rl { opacity: .3; }
.rb.paused .rb-lay { animation-play-state: paused; }
@keyframes rb-a { from { transform: rotate(-3deg); } to { transform: rotate(4deg); } }
@keyframes rb-b { from { transform: rotate(14deg) scale(.86); } to { transform: rotate(6deg) scale(.9); } }
@media (prefers-reduced-motion: reduce) { .rb-lay { animation: none; } }
</style>
