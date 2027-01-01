<script setup lang="ts">
/**
 * ルーティンの実施の表（業務管理 → 履歴 →「繰り返しの実施」。以前は記録の画面の一覧とホームのヒートマップ・User 2026-12-24）。
 * 1行＝1つのルーティン、選んだ期間をマスで（90日は率だけ）。緑＝やった・赤＝抜け・黄＝途中で終わり・薄い＝予定なし。右にやった率（85%未満は赤）。押すと月のカレンダー
 */
import { computed, ref } from 'vue'
import { checklists, checklistRuns, type Checklist } from '../composables/useChecklists.js'
import { staffNames } from '../composables/useAuth.js'
import { dayStatus, statusStats, whenLabel } from '../services/checklistSchedule.js'
import { PERIODS, byPerson, periodDays, personOf, sumStats } from '../services/routineStats.js'
import { localDateKey } from '../utils/localDate.js'

const emit = defineEmits<{ open: [cl: Checklist] }>()
const today = localDateKey()
const RED_BELOW = 85
const period = ref('28'), person = ref<string | null>(null)   // 押した人の分だけに絞る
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
        <div class="ro-seg" role="group" aria-label="期間">
          <button v-for="p in PERIODS" :key="p.k" type="button" :aria-pressed="period === p.k" @click="period = p.k">{{ p.label }}</button>
        </div>
        <div class="rtr-stats">
          <div><b :class="rateCls(total.rate)">{{ total.rate == null ? '—' : `${total.rate}%` }}</b><small>やった率{{ total.late ? `・うち後日 ${total.late}` : '' }}</small></div>
          <div><b class="bad">{{ total.n }}</b><small>抜け</small></div>
          <div><b class="mid">{{ total.p }}</b><small>途中で終わり</small></div>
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
.ro-seg { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.ro-seg button { min-height: 44px; border: 0; border-radius: 12px; background: var(--surface, #fff); color: #303130; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
.ro-seg button[aria-pressed=true] { background: var(--accent); color: var(--on-accent); }
.ro-p { width: 100%; min-height: 48px; display: flex; align-items: center; gap: 8px; border: 0; border-top: 1px solid #f1f5f9; background: none; font: inherit; font-size: 14px; color: var(--text); text-align: left; cursor: pointer; }
.ro-p:first-child { border-top: 0; }
.ro-p b { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.ro-p span { font-size: 13px; }
.ro-p[aria-pressed=true] { background: #f0f1f0; border-radius: 10px; padding: 0 8px; }
.ro-note { display: block; padding: 4px 0 8px; font-size: 12.5px; color: #526570; }
.rtr-stats { display: flex; gap: 8px; }
.rtr-stats div { flex: 1; background: var(--surface); border-radius: 14px; padding: 8px; text-align: center; box-shadow: 0 1px 3px rgba(0,0,0,.05); }
.rtr-stats b { display: block; font-size: 20px; } .rtr-stats small { font-size: 12px; color: var(--text-muted); font-weight: 700; }
.good { color: #166534; } .bad { color: #b91c1c; } .mid { color: #92400e; }
.rtr-list { background: var(--surface); border-radius: 16px; padding: 4px 12px; box-shadow: 0 1px 3px rgba(0,0,0,.05); }
.rtr-row { width: 100%; display: flex; align-items: center; gap: 8px; padding: 9px 0; border: none; border-top: 1px solid #f1f5f9; background: none; font: inherit; color: var(--text); text-align: left; cursor: pointer; }
.rtr-row:first-child { border-top: none; }
.rtr-nm { width: 104px; flex: none; font-size: 13.5px; font-weight: 800; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.rtr-nm small { display: block; font-size: 12px; color: var(--text-muted); font-weight: 700; overflow: hidden; text-overflow: ellipsis; }
.rtr-sq { flex: 1; display: grid; grid-template-columns: repeat(14, 1fr); grid-auto-rows: 14px; gap: 2px; }
.rtr-sq i, .rtr-leg i { border-radius: 3px; background: #eef2f6; }
.rtr-sq i.s, .rtr-leg i.s { background: #94a3b8; } .rtr-sq i.y, .rtr-leg i.y { background: #22c55e; } .rtr-sq i.n, .rtr-leg i.n { background: #f87171; } .rtr-sq i.p, .rtr-leg i.p { background: #fbbf24; }
.rtr-sq i.t { background: #fff; outline: 2px solid #303130; outline-offset: -2px; }
.rtr-pc { width: 40px; flex: none; text-align: right; font-size: 12px; font-weight: 900; }
.rtr-leg { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 12px; color: var(--text-muted); font-weight: 700; }
.rtr-leg i { display: inline-block; width: 11px; height: 11px; margin-right: 4px; vertical-align: -1px; }
.rtr-empty { margin: 0; padding: 14px; text-align: center; font-size: 13px; color: var(--text-muted); }
</style>
