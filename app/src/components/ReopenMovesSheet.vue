<script setup lang="ts">
/**
 * 再開した棚卸の「その後の入出庫」の一覧（User決定 2026-11-30）。
 * 直した数に、これらを足し引きして今の在庫を出す（services/theoreticalStock.js）。見るだけ
 */
import LineIcon from './LineIcon.vue'
import { computed } from 'vue'
import { mergeMovements, sortRecords } from '../services/journalRecords.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import RecordRow from './RecordRow.vue'
import { isRecord } from '../composables/configShape'

const props = withDefaults(defineProps<{ day?: string, moves?: unknown[] }>(), { day: '', moves: () => [] })
const emit = defineEmits(['close'])
useEscapeKey(() => emit('close'))
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const days = computed(() => {
  const by = new Map<string, unknown[]>()
  for (const m of props.moves) {
    const d = isRecord(m) ? String(m.date ?? '') : ''
    const g = by.get(d)
    if (g) g.push(m); else by.set(d, [m])
  }
  return [...by.keys()].sort().map(d => {
    const x = new Date(`${d}T00:00:00`)
    return { date: d, label: `${x.getMonth() + 1}/${x.getDate()}（${WEEK[x.getDay()]}）`, recs: sortRecords(mergeMovements(by.get(d) ?? [])) }
  })
})
</script>

<template>
  <Teleport to="body">
    <div class="rm-bg pt-fade" @click.self="emit('close')">
      <div class="rm pt-sheet" role="dialog" :aria-label="`${day} のあとの入出庫`">
        <div class="rm-h"><b>{{ day }} のあとの入出庫</b><button type="button" class="rm-x" aria-label="閉じる" @click="emit('close')"><LineIcon name="close" /></button></div>
        <p class="rm-note">直した数に、これらを足し引きして今の在庫を出します。数は {{ day }} の時点のものを入れてください。</p>
        <section v-for="d in days" :key="d.date" class="rm-day">
          <h3>{{ d.label }}</h3>
          <div class="rm-recs"><RecordRow v-for="r in d.recs" :key="r.key" :rec="r" /></div>
        </section>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.rm-bg { position: fixed; inset: 0; z-index: 130; background: rgba(6,34,43,.4); display: flex; align-items: flex-end; justify-content: center; }
.rm { width: 100%; max-width: 600px; max-height: 85vh; overflow-y: auto; box-sizing: border-box; background: var(--surface, #fff); border-radius: 20px 20px 0 0; padding: 16px 16px calc(18px + env(safe-area-inset-bottom, 0px)); display: grid; gap: 10px; }
.rm-h { display: flex; align-items: center; gap: 8px; } .rm-h b { flex: 1; font-size: 16px; font-weight: 900; }
.rm-x { width: 34px; height: 34px; border-radius: 50%; border: none; background: #f1f5f9; color: #64748b; font-weight: 900; cursor: pointer; }
.rm-note { margin: 0; font-size: 12.5px; line-height: 1.6; color: #78350f; background: #fffbeb; border-radius: 10px; padding: 8px 10px; }
.rm-day h3 { margin: 4px 2px 6px; font-size: 12.5px; font-weight: 800; color: var(--text-muted, #4c6a72); }
.rm-recs { display: grid; gap: 6px; }
</style>
