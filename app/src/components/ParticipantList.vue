<script setup lang="ts">
// 棚卸の詳細の「参加者別」。人ごとの件数（重複あり）・重複した品目・所要時間・金額と、
// 開いた人の品目。品目を押すとその品目の変更履歴を開く（emit open-item）
import { reactive } from 'vue'
import LineIcon from './LineIcon.vue'
import { toEpochMs } from '../services/participantStats.js'
import { auditActionLabel as actionLabel, auditActionClass as actionClass } from '../utils/auditAction.js'
import { fmtYen } from '../composables/useTableMoney'

/** services/participantStats の1人分 */
interface ParticipantStat {
  id: string
  name: string
  count: number
  sharedCount?: number
  activeMs?: number | null
  totalValue?: number | null
  approximate?: boolean
  entries: readonly {
    item: string; qty: number | string | null; unit: string
    action?: string | null; at?: number | string | null; shared?: boolean
  }[]
}

defineProps<{ stats: readonly ParticipantStat[] }>()
const emit = defineEmits<{ 'open-item': [item: string] }>()

function _durationLabel(ms: number) {
  const min = Math.max(1, Math.round(ms / 60000))
  if (min < 60) return `${min}分`
  const h = Math.floor(min / 60), m = min % 60
  return `${h}時間${m > 0 ? `${m}分` : ''}`
}

// 参加者ごとの開閉。件数は重複ありで数えるので、人によっては数百行になる。
// **既定は閉じた状態**にする。全員ぶんを開いて並べると、見出し（誰が何件やったか）が
// 縦に散って一覧できず、見たい人の品目に辿り着くまで他人の品目をスクロールすることになる。
// まず「誰が何件」を並べ、開いた人の品目だけを読む。
// 開いた人だけ id を持つ ＝ 未知の参加者は閉じて出る。
const openParticipants = reactive<Record<string, true>>({})
const isParticipantOpen = (id: string) => !!openParticipants[id]
function toggleParticipant(id: string) {
  if (openParticipants[id]) delete openParticipants[id]
  else openParticipants[id] = true
}

// server を経由すると数値の時刻が文字列で返ることがあり、そのまま Date に渡すと
// Invalid Date になる。toEpochMs で数値へ揃えてから整形する。
function fmtTime(ts: unknown) {
  const ms = toEpochMs(ts)
  if (ms == null) return ''
  return new Date(ms).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })
}
</script>

<template>
  <div v-if="!stats.length" class="empty-msg">参加者情報がありません</div>
  <div v-for="p in stats" :key="p.id" class="participant-section">
    <button
      class="participant-header"
      type="button"
      :aria-expanded="isParticipantOpen(p.id)"
      @click="toggleParticipant(p.id)"
    >
      <span class="participant-arrow"><LineIcon :name="isParticipantOpen(p.id) ? 'down' : 'right'" /></span>
      <span class="participant-name">{{ p.name }}</span>
      <div class="participant-meta">
        <span class="pmeta-chip">{{ p.count }}件</span>
        <span v-if="p.sharedCount" class="pmeta-chip pmeta-shared" title="他の担当者も変更した品目">
          重複 {{ p.sharedCount }}品目
        </span>
        <span v-if="p.activeMs" class="pmeta-chip"><LineIcon name="timer" tone /> {{ _durationLabel(p.activeMs) }}</span>
        <span v-if="p.totalValue != null" class="pmeta-chip pmeta-value">{{ fmtYen(p.totalValue) }}</span>
      </div>
    </button>
    <p v-if="p.approximate" v-show="isParticipantOpen(p.id)" class="participant-note">
      この棚卸には変更履歴が残っていないため、品目ごとの最終入力者だけを数えています
    </p>
    <div v-show="isParticipantOpen(p.id)" class="participant-items">
      <button
        v-for="(it, i) in p.entries" :key="`${it.item}-${i}`"
        class="pi-row" :class="{ shared: it.shared }"
        type="button"
        @click="emit('open-item', it.item)"
      >
        <span v-if="it.at" class="pi-at">{{ fmtTime(it.at) }}</span>
        <span class="pi-name">{{ it.item }}</span>
        <span v-if="it.action" class="pi-act" :class="actionClass(it.action)">{{ actionLabel(it.action) }}</span>
        <span class="pi-qty">{{ it.qty }}{{ it.unit }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
/* ── 参加者別 ── */
.participant-section {
  background: white;
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 1px 4px rgba(0,0,0,0.06);
  /* 親は縦フレックス。既定の flex-shrink のままだと、角丸のための overflow:hidden と
     あわさって**中身が縮められて切れる**（品目が最後まで出ない）。縮めない。 */
  flex-shrink: 0;
}

.participant-header {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 12px 14px;
  background: #f6fafb;
  border: none;
  border-bottom: 1px solid #d6e6ea;
  flex-wrap: wrap;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.participant-arrow {
  font-size: 10px;
  width: 12px;
  flex-shrink: 0;
  color: var(--text-muted, #587076);
}

.participant-name {
  font-size: 14px;
  font-weight: 700;
  color: var(--text-primary, #12303a);
  flex-shrink: 0;
}

.participant-meta {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.pmeta-chip {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted, #4c6a72);
  background: #d6e6ea;
  padding: 2px 8px;
  border-radius: 10px;
}

.pmeta-value {
  color: var(--primary, var(--primary-bright));
  background: var(--primary-weak);
}

/* 開いた担当者の品目。担当者の見出し（名前・件数・金額）を画面に残したまま、
   ここだけをスクロールして全品目を見られるようにする。
   面の高さを超えるぶんは切らずに、この入れ物の中で送る。 */
.participant-items {
  padding: 4px 0;
  max-height: 55dvh;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.pi-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 8px 14px;
  font-size: 13px;
  border: none;
  border-bottom: 1px solid #edf5f7;
  background: none;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
/* 他の担当者も変更した品目 */
.pi-row.shared { background: #fff7ed; }
.pi-row.shared .pi-name { font-weight: 700; color: #9a3412; }
.pi-row:last-child { border-bottom: none; }

.participant-note {
  margin: 0 0 6px;
  font-size: 11.5px;
  color: var(--text-muted, #587076);
  line-height: 1.6;
}

.pmeta-shared { background: #fff7ed !important; color: #c2410c !important; }

.pi-act {
  font-size: 11px;
  font-weight: 800;
  color: #4c6a72;
  flex-shrink: 0;
  margin-right: 8px;
}
.act-new     { background: #dcfce7; color: #15803d; }
.act-add     { background: var(--primary-soft); color: var(--primary-deep); }
.act-over    { background: #fef9c3; color: #854d0e; }
.act-remove  { background: #fee2e2; color: #b91c1c; }
.act-flag    { background: #fff7ed; color: #9a3412; }
.pi-act.act-new { color: #059669; }
.pi-act.act-add { color: #2f3130; }
.pi-act.act-over { color: #b45309; }
.pi-act.act-remove { color: #b91c1c; }

.pi-at {
  font-size: 11.5px;
  color: var(--text-muted, #587076);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
  margin-right: 8px;
}

.pi-name {
  color: var(--text-primary, #12303a);
  font-weight: 500;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-right: 8px;
}

.pi-qty {
  font-size: 13px;
  font-weight: 700;
  color: var(--primary, var(--primary-bright));
  white-space: nowrap;
  flex-shrink: 0;
}

/* ── 空の面 ── */
.empty-msg {
  text-align: center;
  color: var(--text-muted, #4c6a72);
  font-size: 13px;
  padding: 32px 16px;
}
</style>
