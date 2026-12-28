<script setup lang="ts">
/**
 * ホームの欄1つ（UX-001・User 2026-12-28）。見出しと件数はいつも出し、押すと中身を開閉する。
 * 件数は右端に揃える。閉じていても分かるよう、対応が要るもの（遅れ・引き継ぎの依頼など）があれば「!」、まだ開いていないものがあれば「新」を出す。
 * 0件は薄い「0」で押せない。まだ読めていないときは 0 と言わない。中に遅れがあれば、閉じていても件数を赤くする
 */
import { computed } from 'vue'
import LineIcon from './LineIcon.vue'
import { toneOf } from '../utils/iconTone'
import { useHomeOpen, type HomeSectionKey } from '../composables/homeOpen.js'
import type { LoadState } from '../composables/useHomeLoad.js'

const props = withDefaults(defineProps<{
  k: HomeSectionKey
  title: string
  n: number            // 中にある数（0なら開けない）
  text?: string        // 件数の代わりに出す言葉（「3 / 8 完了」）
  late?: boolean
  alert?: boolean      // 遅れのほかに、対応が要るものがある
  fresh?: boolean      // まだ開いていないものがある
  load?: LoadState
  sub?: boolean        // 欄の中の区分
}>(), { text: '', late: false, alert: false, fresh: false, load: 'ok', sub: false })
const { isOpen, toggle } = useHomeOpen(props.k)
// 見出しのアイコン。メニューのタイルと同じ形・同じ色の決め方（iconTone.ts）
const ICON: Partial<Record<HomeSectionKey, string>> = { past: 'hourglass', events: 'calendar', today: 'sun', prog: 'timer', routine: 'repeat', future: 'date', someday: 'inbox' }
const count = computed(() => props.n ? props.text || String(props.n) : props.load === 'loading' ? '…' : props.load === 'failed' ? '—' : '0')
const said = computed(() => props.n ? `${count.value}${props.text ? '' : '件'}${props.late ? '・遅れあり' : ''}` : props.load === 'loading' ? '読み込み中' : props.load === 'failed' ? '取得できません' : '0件')
</script>

<template>
  <section :class="['ht-box', { sub }]" :style="{ '--dot': toneOf(ICON[k] ?? '') }" :aria-label="title">
    <!-- 開閉はブラウザ（動きは utils/fold.ts）。ここは初めの状態と、覚えることだけ -->
    <details v-if="n" :open="isOpen()">
      <summary class="hs-h" @click="toggle"><span v-if="ICON[k]" class="hs-ic"><LineIcon :name="ICON[k] ?? ''" size="18" tone /></span><b>{{ title }}</b>
        <em v-if="late || alert" class="al" role="img" aria-label="対応が必要なものがあります">!</em><em v-if="fresh" role="img" aria-label="新しいものがあります">新</em><i :class="{ late }" role="img" :aria-label="said">{{ count }}</i></summary>
      <div class="hs-in"><slot /></div>
    </details>
    <div v-else class="hs-h none"><span v-if="ICON[k]" class="hs-ic"><LineIcon :name="ICON[k] ?? ''" size="18" tone /></span><b>{{ title }}</b><i role="img" :aria-label="said">{{ count }}</i></div>
  </section>
</template>

<style scoped>
/* 欄1つが1枚のカード。丸み・影はメニューのタイル（HomeMenuGrid .ht-sc）と同じ（User 2026-12-28）。中は箱を重ねず線で区切る */
.ht-box { --ln: #e6edf0; min-width: 0; padding: 0 14px 0 10px; border-radius: 18px; background: var(--surface); box-shadow: 0 1px 4px rgba(0,0,0,.05); }
.hs-ic { flex: none; width: 32px; height: 32px; display: grid; place-items: center; border-radius: 10px; background: #f0f1f0; }
.hs-h.none .hs-ic { opacity: .7; }
.hs-h { display: flex; align-items: center; gap: 8px; min-height: 52px; box-sizing: border-box; color: var(--text); list-style: none; }
.hs-h::-webkit-details-marker { display: none; }
summary.hs-h { cursor: pointer; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
summary.hs-h::after { content: ''; flex: none; width: 7px; height: 7px; margin: -4px 3px 0 1px; border: solid #526570; border-width: 0 2px 2px 0; transform: rotate(45deg); transition: transform .28s, margin .28s; }
details[open]:not(.folding) > summary.hs-h::after { margin-top: 5px; transform: rotate(225deg); }
.hs-h b { font-size: 15px; font-weight: 800; }
/* 件数は右端に揃える。0件の行も、開く印の分を空けて同じ位置に */
.hs-h em { flex: none; height: 20px; min-width: 20px; box-sizing: border-box; padding: 0 5px; border-radius: 10px; background: var(--accent); color: var(--on-accent); font-style: normal; font-size: 12px; font-weight: 800; line-height: 20px; text-align: center; }
.hs-h em + em { margin-left: -3px; }
.hs-h em.al { background: #c2362f; color: #fff; }
.hs-h.none { padding-right: 21px; }
.hs-h i { margin-left: auto; min-width: 22px; box-sizing: border-box; padding: 0 7px; border-radius: 12px; background: #e9edee; color: #2a2b2a; font-style: normal; font-size: 13px; font-weight: 700; line-height: 22px; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.hs-h i.late { background: #fdeaea; color: #a3231f; }
@media (prefers-reduced-motion: reduce) { summary.hs-h::after { transition: none; } }
.hs-h.none b { font-weight: 600; color: #5b6f77; }
.hs-h.none i { background: none; color: #5b6f77; }
.hs-in { display: grid; min-width: 0; padding: 0 0 8px 4px; border-top: 1px solid var(--ln); }
/* 欄の中の区分 */
.sub { padding: 0; border-top: 1px solid var(--ln); border-radius: 0; background: none; box-shadow: none; }
.sub .hs-h { min-height: 44px; }
.sub .hs-h b { font-size: 13.5px; font-weight: 700; }
.sub .hs-in { padding: 0; border-top: 0; }
</style>
