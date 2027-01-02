<script setup lang="ts">
/**
 * ルーティンの実施の表（業務管理 → 履歴 →「繰り返しの実施」。以前は記録の画面の一覧とホームのヒートマップ・User 2026-12-24）。
 * 1行＝1つのルーティン、選んだ期間をマスで（3か月は率だけ）。緑＝やった・赤＝抜け・黄＝途中で終わり・薄い＝予定なし。右にやった率（85%未満は赤）。押すと月のカレンダー
 */
import { computed, ref } from 'vue'
import SegPick from './SegPick.vue'
import { checklists, checklistRuns, type Checklist } from '../composables/useChecklists.js'
import { staffNames } from '../composables/useAuth.js'
import { dayStatus, statusStats, whenLabel } from '../services/checklistSchedule.js'
import { PERIODS, byPerson, periodDays, personOf, sumStats } from '../services/routineStats.js'
import { localDateKey } from '../utils/localDate.js'

const emit = defineEmits<{ open: [cl: Checklist] }>()
const today = localDateKey()
const RED_BELOW = 85
const period = ref('30'), person = ref<string | null>(null)   // 押した人の分だけに絞る
const range = computed(() => periodDays(period.value, today))
const all = computed(() => checklists.value.filter(cl => !cl.paused).map(cl => ({
  cl, marks: period.value === '90' ? [] : range.value.map(d => dayStatus(cl, checklistRuns.value, d, today)), stats: statusStats(cl, checklistRuns.value, range.value, today),
})))
const people = computed(() => byPerson(all.value, new Map(staffNames.value.map(p => [p.id, p.name ?? '']))))
const rows = computed(() => all.value.filter(r => person.value === null || personOf(r.cl) === person.value))
const total = computed(() => sumStats(rows.value.map(r => r.stats)))
const rateCls = (r: number | null) => (r == null ? '' : r < RED_BELOW ? 'bad' : 'good')
</script>

<template>
  <div class="ro">
        <SegPick v-model="period" :options="PERIODS" label="期間" :cols="4" />
        <div class="rtr-stats">
          <div><b :class="rateCls(total.rate)">{{ total.rate == null ? '—' : `${total.rate}%` }}</b><small>やった率{{ total.late ? `・うち後日 ${total.late}` : '' }}</small></div>
          <div><b class="bad">{{ total.n }}</b><small>抜け</small></div>
          <div><b class="mid">{{ total.p }}</b><small>途中</small></div>
        </div>
        <div v-if="people.length > 1" class="rtr-list" role="group" aria-label="担当者ごと">
          <button v-for="p in people" :key="p.id" type="button" class="ro-p" :aria-pressed="person === p.id" @click="person = person === p.id ? null : p.id">
            <b>{{ p.name }}</b><span>抜け {{ p.stats.n }}・途中 {{ p.stats.p }}</span><span :class="['rtr-pc', rateCls(p.stats.rate)]">{{ p.stats.rate }}%</span>
          </button>
          <small class="ro-note">今の担当で数えています。押すとその人の分だけになります</small>
        </div>
        <div class="rtr-list">
          <button v-for="r in rows" :key="r.cl.id" type="button" class="rtr-row" :aria-label="`${r.cl.name}の記録`" @click="emit('open', r.cl)">
            <span class="rtr-nm">{{ r.cl.name }}<small>{{ whenLabel(r.cl) }}</small></span>
            <span class="rtr-sq" aria-hidden="true"><i v-for="(m, i) in r.marks" :key="i" :class="m"></i></span>
            <span :class="['rtr-pc', rateCls(r.stats.rate)]">{{ r.stats.rate == null ? '—' : `${r.stats.rate}%` }}</span>
          </button>
          <p v-if="!rows.length" class="rtr-empty">繰り返しの業務がまだありません</p>
        </div>
        <div class="rtr-leg"><span><i class="y"></i>やった</span><span><i class="n"></i>抜け</span><span><i class="p"></i>途中</span><span><i class="s"></i>スキップ</span><span><i class="o"></i>予定なし</span></div>
  </div>
</template>

<style scoped>
.ro { display: grid; gap: 12px; }
:is(.ro-p, .rtr-row) { width: 100%; display: flex; align-items: center; gap: 8px; min-height: 52px; padding: 5px 0; border: 0; border-bottom: 1px solid #cfdde2; background: none; color: var(--text); font: inherit; font-size: 15px; text-align: left; cursor: pointer; }
.rtr-list { border-top: 1px solid #9db3bb; }
.ro-p b { flex: 1; min-width: 0; overflow-wrap: anywhere; } .ro-p span { font-size: 14px; }
.ro-p[aria-pressed=true] { padding: 5px 8px; border-radius: 10px; background: #24458c; color: #fff; } .ro-p[aria-pressed=true] .rtr-pc { color: #fff; }
.ro-note { display: block; padding-top: 6px; font-size: 13px; color: #3f5a62; }
.rtr-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.rtr-stats b { display: block; font-size: 20px; font-variant-numeric: tabular-nums; } .rtr-stats small { font-size: 13px; color: #3f5a62; }
.good { color: #146c43; } .bad { color: #b42318; } .mid { color: #8a4b00; }
.rtr-nm { flex: 1; min-width: 0; font-weight: 700; line-height: 1.35; overflow-wrap: anywhere; }
.rtr-nm small { display: block; font-size: 13px; font-weight: 500; color: #3f5a62; }
.rtr-sq { flex: 0 0 46%; display: grid; grid-template-columns: repeat(15, 1fr); grid-auto-rows: 13px; gap: 2px; }
.rtr-sq:empty { display: none; }
.rtr-sq i, .rtr-leg i { border-radius: 3px; background: #dbe5e9; }
.rtr-sq i.s, .rtr-leg i.s { background: #94a3b8; } .rtr-sq i.y, .rtr-leg i.y { background: #22c55e; } .rtr-sq i.n, .rtr-leg i.n { background: #f87171; } .rtr-sq i.p, .rtr-leg i.p { background: #fbbf24; }
.rtr-sq i.t { background: #fff; outline: 2px solid #24458c; outline-offset: -2px; }
.rtr-pc { width: 42px; flex: none; text-align: right; font-size: 14px; font-weight: 800; font-variant-numeric: tabular-nums; }
.rtr-leg { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 13px; color: #3f5a62; }
.rtr-leg i { display: inline-block; width: 11px; height: 11px; margin-right: 4px; vertical-align: -1px; }
.rtr-empty { margin: 0; padding: 14px 0; font-size: 14px; color: #3f5a62; }
</style>
