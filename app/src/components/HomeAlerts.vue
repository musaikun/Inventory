<script setup lang="ts">
/**
 * 今日の一番上の「要確認」（UX-001・User 2027-01-01）: 引き継ぎの依頼・差し戻しなど、返事の要るもの。無ければ何も出さない。
 * 3件以上は1件だけ見せて畳む（今日のタスクを押し下げない）。行の「！」からは、畳んだ中の行も開いて光らせる（locate）
 */
import { computed, nextTick, ref } from 'vue'
import LineIcon from './LineIcon.vue'

interface Alert { t: { id: string, text: string, progress?: unknown }, why: string }
const props = defineProps<{ rows: readonly Alert[] }>()
const emit = defineEmits<{ open: [r: { type: 'progress' | 'task', id: string }] }>()
const root = ref<HTMLElement | null>(null), all = ref(false)
const shown = computed(() => (all.value || props.rows.length < 3 ? props.rows : props.rows.slice(0, 1)))

/** その業務の行まで送り、色をふわっと出して消す（揺らさない・User 2026-12-28） */
async function locate(id: string) {
  if (!shown.value.some(x => x.t.id === id)) all.value = true
  await nextTick()
  const row = [...root.value?.querySelectorAll<HTMLElement>('[data-handoff]') ?? []].find(b => b.dataset.handoff === id)
  if (!row) return
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches, list = row.closest('.ht-list')
  row.focus({ preventScroll: true })
  row.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: calm ? 'instant' : 'smooth' })
  const off = 'rgba(255,237,200,0)', on = 'rgb(255,237,200)'
  const light = () => row.animate([{ background: off }, { background: on, offset: .25 }, { background: on, offset: .55 }, { background: off }], { duration: 1600, easing: 'ease-in-out' })
  if (!list || calm) { light(); return }
  // 送り終わってから光らせる
  let timer = 0
  const wait = () => { clearTimeout(timer); timer = window.setTimeout(() => { list.removeEventListener('scroll', wait); light() }, 90) }
  list.addEventListener('scroll', wait)
  wait()
}
defineExpose({ locate })
</script>

<template>
  <section v-if="rows.length" ref="root" aria-label="要確認">
    <h3 class="ht-dayh al"><LineIcon name="alert" size="17" /> 要確認 {{ rows.length }}</h3>
    <button v-for="{ t, why } in shown" :key="t.id" :data-handoff="t.id" class="ht-card" type="button" @click="emit('open', { type: t.progress ? 'progress' : 'task', id: t.id })">
      <span class="ht-nm"><span class="ht-t1"><b>{{ t.text }}</b></span><span class="ht-t2">{{ why }}</span></span><span class="ht-go" aria-hidden="true"><LineIcon name="right" /></span>
    </button>
    <button v-if="shown.length < rows.length" type="button" class="more" @click="all = true">ほか {{ rows.length - shown.length }}件 <LineIcon name="down" size="18" /></button>
  </section>
</template>

<style scoped src="./HomeTop.css"></style>
<style scoped>
.al { display: flex; align-items: center; gap: 5px; color: #b42318; }
.more { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 44px; padding: 0 5px 0 22px; border: 0; border-top: 1px solid var(--ln); background: none; font: inherit; font-size: 13.5px; font-weight: 700; color: inherit; cursor: pointer; }
</style>
