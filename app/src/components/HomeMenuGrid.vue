<script setup lang="ts">
/** ホームの2枚目、メニューの並び（HomeTop から分けた）。押すと pick で何を押したかを返す */
import { computed } from 'vue'
import { menuSections, type HomeTile } from '../utils/homeTile'

const props = defineProps<{
  tiles: readonly HomeTile[]
  /** 棚卸・発注を始めている途中（同じボタンを2度押させない） */
  startingKind: string | null
}>()
const emit = defineEmits<{ pick: [key: string] }>()
const sections = computed(() => menuSections(props.tiles))
// 全部が1画面に収まる大きさを決めるための、段と見出しの数（スマホは1段に3つ）
const fit = computed(() => ({ '--rows': sections.value.reduce((n, g) => n + Math.ceil(g.tiles.length / 3), 0), '--secs': sections.value.length }))
</script>

<template>
  <div class="ht-menu">
    <div class="ht-fit" :style="fit">
    <section v-for="g in sections" :key="g.key" :aria-label="g.label">
      <h2>{{ g.label }}</h2>
      <div class="ht-grid">
        <button
          v-for="s in g.tiles" :key="s.key" type="button" :class="['ht-sc', { two: (s.badges?.length ?? 0) > 1, hot: s.hot, ord: s.ord, run: s.run, live: s.live, soon: s.soon }]"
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
        </button>
      </div>
    </section>
    </div>
  </div>
</template>

<style scoped>
/* 収まらない小さな画面だけ、ここを縦に送る（PC は画面ごと送る） */
.ht-menu { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain; -webkit-overflow-scrolling: touch; padding: 4px 14px 12px; container-type: size; }
/* 1枚の大きさ: 見出し（24.5px）・段の間（10px）・見出しごとの間（12px）を引いた高さを段の数で割る。最大 112px（User 2026-12-24）、最小 70px */
.ht-fit { --tile: clamp(70px, calc((100cqh - var(--secs) * 26.5px - var(--rows) * 10px + 12px) / var(--rows)), 112px); display: grid; gap: 12px; align-content: start; }
@media (min-width: 1024px) { .ht-menu { overflow: visible; container-type: normal; } .ht-fit { --tile: 112px; } }
.ht-menu h2 { margin: 0 4px 6px; font-size: 13px; line-height: 1.4; font-weight: 800; color: #3f5a62; }
/* どれも同じ大きさの正方形（User 2026-12-24）。印が付いても大きさは変えない */
.ht-grid { display: grid; grid-template-columns: repeat(3, minmax(0, var(--tile))); justify-content: space-between; gap: 10px; }
@media (min-width: 440px) { .ht-grid { grid-template-columns: repeat(auto-fill, var(--tile)); justify-content: start; } }
.ht-sc { position: relative; border: none; font: inherit; color: var(--text); background: var(--surface); border-radius: 18px; padding: 4px; aspect-ratio: 1; min-height: 0; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); transition: transform .1s, box-shadow .1s; cursor: pointer; min-width: 0; }
/* 押せるものは浮いていて、押すと沈む（ホームの種類のボタンと同じ・User 2026-12-31） */
.ht-sc:not(:disabled):active { transform: translateY(2px); box-shadow: none; }
@media (prefers-reduced-motion: reduce) { .ht-sc { transition: none; } }
.ht-sc:disabled { opacity: .6; }
/* 仮のメニュー（まだ押せないので、浮かせない） */
.ht-sc.soon { opacity: 1; background: none; box-shadow: inset 0 0 0 1.5px #d3dfe5; cursor: default; }
.ht-sc.soon .ht-ic { color: #566b74; background: none; }
.ht-sc.soon b { color: #566b74; font-weight: 600; }
.ht-lock { position: absolute; right: 3px; bottom: 3px; width: 17px; height: 17px; border-radius: 6px; display: grid; place-items: center; font-style: normal; color: #fff; background: #4c6a72; box-shadow: 0 0 0 1.5px #fff; }
.ht-ic { position: relative; width: 44px; height: 44px; flex: none; margin: 0 0 5px; border-radius: 14px; display: grid; place-items: center; color: var(--icon); background: #f0f1f0; }
.ht-sc.hot .ht-ic { color: var(--on-accent); background: var(--accent); box-shadow: 0 0 0 2px rgba(47,49,48,.35), 0 6px 14px rgba(47,49,48,.35); }
/* 始まっている棚卸・発注: 光る（中断中は止まったまま、進行中は外の輪が回って後ろが脈打つ） */
.ht-ic { position: relative; }
.ht-ic svg { position: relative; }
.ht-sc.run .ht-ic { color: var(--on-accent); background: var(--accent); box-shadow: 0 0 0 2px rgba(47,49,48,.35), 0 6px 14px rgba(47,49,48,.35); }
.ht-sc.ord.run .ht-ic { background: linear-gradient(145deg, #ea580c, #9a3412); box-shadow: 0 0 0 2px rgba(251,146,60,.35), 0 6px 14px rgba(234,88,12,.35); }
.ht-halo { position: absolute; inset: -9px; border-radius: 20px; background: radial-gradient(closest-side, rgba(47,49,48,.55), rgba(52,211,153,.2) 65%, transparent); animation: ht-pulse 1.8s ease-in-out infinite; }
.ht-spin { position: absolute; inset: -5px; border-radius: 18px; padding: 2px; background: conic-gradient(from 0deg, transparent 0 55%, #4a4d4c 75%, #34d399 90%, transparent);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; animation: ht-spin 2.4s linear infinite; }
.ht-sc.ord .ht-halo { background: radial-gradient(closest-side, rgba(251,146,60,.55), rgba(251,191,36,.2) 65%, transparent); }
.ht-sc.ord .ht-spin { background: conic-gradient(from 0deg, transparent 0 55%, #fb923c 75%, #fbbf24 90%, transparent); }
@keyframes ht-pulse { 0%, 100% { opacity: .55; transform: scale(1); } 50% { opacity: 1; transform: scale(1.12); } }
@keyframes ht-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ht-halo, .ht-spin { animation: none; } }
.ht-sc b { font-size: 12.5px; display: block; }
/* 印が2つのときは、正方形に収まるようアイコンを小さく */
.ht-sc.two .ht-ic { width: 32px; height: 32px; margin-bottom: 2px; }
/* 1枚が小さくなる低い画面では、名前と印が1行ずつで収まるようアイコンと文字も小さくする */
@container (max-height: 650px) { .ht-ic, .ht-sc.two .ht-ic { width: 30px; height: 30px; margin-bottom: 3px; border-radius: 10px; } .ht-sc b { font-size: 11px; letter-spacing: -.02em; white-space: nowrap; } .ht-sc .ht-bd { margin-top: 1px; font-size: 10px; padding: 0 2px; letter-spacing: -.05em; } }
@media (max-width: 359px) { .ht-sc b { font-size: 11px; letter-spacing: -.02em; white-space: nowrap; } }
.ht-bd { margin-top: 3px; max-width: 100%; font-size: 11px; line-height: 1.4; font-weight: 800; border-radius: 999px; padding: 0 6px; white-space: nowrap; }
.ht-bd.num { position: absolute; z-index: 2; top: 6px; right: 6px; margin: 0; }
.ht-bds .ht-bd { margin-top: 1px; }
.ht-bds { max-width: 100%; display: grid; justify-items: center; }
.ht-bd.red { background: #fee2e2; color: #b91c1c; }
.ht-bd.cy { background: #e3e5e4; color: var(--primary-deep); }
.ht-bd.or { background: #ffedd5; color: #c2410c; }
.ht-bd.cy.live { background: var(--accent); color: var(--on-accent); }
.ht-bd.or.live { background: #ea580c; color: #fff; }
</style>
