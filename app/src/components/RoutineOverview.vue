<script setup lang="ts">
/**
 * ルーティンの実施の表（業務管理 → 履歴 →「ルーティンの実施」。以前は記録の画面の一覧とホームのヒートマップ・User 2026-12-24）。
 * 1行＝1つのルーティン、4週間をマスで。緑＝やった・赤＝抜け・黄＝途中で終わり・薄い＝予定なし。右にやった率（85%未満は赤）。押すと月のカレンダー
 */
import { computed } from 'vue'
import { checklists, checklistRuns, type Checklist } from '../composables/useChecklists.js'
import { dayStatus, statusStats, lastDays, whenLabel } from '../services/checklistSchedule.js'
import { localDateKey } from '../utils/localDate.js'

const emit = defineEmits<{ open: [cl: Checklist] }>()
const today = localDateKey()
const RED_BELOW = 85
const lists = computed(() => checklists.value.filter(cl => !cl.paused))
const days28 = lastDays(28, today)
const rows = computed(() => lists.value.map(cl => ({
  cl, marks: days28.map(d => dayStatus(cl, checklistRuns.value, d, today)), stats: statusStats(cl, checklistRuns.value, days28, today),
})))
const total = computed(() => {
  const s = rows.value.reduce((a, r) => ({ y: a.y + r.stats.y, p: a.p + r.stats.p, n: a.n + r.stats.n, late: a.late + r.stats.late }), { y: 0, p: 0, n: 0, late: 0 })
  const t = s.y + s.p + s.n
  return { ...s, rate: t ? Math.round(s.y / t * 100) : null }
})
const rateCls = (r: number | null) => (r == null ? '' : r < RED_BELOW ? 'bad' : 'good')
</script>

<template>
  <div class="ro">
        <div class="rtr-stats">
          <div><b :class="rateCls(total.rate)">{{ total.rate == null ? '—' : `${total.rate}%` }}</b><small>やった率{{ total.late ? `・うち後日 ${total.late}` : '' }}</small></div>
          <div><b class="bad">{{ total.n }}</b><small>抜け</small></div>
          <div><b class="mid">{{ total.p }}</b><small>途中で終わり</small></div>
        </div>
        <div class="rtr-list">
          <button v-for="r in rows" :key="r.cl.id" type="button" class="rtr-row" :aria-label="`${r.cl.name}の記録`" @click="emit('open', r.cl)">
            <span class="rtr-nm">{{ r.cl.name }}<small>{{ whenLabel(r.cl) }}</small></span>
            <span class="rtr-sq" aria-hidden="true"><i v-for="(m, i) in r.marks" :key="i" :class="m"></i></span>
            <span :class="['rtr-pc', rateCls(r.stats.rate)]">{{ r.stats.rate == null ? '—' : `${r.stats.rate}%` }}</span>
          </button>
          <p v-if="!rows.length" class="rtr-empty">定期がまだありません</p>
        </div>
        <div class="rtr-leg"><span><i class="y"></i>やった</span><span><i class="n"></i>抜け</span><span><i class="p"></i>途中</span><span><i class="s"></i>スキップ</span><span><i class="o"></i>予定なし</span></div>
  </div>
</template>

<style scoped>
.ro { display: grid; gap: 12px; }
.rtr-stats { display: flex; gap: 8px; }
.rtr-stats div { flex: 1; background: var(--surface); border-radius: 14px; padding: 8px; text-align: center; box-shadow: 0 1px 3px rgba(0,0,0,.05); }
.rtr-stats b { display: block; font-size: 20px; } .rtr-stats small { font-size: 10.5px; color: var(--text-muted); font-weight: 700; }
.good { color: #166534; } .bad { color: #b91c1c; } .mid { color: #92400e; }
.rtr-list { background: var(--surface); border-radius: 16px; padding: 4px 12px; box-shadow: 0 1px 3px rgba(0,0,0,.05); }
.rtr-row { width: 100%; display: flex; align-items: center; gap: 8px; padding: 9px 0; border: none; border-top: 1px solid #f1f5f9; background: none; font: inherit; color: var(--text); text-align: left; cursor: pointer; }
.rtr-row:first-child { border-top: none; }
.rtr-nm { width: 92px; flex: none; font-size: 12.5px; font-weight: 800; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.rtr-nm small { display: block; font-size: 10px; color: var(--text-muted); font-weight: 700; overflow: hidden; text-overflow: ellipsis; }
.rtr-sq { flex: 1; display: grid; grid-template-columns: repeat(14, 1fr); grid-auto-rows: 14px; gap: 2px; }
.rtr-sq i, .rtr-leg i { border-radius: 3px; background: #eef2f6; }
.rtr-sq i.s, .rtr-leg i.s { background: #94a3b8; } .rtr-sq i.y, .rtr-leg i.y { background: #22c55e; } .rtr-sq i.n, .rtr-leg i.n { background: #f87171; } .rtr-sq i.p, .rtr-leg i.p { background: #fbbf24; }
.rtr-sq i.t { background: #fff; outline: 2px solid #a5b4fc; outline-offset: -2px; }
.rtr-pc { width: 40px; flex: none; text-align: right; font-size: 12px; font-weight: 900; }
.rtr-leg { display: flex; gap: 12px; font-size: 11px; color: var(--text-muted); font-weight: 700; }
.rtr-leg i { display: inline-block; width: 11px; height: 11px; margin-right: 4px; vertical-align: -1px; }
.rtr-empty { margin: 0; padding: 14px; text-align: center; font-size: 13px; color: var(--text-muted); }
</style>
