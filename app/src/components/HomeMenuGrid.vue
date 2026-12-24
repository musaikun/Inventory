<script setup lang="ts">
/** ホームの2枚目、メニューの並び（HomeTop から分けた）。押すと pick で何を押したかを返す */
import type { HomeTile } from '../utils/homeTile'

defineProps<{
  tiles: readonly HomeTile[]
  /** 棚卸・発注を始めている途中（同じボタンを2度押させない） */
  startingKind: string | null
}>()
const emit = defineEmits<{ pick: [key: string] }>()
</script>

<template>
  <div class="ht-grid">
    <button
      v-for="s in tiles" :key="s.key" type="button" :class="['ht-sc', { hot: s.hot, ord: s.ord, run: s.run, live: s.live, soon: s.soon }]"
      :aria-label="s.run ? `${s.label}（${s.badge?.text}）を続ける` : s.lock ? `${s.label}（棚卸の最中は在庫を直せません）` : undefined"
      :disabled="s.soon || (s.key === 'stock' && startingKind === 'stock') || (s.key === 'order' && startingKind === 'order')"
      @click="emit('pick', s.key)"
    >
      <span class="ht-ic" aria-hidden="true">
        <template v-if="s.live"><i class="ht-halo"></i><i class="ht-spin"></i></template>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path v-for="d in s.d" :key="d" :d="d" /></svg>
        <i v-if="s.lock" class="ht-lock"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg></i>
      </span>
      <b>{{ s.label }}</b>
      <!-- 数だけの印は右上、文字の印は名前の下（右上だとアイコンに重なる・UX-02） -->
      <span v-if="s.badge" :class="['ht-bd', s.badge.kind, { num: /^\d+$/.test(s.badge.text) }]">{{ s.badge.text }}</span>
      <span v-else-if="s.badges?.length" class="ht-bds"><span v-for="b in s.badges" :key="b.text" :class="['ht-bd', b.kind]">{{ b.text }}</span></span>
      <span v-if="s.soon" class="ht-soon">準備中</span>
    </button>
  </div>
</template>

<style scoped>
.ht-grid { margin: 16px 14px 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.ht-sc { position: relative; border: none; font: inherit; color: var(--text); background: var(--surface); border-radius: 18px; padding: 12px 4px 6px; min-height: 100px; display: flex; flex-direction: column; align-items: center; text-align: center; box-shadow: 0 1px 4px rgba(0,0,0,.05); cursor: pointer; min-width: 0; }
.ht-sc:disabled { opacity: .6; }
/* 仮のメニュー（まだ押せない） */
.ht-sc.soon { opacity: 1; background: #eef2f3; box-shadow: none; cursor: default; }
.ht-sc.soon .ht-ic { color: #9aabb0; background: #e2e8ea; }
.ht-sc.soon b { color: #9aabb0; }
.ht-soon { margin-top: 3px; font-size: 11px; font-weight: 800; color: #9aabb0; }
.ht-lock { position: absolute; right: 3px; bottom: 3px; width: 17px; height: 17px; border-radius: 6px; display: grid; place-items: center; font-style: normal; color: #fff; background: #4c6a72; box-shadow: 0 0 0 1.5px #fff; }
.ht-ic { position: relative; width: 44px; height: 44px; flex: none; margin: 0 0 5px; border-radius: 14px; display: grid; place-items: center; color: var(--primary); background: linear-gradient(145deg, #ecfeff, #e0f2fe); }
.ht-sc.hot .ht-ic { color: #fff; background: linear-gradient(145deg, #0e7490, #0b3b48); box-shadow: 0 0 0 2px rgba(34,211,238,.35), 0 6px 14px rgba(14,116,144,.35); }
.ht-sc.ord .ht-ic { color: #c2410c; background: linear-gradient(145deg, #fff7ed, #ffedd5); }
/* 始まっている棚卸・発注: 光る（中断中は止まったまま、進行中は外の輪が回って後ろが脈打つ） */
.ht-ic { position: relative; }
.ht-ic svg { position: relative; }
.ht-sc.run .ht-ic { color: #fff; background: linear-gradient(145deg, #0e7490, #0b3b48); box-shadow: 0 0 0 2px rgba(34,211,238,.35), 0 6px 14px rgba(14,116,144,.35); }
.ht-sc.ord.run .ht-ic { background: linear-gradient(145deg, #ea580c, #9a3412); box-shadow: 0 0 0 2px rgba(251,146,60,.35), 0 6px 14px rgba(234,88,12,.35); }
.ht-halo { position: absolute; inset: -9px; border-radius: 20px; background: radial-gradient(closest-side, rgba(34,211,238,.55), rgba(52,211,153,.2) 65%, transparent); animation: ht-pulse 1.8s ease-in-out infinite; }
.ht-spin { position: absolute; inset: -5px; border-radius: 18px; padding: 2px; background: conic-gradient(from 0deg, transparent 0 55%, #22d3ee 75%, #34d399 90%, transparent);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; animation: ht-spin 2.4s linear infinite; }
.ht-sc.ord .ht-halo { background: radial-gradient(closest-side, rgba(251,146,60,.55), rgba(251,191,36,.2) 65%, transparent); }
.ht-sc.ord .ht-spin { background: conic-gradient(from 0deg, transparent 0 55%, #fb923c 75%, #fbbf24 90%, transparent); }
@keyframes ht-pulse { 0%, 100% { opacity: .55; transform: scale(1); } 50% { opacity: 1; transform: scale(1.12); } }
@keyframes ht-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ht-halo, .ht-spin { animation: none; } }
.ht-sc b { font-size: 12.5px; display: block; }
/* 狭い画面（320px）で「品目リスト整理」が「整／理」と折れないよう、小さくして1行に（2026-11-09 触診） */
@media (max-width: 359px) { .ht-sc b { font-size: 11px; letter-spacing: -.02em; white-space: nowrap; } }
.ht-bd { margin-top: 3px; max-width: 100%; font-size: 11px; line-height: 1.4; font-weight: 800; border-radius: 999px; padding: 0 6px; white-space: nowrap; }
.ht-bd.num { position: absolute; z-index: 2; top: 6px; right: 6px; margin: 0; }
.ht-bds { max-width: 100%; display: grid; justify-items: center; }
.ht-bd.red { background: #fee2e2; color: #b91c1c; }
.ht-bd.cy { background: #cffafe; color: var(--primary-deep); }
.ht-bd.or { background: #ffedd5; color: #c2410c; }
.ht-bd.cy.live { background: #0e7490; color: #fff; }
.ht-bd.or.live { background: #ea580c; color: #fff; }
</style>
