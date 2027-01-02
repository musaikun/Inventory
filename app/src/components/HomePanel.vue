<script setup lang="ts">
/**
 * ホームで選んでいる種類の中身（UX-001・User 2026-12-31）。箱には入れず、見出しと線で区切る。
 * 残りが無いときは一言と、今日のうちの次の種類へ進むボタン。まだ読めていないときは「ありません」と言わない
 */
import { computed } from 'vue'
import LineIcon from './LineIcon.vue'
import type { HomeKind, KindView } from '../composables/useHomeKinds.js'

const props = defineProps<{
  k: string
  title: string
  v: KindView
  counted?: boolean    // 見出しに「2 / 11 済み」を出す
}>()
const emit = defineEmits<{ next: [k: HomeKind] }>()
const said = computed(() => {
  const { load, total, allDone, alert, rest } = props.v
  if (!total && load === 'loading') return '読み込み中…'
  if (!total && load === 'failed') return 'まだ読み込めていません'
  if (allDone) return '今日やることは、全部終わりました'
  if (alert) return total ? 'あとは要確認だけです' : 'ほかのタスクはありません'
  if (rest) return total ? '自分のタスクは、全部終わりました' : '自分のタスクはありません'
  return total ? 'ここは全部終わりました' : '今はありません'
})
</script>

<template>
  <section v-show="v.show" class="ht-box" :aria-label="title" :data-kind="k">
    <h2 class="hp-h">{{ title }}<small v-if="counted && v.total">{{ v.total - v.left }} / {{ v.total }} 済み</small></h2>
    <slot name="top" />
    <template v-if="!v.left">
      <p class="hp-none" role="status">{{ said }}</p>
      <button v-if="v.next" type="button" class="hp-next" @click="emit('next', v.next.k)"><span>次は {{ v.next.title }}</span>残り{{ v.next.left }}<LineIcon name="right" size="20" /></button>
    </template>
    <div class="hs-in"><slot /></div>
  </section>
</template>

<style scoped>
.ht-box { --ln: #cfdde2; min-width: 0; padding: 0 4px; }
.hp-h { display: flex; align-items: baseline; gap: 10px; margin: 0; padding: 6px 0 7px; border-bottom: 2px solid #24458c; font-size: 19px; font-weight: 800; line-height: 1.4; color: var(--text); }
.hp-h small { font-size: 14px; font-weight: 700; font-variant-numeric: tabular-nums; }
.hs-in { display: grid; min-width: 0; }
.hp-none { margin: 0; padding: 18px 0; font-size: 16px; font-weight: 700; }
.hp-next { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 52px; margin-bottom: 12px; padding: 0 12px 0 16px; border: 0; border-radius: 14px; background: #24458c; color: #fff; font: inherit; font-size: 16px; font-weight: 700; text-align: left; cursor: pointer;
  box-shadow: 0 2px 0 #142c5e, 0 4px 10px rgba(18,48,58,.2); transition: transform .1s, box-shadow .1s; }
.hp-next span { flex: 1; }
.hp-next:active { transform: translateY(2px); box-shadow: none; }
@media (prefers-reduced-motion: reduce) { .hp-next { transition: none; } }
</style>
