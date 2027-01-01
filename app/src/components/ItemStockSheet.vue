<script setup lang="ts">
/**
 * ホームの品目シート（User決定 2026-10-03・モックで確認）。
 *
 * 一覧の行をタップして開く。ここで入庫・出庫をその場で登録できる。
 * - 在庫＝理論在庫（直近の棚卸＋入庫−出庫・PROD-001）。下に内訳
 * - 入庫欄と出庫欄は別々。両方に入れたら差し引かず、入庫1件・出庫1件として記録する
 * - 登録ボタンは数を入れたときだけ出す
 * - 品目の情報（写真・単位・入数・ジャンル・単価・商品コード）と「直す」
 * - この品目だけの月カレンダー（入庫 +n／出庫 −n の2段・棚卸した日は「棚n」）と、日の明細
 * - 棚卸の最中は入出庫を止める（数え直しの最中に見込みを動かさない）
 * - 明細の「取り消す」は記録を残して印を付ける。取り消してから24時間は「元に戻す」（migration 0019）
 * - 入庫に日付（期限のあるものは期限・ないものは買った日）。入庫1回ごとに別の束として残りを出す（User決定 2026-10-27）
 * 発注点・目安・補充目標はここに出さない（発注点は管理タブへ移す）。
 */
import { stocktakeLockText } from '../composables/stocktakeLock.js'
import LineIcon from './LineIcon.vue'
import { ref, computed, watch } from 'vue'
import { useHorizontalSwipe } from '../composables/useSwipe.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { itemDayLog } from '../services/itemDayLog.js'
import { itemImageUrl } from '../services/itemImages.js'
import { localDateKey } from '../utils/localDate.js'
import { canRestoreMovement } from '../composables/useMovements.js'
import { expiryOf, expiryLabel } from '../services/stockDates.js'
import { itemIdOf } from '../composables/useConfig.js'
import ChangeLog from './ChangeLog.vue'
import type { StockDate } from '../services/stockDates.js'
import type { DayEntry, DayTotals } from '../services/itemDayLog.js'

const props = withDefaults(defineProps<{
  item: string
  unit?: string
  counted?: number | null   // 在庫（理論在庫）
  basis?: string
  lot?: number | string | null
  price?: number | string | null
  category?: string
  code?: string
  imageRef?: string
  movements?: readonly unknown[]
  snapshots?: readonly unknown[]
  editable?: boolean    // 品目の情報を直せる（完了の確定待ちでは false）
  stocktakeOpen?: boolean // 棚卸の最中（入出庫を止める）
  canMove?: boolean        // 入出庫の権限
  reorder?: number | null         // 発注点（null は未設定）
  canReorder?: boolean    // 発注点を直せる（発注の設定の権限）
  origin?: string        // 登録の由来（手入力 10/27・取り込み など）
  dates?: readonly StockDate[]    // 残っている束（services/stockDates.js の stockDatesOf・古い順）
  dateKind?: string      // 入庫の日付の既定（'exp' 期限 | 'buy' 買った日）
  // 前後の品目へ（一覧の今の並び・User 2026-12-02）。左右スワイプか、上の ‹ › で
  canPrev?: boolean
  canNext?: boolean
  position?: string        // 例 '3 / 24'
}>(), {
  unit: '', counted: null, basis: '', lot: null, price: null, category: '', code: '', imageRef: '',
  movements: () => [], snapshots: () => [], editable: true, stocktakeOpen: false, canMove: true, reorder: null, canReorder: false,
  origin: '', dates: () => [], dateKind: 'buy', canPrev: false, canNext: false, position: '',
})
// adjust: 入れる・減らす（在庫の画面のテンキーで入れ、下の帯で記録する・D-050）
// field: 品目の情報の1項目を押した（その場で直す・User 2026-12-05）。edit: 写真・削除などの残りの操作
const emit = defineEmits<{
  reorder: [], adjust: [dir: 'in' | 'out'], void: [movementId: unknown], restore: [movementId: unknown],
  edit: [], field: [k: string], close: [], prev: [], next: [],
}>()
useEscapeKey(() => emit('close'))

const fmt = (n: unknown) => (Math.round(Number(n) * 1000) / 1000).toLocaleString('ja-JP')

// ── 前後の品目へ（左右スワイプ・‹ ›）──
const slideDir = ref('')   // 'next' | 'prev'（次の品目の出し方）
function go(dir: 'next' | 'prev') {
  if (dir === 'next' ? !props.canNext : !props.canPrev) return
  slideDir.value = dir
  if (dir === 'next') emit('next'); else emit('prev')
}
const swipe = useHorizontalSwipe({ onLeft: () => go('next'), onRight: () => go('prev'), threshold: 60 })

const _md = (key: string) => { const [, m, d] = key.split('-').map(Number); return `${m}/${d}` }
const dateRows = computed(() => props.dates.map((d, i) => {
  const e = d.kind === 'exp' ? expiryOf([d]) : null
  return {
    key: `${d.movementId || 'none'}-${i}`,
    label: !d.date ? '日付なし（以前からの分）' : d.kind === 'exp' ? `${_md(d.date)} 期限` : `${_md(d.date)} 購入`,
    sub: e ? expiryLabel(e) : '',
    level: e?.level || '',
    qty: d.qty,
  }
}))

// ── カレンダー ─────────────────────────────
const log = computed(() => itemDayLog(props.item, props.movements, props.snapshots))
function _monthOf(key: string) { const [y = 0, m = 0] = key.split('-').map(Number); return { y, m } }
const selDay = ref(localDateKey())
const month = ref(_monthOf(selDay.value))
function moveMonth(d: number) {
  let { y, m } = month.value
  m += d
  if (m < 1) { m = 12; y-- } else if (m > 12) { m = 1; y++ }
  month.value = { y, m }
}
const cells = computed(() => {
  const { y, m } = month.value
  const first = new Date(y, m - 1, 1).getDay()
  const days = new Date(y, m, 0).getDate()
  const out: ({ blank: true, key: string } | { blank?: undefined, key: string, d: number, t: DayTotals | null })[] = []
  for (let i = 0; i < first; i++) out.push({ blank: true, key: `b${i}` })
  for (let d = 1; d <= days; d++) {
    const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    out.push({ key, d, t: log.value.days[key] || null })
  }
  return out
})
const dayEntries = computed(() => log.value.entries[selDay.value] || [])
const dayLabel = computed(() => { const [, m, d] = selDay.value.split('-').map(Number); return `${m}月${d}日` })
const KIND: Record<string, string> = { in: '入庫', out: '出庫', st: '棚卸' }
// 取り消せるのは品目シートで登録した1品目の記録だけ（納品取込などは入出庫ページで扱う）
const canInput = computed(() => props.canMove && !props.stocktakeOpen)
const canVoid = (e: DayEntry) => canInput.value && e.kind !== 'st' && !e.deleted && e.quick
const canRestore = (e: DayEntry) => canInput.value && e.deleted && canRestoreMovement(e)
function doVoid(e: DayEntry) {
  emit('void', e.movementId)
  note.value = `${KIND[e.kind]} ${fmt(e.qty)}${e.unit || props.unit} を取り消しました（24時間以内なら元に戻せます）`
}
function doRestore(e: DayEntry) {
  emit('restore', e.movementId)
  note.value = `${KIND[e.kind]} ${fmt(e.qty)}${e.unit || props.unit} を元に戻しました`
}
const note = ref('')
const infoFields = computed(() => [
  { k: 'unit', label: '単位', value: props.unit || '—' },
  { k: 'lot', label: 'ケース入数', value: props.lot || '—' },
  { k: 'reorder', label: '発注点', value: props.reorder ?? '—', hide: !props.canReorder },
  { k: 'category', label: '分類', value: props.category || '—' },
  { k: 'price', label: '単価', value: props.price != null && props.price !== '' ? `¥${Number(props.price).toLocaleString('ja-JP')}` : '—' },
  { k: 'code', label: '商品コード', value: props.code || '—' },
  { k: 'image', label: '写真', value: props.imageRef ? 'あり' : 'なし' },
].filter(f => !f.hide))
function onField(k: string) { if (k === 'reorder') emit('reorder'); else if (k === 'image') emit('edit'); else emit('field', k) }
const imgSrc = computed(() => itemImageUrl(props.imageRef, 't'))
// 前後の品目へ移ったら、選んだ日を戻す
watch(() => props.item, () => { note.value = ''; selDay.value = localDateKey() })
</script>

<template>
  <div class="modal-overlay" @click.self="emit('close')">
    <div class="modal-sheet is-sheet" role="dialog" aria-modal="true" :aria-label="item"
      @touchstart.passive="swipe.onTouchStart" @touchmove.passive="swipe.onTouchMove" @touchend.passive="swipe.onTouchEnd" @touchcancel.passive="swipe.onTouchCancel">
      <div class="sheet-handle"></div>
      <div v-if="canPrev || canNext" class="is-pager">
        <button type="button" :disabled="!canPrev" aria-label="前の品目" @click="go('prev')"><LineIcon name="left" /> 前</button>
        <span>{{ position }}</span>
        <button type="button" :disabled="!canNext" aria-label="次の品目" @click="go('next')">次 <LineIcon name="right" /></button>
      </div>
      <div :key="item" :class="['is-slide', slideDir && `from-${slideDir}`]">

      <div class="is-head">
        <span class="is-av" aria-hidden="true">
          <img v-if="imgSrc" :src="imgSrc" alt="" />
          <span v-else class="is-noimg">no<br>image</span>
        </span>
        <button v-if="editable" type="button" class="is-name is-tap" :aria-label="`${item}の名前を直す`" @click="emit('field', 'name')">{{ item }}</button>
        <span v-else class="is-name">{{ item }}</span>
        <button class="is-x" type="button" aria-label="閉じる" @click="emit('close')"><LineIcon name="close" /></button>
      </div>

      <div class="is-stock">
        <div>
          <div class="is-lbl">在庫</div>
          <div class="is-val">
            <template v-if="counted != null">{{ fmt(counted) }}<small>{{ unit }}</small></template>
            <template v-else>—</template>
          </div>
        </div>
        <div v-if="basis" class="is-basis">{{ basis }}</div>
      </div>

      <section v-if="dateRows.length && dates.some(d => d.date)" class="is-dates" aria-label="残っている日付">
        <div class="is-lbl">残っている日付 <small>古いものから使ったとみなします</small></div>
        <div v-for="r in dateRows" :key="r.key" :class="['is-date', r.level]">
          <span>{{ r.label }}<small v-if="r.sub">{{ r.sub }}</small></span>
          <b>{{ fmt(r.qty) }}<small>{{ unit }}</small></b>
        </div>
      </section>

      <div v-if="stocktakeOpen" class="is-locked" role="status">{{ stocktakeLockText }}</div>
      <!-- 入れる・減らすは在庫の画面のテンキーで入れ、下の帯の「記録」で残す（D-050・2026-12-03） -->
      <div v-else-if="canMove" class="is-adj">
        <button type="button" class="in" @click="emit('adjust', 'in')"><LineIcon name="plus" /> 入れる</button>
        <button type="button" class="out" @click="emit('adjust', 'out')"><LineIcon name="minus" /> 減らす</button>
      </div>
      <div v-if="note" class="is-done" role="status">{{ note }}</div>

      <section class="is-sec">
        <h3>品目の情報</h3>
        <!-- 項目を押すとその場で直す（「編集する」はやめた・User 2026-12-05） -->
        <div class="is-info">
          <component :is="editable ? 'button' : 'div'" v-for="f in infoFields" :key="f.k" :type="editable ? 'button' : undefined"
            :class="{ 'is-tap': editable }" :data-field="f.k" @click="editable && onField(f.k)">
            <!-- 読み上げは見える文字＋「を直す」（aria-label にすると見える値と名前が食い違う → axe） -->
            <small>{{ f.label }}</small><b>{{ f.value }}</b><span v-if="editable" class="vh">を直す</span>
          </component>
          <div v-if="origin" class="is-origin"><small>登録</small><b>{{ origin }}</b></div>
        </div>
      </section>

      <section class="is-sec">
        <h3>この品目のカレンダー</h3>
        <div class="is-calbar">
          <button type="button" aria-label="前の月" @click="moveMonth(-1)"><LineIcon name="left" /></button>
          <b>{{ month.y }}年{{ month.m }}月</b>
          <button type="button" aria-label="次の月" @click="moveMonth(1)"><LineIcon name="right" /></button>
        </div>
        <div class="is-cal">
          <span v-for="w in ['日','月','火','水','木','金','土']" :key="w" class="is-wd">{{ w }}</span>
          <template v-for="c in cells" :key="c.key">
            <span v-if="c.blank" class="is-cell blank"></span>
            <button v-else type="button" :class="['is-cell', { sel: c.key === selDay }]" :data-day="c.key" @click="selDay = c.key">
              <span class="is-d">{{ c.d }}</span>
              <span v-if="c.t" class="is-ns">
                <span v-if="c.t.st != null" class="n st">棚{{ fmt(c.t.st) }}</span>
                <span v-if="c.t.in" class="n in">+{{ fmt(c.t.in) }}</span>
                <span v-if="c.t.out" class="n out">−{{ fmt(c.t.out) }}</span>
              </span>
            </button>
          </template>
        </div>
        <div class="is-legend"><span class="l-in">入庫</span><span class="l-out">出庫</span><span class="l-st">棚卸の数</span></div>

        <div class="is-day">
          <div class="is-dh">{{ dayLabel }}</div>
          <div v-for="e in dayEntries" :key="e.key" :class="['is-ent', { del: e.deleted }]">
            <span class="is-t">{{ e.time }}</span>
            <span>
              <span :class="['is-k', e.kind]">{{ KIND[e.kind] }} {{ e.kind === 'out' ? '−' : e.kind === 'in' ? '+' : '' }}{{ fmt(e.qty) }}{{ e.unit || unit }}</span>
              <span v-if="e.by || e.deleted" class="is-who">{{ e.by }}{{ e.by && e.deleted ? '・' : '' }}{{ e.deleted ? '取り消し済み' : '' }}</span>
            </span>
            <button v-if="canVoid(e)" type="button" class="is-act" @click="doVoid(e)">取り消す</button>
            <button v-else-if="canRestore(e)" type="button" class="is-act restore" @click="doRestore(e)">元に戻す</button>
            <span v-else></span>
          </div>
          <div v-if="!dayEntries.length" class="is-empty">この日の入庫・出庫・棚卸はありません</div>
        </div>
      </section>

      <!-- 変更の記録（AUDIT-001）。品目は ID でも名前でも残っている -->
      <ChangeLog target="config" :ids="[itemIdOf(item), item]" />

      <!-- 削除・統合などは奥へ（日々は使わない） -->
      <button v-if="editable" type="button" class="is-more" @click="emit('edit')">削除・統合など <LineIcon name="right" /></button>
      </div><!-- /.is-slide -->
    </div>
  </div>
</template>

<style scoped>
.is-sheet { max-height: 92vh; overflow-y: auto; display: grid; gap: 12px; }
.is-head { display: grid; grid-template-columns: 52px 1fr auto; gap: 10px; align-items: center; }
.is-av { width: 52px; height: 52px; border-radius: 50%; overflow: hidden; border: 1px solid #d6e6ea; background: #edf5f7; display: flex; align-items: center; justify-content: center; }
.is-av img { width: 100%; height: 100%; object-fit: cover; }
.is-noimg { font-size: 9px; font-weight: 700; color: #587076; text-align: center; line-height: 1.1; }
.is-name { font-size: 18px; font-weight: 800; color: #0b2229; overflow-wrap: anywhere; }
.is-x { border: none; background: none; font-size: 20px; color: #587076; cursor: pointer; }
.is-stock { background: #f3f4f3; border-radius: 14px; padding: 12px 14px; display: flex; justify-content: space-between; align-items: flex-end; gap: 10px; }
.is-lbl { font-size: 12px; font-weight: 700; color: #4c6a72; }
.is-val { font-size: 30px; font-weight: 800; color: var(--primary, #2f3130); font-variant-numeric: tabular-nums; }
.is-val small { font-size: 14px; margin-left: 2px; }
.is-basis { font-size: 11px; color: #4c6a72; text-align: right; }
.is-locked { background: #fffbeb; color: #b45309; border-radius: 10px; padding: 9px 12px; font-size: 12.5px; font-weight: 700; }
.is-dates { display: grid; gap: 4px; }
.is-lbl small { font-weight: 600; color: #587076; margin-left: 4px; }
.is-date { display: flex; justify-content: space-between; align-items: center; gap: 8px; background: #f6fafb; border-radius: 10px; padding: 7px 10px; font-size: 13px; font-weight: 700; color: #1f3d45; }
.is-date small { display: block; font-size: 11px; font-weight: 700; color: #587076; }
.is-date b small { display: inline; margin-left: 2px; }
.is-date.soon { background: #fffbeb; } .is-date.soon small { color: #b45309; }
.is-date.over { background: #fef2f2; } .is-date.over small, .is-date.over span { color: #dc2626; }
.is-adj { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.is-adj button { min-height: 46px; border: none; border-radius: 12px; font: inherit; font-size: 15px; font-weight: 900; color: #fff; cursor: pointer; }
.is-adj .in { background: #15803d; } .is-adj .out { background: #dc2626; }
.is-done { background: #f0fdf4; color: #15803d; border-radius: 10px; padding: 8px 10px; font-size: 13px; font-weight: 700; }
.is-sec { display: grid; gap: 6px; }
.is-sec h3 { margin: 0; font-size: 13px; color: #4c6a72; display: flex; justify-content: space-between; align-items: center; }
.is-origin { grid-column: 1 / -1; }
.is-info { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.is-info > * { background: #f6fafb; border-radius: 10px; padding: 7px 8px; min-width: 0; border: none; font: inherit; text-align: left; color: inherit; }
.is-info > .is-tap { cursor: pointer; box-shadow: inset 0 0 0 1px #d6e6ea; -webkit-tap-highlight-color: transparent; }
.is-info > .is-tap:active { background: #f2f3f2; }
.is-name.is-tap { border: none; background: none; padding: 0; font-family: inherit; text-align: left; cursor: pointer; text-decoration: underline dotted #9fb6bc; text-underline-offset: 4px; }
.is-more { display: block; margin: 14px auto 4px; border: none; background: none; color: #4c6a72; font: inherit; font-size: 13px; font-weight: 700; padding: 8px 12px; cursor: pointer; }
.is-info small { display: block; font-size: 10px; color: #587076; }
.is-info b { font-size: 14px; color: #0b2229; overflow-wrap: anywhere; }
.is-calbar { display: flex; justify-content: space-between; align-items: center; }
.is-calbar button { border: none; background: #edf5f7; border-radius: 8px; width: 34px; height: 28px; cursor: pointer; font-size: 14px; }
.is-cal { display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px; }
.is-wd { font-size: 10px; text-align: center; color: #587076; }
.is-cell { min-height: 48px; border-radius: 8px; background: #f6fafb; padding: 3px; display: grid; grid-template-rows: auto 1fr; font-size: 10px; border: 2px solid transparent; cursor: pointer; text-align: left; }
.is-cell.blank { background: none; cursor: default; }
.is-cell.sel { border-color: var(--primary, #2f3130); }
.is-d { color: #587076; }
.is-ns { display: grid; justify-items: center; align-content: center; line-height: 1.15; }
.n { font-weight: 800; font-size: 11px; font-variant-numeric: tabular-nums; }
.n.in { color: #15803d; } .n.out { color: #dc2626; } .n.st { color: #7c3aed; font-size: 10px; }
.is-legend { display: flex; gap: 12px; font-size: 11px; color: #4c6a72; }
.is-legend span::before { content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 4px; vertical-align: middle; }
.is-legend .l-in::before { background: #15803d; } .is-legend .l-out::before { background: #dc2626; } .is-legend .l-st::before { background: #7c3aed; }
.is-day { border: 1px solid #d6e6ea; border-radius: 12px; overflow: hidden; }
.is-dh { padding: 8px 10px; font-weight: 800; font-size: 13px; background: #f6fafb; }
.is-ent { display: grid; grid-template-columns: 46px 1fr auto; gap: 8px; align-items: center; padding: 8px 10px; border-top: 1px solid #d6e6ea; font-size: 13px; }
.is-ent.del .is-t, .is-ent.del .is-k, .is-ent.del .is-who { opacity: .55; } .is-ent.del .is-k { text-decoration: line-through; }
.is-act { border: 1px solid #d6e6ea; background: #fff; color: #4c6a72; border-radius: 8px; padding: 4px 9px; font-size: 11.5px; font-weight: 700; cursor: pointer; }
.is-act.restore { color: var(--primary, #2f3130); border-color: var(--primary, #2f3130); }
.is-t { color: #587076; font-variant-numeric: tabular-nums; }
.is-k { font-weight: 800; } .is-k.in { color: #15803d; } .is-k.out { color: #dc2626; } .is-k.st { color: #7c3aed; }
.is-who { color: #587076; font-size: 11px; margin-left: 6px; }
.is-empty { padding: 10px; font-size: 12px; color: #587076; }
.is-pager { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: -2px 0 6px; font-size: 12px; color: #4c6a72; }
.is-pager button { border: none; border-radius: 10px; padding: 6px 12px; background: #eef4f6; font: inherit; font-weight: 800; color: #0b2229; cursor: pointer; }
.is-pager button:disabled { opacity: .35; cursor: default; }
.is-slide.from-next { animation: isFromNext .24s cubic-bezier(.2,.8,.2,1); }
.is-slide.from-prev { animation: isFromPrev .24s cubic-bezier(.2,.8,.2,1); }
@keyframes isFromNext { from { transform: translateX(28%); opacity: 0; } to { transform: none; opacity: 1; } }
@keyframes isFromPrev { from { transform: translateX(-28%); opacity: 0; } to { transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .is-slide.from-next, .is-slide.from-prev { animation: none; } }
</style>
