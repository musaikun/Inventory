<script setup lang="ts">
/**
 * ホームの欄1つ（UX-001・User 2026-12-28）。見出しと件数はいつも出し、押すと中身を開閉する。
 * 0件は薄い「0」で押せない。まだ読めていないときは 0 と言わない。中に遅れがあれば、閉じていても件数を赤くする
 */
import { computed } from 'vue'
import { useHomeOpen, type HomeSectionKey } from '../composables/homeOpen.js'
import type { LoadState } from '../composables/useHomeLoad.js'

const props = withDefaults(defineProps<{
  k: HomeSectionKey
  title: string
  n: number            // 中にある数（0なら開けない）
  text?: string        // 件数の代わりに出す言葉（「3 / 8 完了」）
  late?: boolean
  load?: LoadState
  sub?: boolean        // 欄の中の区分
}>(), { text: '', late: false, load: 'ok', sub: false })
const { open, toggle } = useHomeOpen(props.k)
const count = computed(() => props.n ? props.text || String(props.n) : props.load === 'loading' ? '…' : props.load === 'failed' ? '—' : '0')
const said = computed(() => props.n ? `${count.value}${props.text ? '' : '件'}${props.late ? '・遅れあり' : ''}` : props.load === 'loading' ? '読み込み中' : props.load === 'failed' ? '取得できません' : '0件')
</script>

<template>
  <section :class="['ht-box', { sub }]" :aria-label="title">
    <details v-if="n" :open="open">
      <summary class="hs-h" @click.prevent="toggle"><b>{{ title }}</b><i :class="{ late }" role="img" :aria-label="said">{{ count }}</i></summary>
      <div class="hs-in"><slot /></div>
    </details>
    <div v-else class="hs-h none"><b>{{ title }}</b><i role="img" :aria-label="said">{{ count }}</i></div>
  </section>
</template>

<style scoped>
/* 見出しと中身は1枚の白い枠。開くと、線の下に中身が続く */
.ht-box { --ln: #e3ebee; min-width: 0; border-radius: 14px; background: #fff; }
.hs-h { display: flex; align-items: center; gap: 8px; min-height: 44px; box-sizing: border-box; padding: 0 14px; color: var(--text); list-style: none; }
.hs-h::-webkit-details-marker { display: none; }
summary.hs-h { cursor: pointer; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
summary.hs-h::after { content: ''; flex: none; width: 7px; height: 7px; margin: -4px 3px 0 auto; border: solid #526570; border-width: 0 2px 2px 0; transform: rotate(45deg); }
details[open] > summary.hs-h::after { margin-top: 5px; transform: rotate(225deg); }
.hs-h b { font-size: 15px; font-weight: 800; }
.hs-h i { min-width: 22px; box-sizing: border-box; padding: 0 7px; border-radius: 12px; background: #e9edee; color: #2a2b2a; font-style: normal; font-size: 13px; font-weight: 700; line-height: 22px; text-align: center; white-space: nowrap; font-variant-numeric: tabular-nums; }
.hs-h i.late { background: #fdeaea; color: #a3231f; }
.hs-h.none b { font-weight: 600; color: #5b6f77; }
.hs-h.none i { background: none; color: #5b6f77; }
.hs-in { display: grid; min-width: 0; margin: 0 11px; border-top: 1px solid var(--ln); }
/* 欄の中の区分: 枠は重ねず、線で分ける */
.sub { border-top: 1px solid var(--ln); border-radius: 0; background: none; }
.sub .hs-h { padding: 0 3px; }
.sub .hs-h b { font-size: 13.5px; font-weight: 700; }
.sub .hs-in { margin: 0; border-top: 0; }
@supports selector(details::details-content) {
  @media (prefers-reduced-motion: no-preference) {
    details { interpolate-size: allow-keywords; }
    details::details-content { block-size: 0; overflow: hidden; transition: block-size .3s ease, content-visibility .3s allow-discrete; }
    details[open]::details-content { block-size: auto; }
  }
}
</style>
