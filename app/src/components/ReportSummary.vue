<script setup lang="ts">
// レポートのトップの要約: 月末在庫の日付・在庫金額・前回比・かかった時間・人数・品目数。
import LineIcon from './LineIcon.vue'
import { yen, fmtDate } from '../utils/reportFormat'
import type { ReportSummary } from '../composables/useReportData'

defineProps<{
  summary: ReportSummary
  month: string | null
  manual: boolean
  canOpen: boolean
}>()
const emit = defineEmits<{ 'fix-prices': []; open: [] }>()
</script>

<template>
  <div>
    <div class="dash-summary-head">
      <span class="dash-summary-date">{{ fmtDate(summary.date) }}</span>
      <span class="dash-weekday" :class="{ sat: summary.weekday === '土', sun: summary.weekday === '日' }">
        {{ summary.weekday }}曜日
      </span>
    </div>
    <div class="dash-designate">
      {{ month?.slice(0, 4) }}年{{ +(month?.slice(5) || 0) }}月の月末在庫 ＝
      {{ fmtDate(summary.date) }}（{{ summary.weekday }}）を自動選択{{ manual ? '（手動指定）' : '' }}
    </div>
    <template v-if="summary.hasPrices">
      <div class="dash-total">{{ yen(summary.totalValue) }}</div>
      <div class="dash-total-label">在庫金額</div>
      <div
        v-if="summary.diffValue != null"
        class="dash-diff"
        :class="summary.diffValue >= 0 ? 'up' : 'down'"
      >
        前回比 {{ summary.diffValue >= 0 ? '+' : '−' }}{{ yen(Math.abs(summary.diffValue)).slice(1) }}
        （{{ (summary.diffPct ?? 0) >= 0 ? '+' : '' }}{{ summary.diffPct }}%）
      </div>
    </template>
    <template v-else>
      <div class="dash-total dash-total-muted">金額データなし</div>
      <div class="dash-total-label">単価が未設定です</div>
      <!-- 何をすれば数字が出るのかを、その場で（User 2026-11-13） -->
      <button type="button" class="dash-fix" @click="emit('fix-prices')">単価を入れる <LineIcon name="right" /></button>
    </template>
    <div class="dash-meta">
      <div v-if="summary.duration" class="dash-meta-item">
        <span class="dash-meta-icon"><LineIcon name="timer" tone /></span>{{ summary.duration }}
      </div>
      <div v-if="summary.headcount" class="dash-meta-item">
        <span class="dash-meta-icon"><LineIcon name="users" tone /></span>{{ summary.headcount }}人
      </div>
      <div class="dash-meta-item">
        <span class="dash-meta-icon"><LineIcon name="box" tone /></span>{{ summary.entered }}品目
      </div>
    </div>
    <!-- この棚卸の詳細（品目一覧・参加者・変更履歴・レポート）へ -->
    <button v-if="canOpen" type="button" class="dash-open" @click="emit('open')">この棚卸の詳細を見る <LineIcon name="right" /></button>
  </div>
</template>

<style scoped>
.dash-fix { justify-self: start; margin-top: 8px; min-height: 40px; padding: 0 14px; border-radius: 12px; border: 1px solid var(--border, #d6e6ea); background: var(--surface, #fff); color: var(--primary, #2f3130); font-size: 14px; font-weight: 800; cursor: pointer; }
.dash-open {
  display: block; width: 100%; margin-top: 12px; padding: 10px; border-radius: 10px;
  border: 1.5px solid #c5c9c7; background: #f3f4f3; color: #1f2120; font-weight: 800; font-size: 13.5px; cursor: pointer;
}

.dash-summary-head { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; flex-wrap: wrap; }
.dash-summary-date { font-size: 13px; color: #6b7280; }
.dash-designate { font-size: 11px; color: #6b7280; margin-bottom: 8px; line-height: 1.5; }
.dash-weekday {
  font-size: 12px; font-weight: 700; padding: 1px 8px; border-radius: 10px;
  background: #f3f4f3; color: #4338ca;
}
.dash-weekday.sat { background: var(--primary-weak); color: var(--primary); }
.dash-weekday.sun { background: #fef2f2; color: #dc2626; }
.dash-total { font-size: 30px; font-weight: 800; color: #111827; letter-spacing: -0.5px; }
.dash-total-muted { font-size: 20px; color: #6b7280; }
.dash-total-label { font-size: 12px; color: #6b7280; margin-top: 2px; }
.dash-diff { font-size: 13px; font-weight: 700; margin-top: 8px; }
.dash-diff.up { color: #dc2626; }
.dash-diff.down { color: var(--primary); }
.dash-meta { display: flex; gap: 16px; margin-top: 12px; padding-top: 12px; border-top: 1px solid #f3f4f6; }
.dash-meta-item { font-size: 13px; color: #4b5563; }
.dash-meta-icon { margin-right: 4px; }
</style>
