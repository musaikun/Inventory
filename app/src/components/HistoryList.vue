<script setup lang="ts">
import { ref, computed } from 'vue'
import LineIcon from './LineIcon.vue'
import { canSeeMoney } from '../composables/useAuth.js'
import { useDayNotes } from '../composables/useDayNotes.js'
import { useHistoryRecords, type StockSession } from '../composables/useHistoryRecords'
import { isRecord } from '../composables/configShape'
import { WEEK } from '../services/historyDays'

// 履歴の「一覧」: 業務ごとに日付を探し、詳細へ飛ぶ。
const props = withDefaults(defineProps<{ sessions?: unknown[] }>(), { sessions: () => [] })
const emit = defineEmits<{ 'view-session': [s: StockSession]; 'pick-day': [key: string] }>()

const { isImported, stockByDate, orderByDate, moveByDate, stockItemCount, stockValue, orderValue, importedMd } = useHistoryRecords(() => props.sessions)
// 日別メモ（書くのは日誌の1日）
const { getNote, noteDates } = useDayNotes()

type Kind = 'all' | 'stock' | 'order' | 'in' | 'out' | 'memo'
interface KindMeta { key: Kind; label: string; dot?: string }
const KINDS: KindMeta[] = [
  { key: 'all',   label: 'すべて' },
  { key: 'stock', label: '棚卸', dot: 'dot-stock' },
  { key: 'order', label: '発注', dot: 'dot-order' },
  { key: 'in',    label: '入庫', dot: 'dot-in' },
  { key: 'out',   label: '出庫', dot: 'dot-out' },
  { key: 'memo',  label: 'メモ' },
]
type RowKind = Exclude<Kind, 'all'>
const KIND_META = Object.fromEntries(KINDS.map(k => [k.key, k]))
const metaOf = (k: RowKind): KindMeta => KIND_META[k] ?? { key: k, label: k }
interface Row { id: string; key: string; kind: RowKind; s?: StockSession; recId?: unknown; info: unknown; amount: unknown; head?: undefined }
interface Head { id: string; head: string }
const asMoveKind = (t: unknown): RowKind | null => (t === 'in' || t === 'out' ? t : null)

const listKind = ref<Kind>('all')
const listRows = computed(() => {
  const rows: Row[] = []
  const want = (k: Kind) => listKind.value === 'all' || listKind.value === k
  if (want('stock')) for (const [k, arr] of Object.entries(stockByDate.value)) for (const x of arr) {
    const v = stockValue(x)
    rows.push({ id: 's:' + String(x.id), key: k, kind: 'stock', s: x, info: `${String(stockItemCount(x))}品目${isImported(x) ? `・${importedMd(x)}に取込` : ''}`, amount: v.amount })
  }
  if (want('order')) for (const [k, arr] of Object.entries(orderByDate.value)) for (const o of arr) {
    rows.push({ id: 'o:' + String(o.id), key: k, kind: 'order', recId: o.id, info: `${o.supplier ? String(o.supplier) + '・' : ''}${o.lines.length}品目`, amount: orderValue(o).amount })
  }
  for (const [k, arr] of Object.entries(moveByDate.value)) for (const m of arr) {
    const kind = asMoveKind(m.type)
    if (!kind || !want(kind)) continue
    rows.push({ id: 'm:' + String(m.id), key: k, kind, recId: m.id, info: `${m.lines.length}品目${m.note ? '・' + String(m.note) : ''}`, amount: orderValue(m).amount })
  }
  if (want('memo')) for (const k of noteDates()) {
    const n: unknown = getNote(k)
    rows.push({ id: 'n:' + k, key: k, kind: 'memo', info: (isRecord(n) && n.text) || 'メモ', amount: null })
  }
  const ORDER = { stock: 0, order: 1, in: 2, out: 3, memo: 4 }
  rows.sort((a, b) => b.key.localeCompare(a.key) || ORDER[a.kind] - ORDER[b.kind])
  // 月ごとの見出し
  const out: (Row | Head)[] = []
  let month = ''
  for (const r of rows) {
    const m = r.key.slice(0, 7)
    if (m !== month) { month = m; out.push({ id: 'h:' + m, head: `${Number(m.slice(0, 4))}年${Number(m.slice(5, 7))}月` }) }
    out.push(r)
  }
  return out
})
function listDateLabel(k: string) {
  const dt = new Date(k + 'T00:00:00')
  return `${dt.getMonth() + 1}/${dt.getDate()}（${WEEK[dt.getDay()]}）`
}
function onListTap(r: Row) {
  if (r.kind === 'stock' && r.s) { emit('view-session', r.s); return }
  emit('pick-day', r.key)
}
function fmtYen(v: unknown) {
  return v == null ? '' : `¥${typeof v === 'number' ? v.toLocaleString() : String(v)}`
}
</script>

<template>
  <div class="hc-kinds">
    <button
      v-for="k in KINDS" :key="k.key" type="button"
      :class="['hc-kind', { on: listKind === k.key }]" @click="listKind = k.key"
    ><span v-if="k.dot" :class="['dot', k.dot]"></span>{{ k.label }}</button>
  </div>
  <div class="hc-list">
    <div v-if="!listRows.length" class="hc-empty">記録はありません</div>
    <template v-for="r in listRows" :key="r.id">
      <div v-if="r.head" class="hc-list-month">{{ r.head }}</div>
      <button v-else-if="'kind' in r" type="button" class="hc-list-row" @click="onListTap(r)">
        <span class="hc-list-date">{{ listDateLabel(r.key) }}</span>
        <span class="hc-list-kind"><span v-if="metaOf(r.kind).dot" :class="['dot', metaOf(r.kind).dot]"></span><LineIcon v-if="r.kind === 'memo'" name="note" tone />{{ r.kind === 'memo' ? ' メモ' : metaOf(r.kind).label }}</span>
        <span class="hc-list-info">{{ r.info }}</span>
        <span v-if="canSeeMoney && r.amount != null" class="hc-list-amt">{{ fmtYen(r.amount) }}</span>
        <span class="hc-list-arrow"><LineIcon name="right" /></span>
      </button>
    </template>
  </div>
</template>

<style scoped>
.hc-kinds { flex-shrink: 0; display: flex; gap: 5px; }
.hc-kind {
  flex: 1 1 0; min-width: 0; justify-content: center; white-space: nowrap;
  display: inline-flex; align-items: center; gap: 2px; min-height: 36px; padding: 4px 2px;
  border: 1.5px solid #bfd6dc; border-radius: 16px; background: #fff; color: #3d5a62;
  font-size: 12px; font-weight: 700; cursor: pointer; -webkit-tap-highlight-color: transparent;
}
.hc-kind.on { border-color: var(--primary, #2f3130); background: #f3f4f3; color: var(--primary, #2f3130); }
.hc-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; }
.hc-list-month { font-size: 11.5px; font-weight: 800; color: #4c6a72; padding: 10px 2px 4px; }
.hc-list-row {
  display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 6px 10px; margin-bottom: 6px;
  border: 1px solid #d6e6ea; border-radius: 10px; background: #fff; text-align: left; cursor: pointer; font: inherit;
  -webkit-tap-highlight-color: transparent;
}
.hc-list-date { flex-shrink: 0; width: 76px; white-space: nowrap; font-size: 13px; font-weight: 800; color: #12303a; }
.hc-list-kind { flex-shrink: 0; display: inline-flex; align-items: center; gap: 3px; font-size: 12px; font-weight: 700; color: #3d5a62; }
.hc-list-info { flex: 1; min-width: 0; font-size: 12px; color: #4c6a72; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hc-list-amt { flex-shrink: 0; font-size: 12px; font-weight: 700; color: #1f3d45; }
.hc-list-arrow { flex-shrink: 0; color: #bfd6dc; font-size: 16px; }
/* 種類の点。カレンダーのドットと同じ色 */
.dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: currentColor; color: #587076; flex: none; }
.dot-stock { color: #2f3130; }
.dot-order { color: #ea580c; }
.dot-in    { color: #16a34a; }
.dot-out   { color: #dc2626; }
.hc-empty { padding: 20px; text-align: center; color: #9ca3af; font-size: 13px; }
</style>
