<script setup lang="ts">
/**
 * 完了した棚卸のレポート（中身）。履歴から開く詳細画面と、共有URLの閲覧画面で同じものを出す
 * （User指示 2026-09-30：閲覧用のレポートを履歴のレポートと同等に）。
 *
 * 品目を1行ずつ追う前に「この棚卸が信用できるか」を判断するための面。
 * 合計金額だけを大きく出すと、単価未設定で一部しか計上されていない数字を
 * 正しい在庫金額だと誤読させるため、金額に入っていない件数を必ず並べて出す。
 *
 * @prop report services/sessionReport.buildSessionReport の戻り値
 */
import LineIcon from './LineIcon.vue'
import { computed, reactive } from 'vue'

// foldLists: 品目の一覧（金額の動き・数量の比較）を開閉式にし、閉じた状態で出す（閲覧用・User 2026-10-01）
const props = defineProps({
  report:    { type: Object,  required: true },
  foldLists: { type: Boolean, default: false },
  // 帳簿（前の棚卸＋入庫−出庫）との差。services/stockGap の戻り値。渡されなければ出さない（PROD-001）
  gap:       { type: Object,  default: null },
})
const fmtGap = (n: number) => `${n > 0 ? '+' : '−'}${Math.abs(n)}`
const openLists = reactive<Record<string, boolean>>({})
const isOpen = (key: string) => !props.foldLists || !!openLists[key]
function toggleList(key: string) { if (props.foldLists) openLists[key] = !openLists[key] }

// 前回と数量で比べた3つの一覧。該当の無いものは出さない
const qtyGroups = computed(() => {
  const q = props.report.prev?.qty
  if (!q) return []
  return [
    { key: 'zero',   title: '前回は入力、今回0の品目',       cls: 'diff-down', data: q.zeroNow },
    { key: 'much',   title: '前回より多すぎる品目（2倍以上）', cls: 'diff-up',   data: q.tooMuch },
    { key: 'little', title: '前回より少なすぎる品目（半分以下）', cls: 'diff-down', data: q.tooLittle },
  ].filter(g => g.data.count > 0)
})

function fmtDuration(ms: number | null | undefined) {
  if (!ms || ms < 0) return '—'
  const min = Math.round(ms / 60_000)
  if (min < 60) return `${min}分`
  return `${Math.floor(min / 60)}時間${String(min % 60).padStart(2, '0')}分`
}

function fmtSignedYen(n: number | null | undefined) {
  if (n == null) return '—'
  return (n > 0 ? '+' : '') + fmtYen(n)
}

function fmtSignedPct(n: number | null | undefined) {
  if (n == null) return ''
  return `${n > 0 ? '+' : ''}${n}%`
}

function diffClass(n: number | null | undefined) {
  if (n == null || n === 0) return ''
  return n > 0 ? 'diff-up' : 'diff-down'
}

function fmtYen(n: number) {
  return '¥' + Math.round(n).toLocaleString('ja-JP')
}
</script>

<template>
  <div class="rp">

    <!-- 在庫金額。信用できる数字かどうかを、金額のすぐ隣で分かるようにする -->
    <div class="rp-card rp-value">
      <div class="rp-value-label">在庫金額</div>
      <div class="rp-value-num">{{ report.value.total != null ? fmtYen(report.value.total) : '—' }}</div>
      <div v-if="report.value.partial" class="rp-warn">
        <LineIcon name="alert" /> {{ report.value.unpricedCount }}品目は単価が未設定のため、この金額に含まれていません
      </div>
      <div v-else-if="report.value.total == null" class="rp-warn">
        単価が設定されていないため、金額を算出できません
      </div>
    </div>

    <!-- 概要 -->
    <div class="rp-card">
      <div class="rp-grid">
        <div class="rp-cell">
          <div class="rp-cell-num">{{ report.items.filled }}<span class="rp-cell-of">/{{ report.items.total }}</span></div>
          <div class="rp-cell-label">入力済み品目</div>
        </div>
        <div class="rp-cell" :class="{ 'rp-attn': report.items.missing > 0 }">
          <div class="rp-cell-num">{{ report.items.missing }}</div>
          <div class="rp-cell-label">未入力</div>
        </div>
        <div class="rp-cell" :class="{ 'rp-attn': report.items.flagged > 0 }">
          <div class="rp-cell-num">{{ report.items.flagged }}</div>
          <div class="rp-cell-label">要再確認</div>
        </div>
        <div class="rp-cell">
          <div class="rp-cell-num rp-cell-sm">{{ fmtDuration(report.durationMs) }}</div>
          <div class="rp-cell-label">所要時間</div>
        </div>
      </div>
    </div>

    <!-- 前回比 -->
    <div v-if="report.prev" class="rp-card">
      <div class="rp-card-title">前回（{{ report.prev.date }}）との比較</div>
      <div class="rp-diff-row">
        <span :class="['rp-diff-num', diffClass(report.prev.valueDiff)]">{{ fmtSignedYen(report.prev.valueDiff) }}</span>
        <span v-if="report.prev.valuePct != null" :class="['rp-diff-pct', diffClass(report.prev.valueDiff)]">
          {{ fmtSignedPct(report.prev.valuePct) }}
        </span>
      </div>
      <div class="rp-sub">
        前回 {{ report.prev.totalValue != null ? fmtYen(report.prev.totalValue) : '—' }}
        ／ 品目 {{ report.prev.addedItems }}件増・{{ report.prev.removedItems }}件減
      </div>

      <div v-if="report.prev.movers.length" class="rp-movers">
        <component :is="foldLists ? 'button' : 'div'" :type="foldLists ? 'button' : undefined"
          :class="['rp-movers-title', { 'rp-fold': foldLists }]" :aria-expanded="foldLists ? String(isOpen('movers')) : undefined"
          @click="toggleList('movers')">
          金額の動きが大きい品目（{{ report.prev.movers.length }}件）<span v-if="foldLists" class="rp-fold-arrow"><LineIcon :name="isOpen('movers') ? 'up' : 'down'" /></span>
        </component>
        <template v-if="isOpen('movers')">
          <div v-for="m in report.prev.movers" :key="m.item" class="rp-mover">
            <span class="rp-mover-name">{{ m.item }}</span>
            <span :class="['rp-mover-diff', diffClass(m.diff)]">{{ fmtSignedYen(m.diff) }}</span>
          </div>
          <div v-if="report.prev.moversTruncated" class="rp-sub">
            ほか{{ report.prev.moversTruncated }}品目
          </div>
        </template>
      </div>

      <!-- 数量で比べた一覧（単価が無くても出る）-->
      <div v-for="g in qtyGroups" :key="g.key" :class="['rp-qty', g.key]">
        <component :is="foldLists ? 'button' : 'div'" :type="foldLists ? 'button' : undefined"
          :class="['rp-movers-title', { 'rp-fold': foldLists }]" :aria-expanded="foldLists ? String(isOpen(g.key)) : undefined"
          @click="toggleList(g.key)">
          {{ g.title }}（{{ g.data.count }}件）<span v-if="foldLists" class="rp-fold-arrow"><LineIcon :name="isOpen(g.key) ? 'up' : 'down'" /></span>
        </component>
        <!-- 全件をこの枠の中で送って見る（以前は10件まで＋「ほかN品目」で残りが見られなかった） -->
        <div v-if="isOpen(g.key)" class="rp-qty-list">
          <div v-for="r in (g.data.all ?? g.data.list)" :key="r.item" class="rp-mover">
            <span class="rp-mover-name">{{ r.item }}</span>
            <span :class="['rp-mover-diff', g.cls]">
              {{ r.prev }} → {{ r.curr }}{{ r.unit }}<template v-if="r.ratio != null"> ×{{ r.ratio }}</template>
            </span>
          </div>
        </div>
      </div>
    </div>
    <div v-else class="rp-card rp-empty">前回の棚卸が無いため、比較はありません</div>

    <!-- 記録との差（数えた数 − 前の棚卸＋入庫−出庫）。マイナスは使った分・ロス（User 2026-11-25・PROD-001） -->
    <div v-if="gap && gap.compared" class="rp-card rp-gap">
      <component :is="foldLists ? 'button' : 'div'" :type="foldLists ? 'button' : undefined"
        :class="['rp-card-title', { 'rp-fold': foldLists }]" :aria-expanded="foldLists ? String(isOpen('gap')) : undefined"
        @click="toggleList('gap')">
        記録との差 {{ gap.diffCount }}品目<small> / {{ gap.compared }}品目</small><span v-if="foldLists" class="rp-fold-arrow"><LineIcon :name="isOpen('gap') ? 'up' : 'down'" /></span>
      </component>
      <div class="rp-sub">記録＝前の棚卸＋入庫−出庫。マイナスは使った分・ロスです</div>
      <div v-if="isOpen('gap') && gap.list.length" class="rp-qty-list">
        <div v-for="r in gap.list" :key="r.item" class="rp-mover">
          <span class="rp-mover-name">{{ r.item }}</span>
          <span :class="['rp-mover-diff', r.gap < 0 ? 'diff-down' : 'diff-up']">記録 {{ r.book }} → {{ r.counted }}{{ r.unit }}（{{ fmtGap(r.gap) }}）</span>
        </div>
      </div>
      <div v-else-if="!gap.list.length" class="rp-sub">すべて記録どおりです</div>
    </div>

    <!-- 担当者 -->
    <div v-if="report.people.count" class="rp-card">
      <div class="rp-card-title">担当者（{{ report.people.count }}名）</div>
      <div v-if="report.people.sharedItems" class="rp-sub">
        {{ report.people.sharedItems }}品目を複数人が入力しています
      </div>
      <div v-if="report.people.approximate" class="rp-warn">
        操作の記録が残っていないため、件数は品目単位の概算です
      </div>
      <div v-for="p in report.people.list" :key="p.name" class="rp-person">
        <span class="rp-person-name">{{ p.name }}</span>
        <span class="rp-person-meta">
          {{ p.count }}操作 / {{ p.itemCount }}品目<template v-if="p.sharedCount">（重複{{ p.sharedCount }}）</template>
        </span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rp { display: flex; flex-direction: column; gap: 10px; }
.rp-card {
  padding: 12px 14px; border: 1px solid var(--border, #e3e3e3);
  border-radius: 10px; background: var(--surface, #fff);
}
.rp-card-title { font-size: 13px; font-weight: 700; margin-bottom: 6px; }
.rp-card-title small { font-weight: 600; opacity: .7; }
.rp-sub  { font-size: 12px; opacity: .75; margin-top: 4px; }
.rp-warn { font-size: 12px; margin-top: 6px; color: var(--danger, #c0392b); font-weight: 600; line-height: 1.5; }
.rp-empty { font-size: 13px; opacity: .7; text-align: center; }

.rp-value-label { font-size: 12px; opacity: .75; }
.rp-value-num   { font-size: 28px; font-weight: 700; letter-spacing: -.02em; }

.rp-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.rp-cell { text-align: center; }
.rp-cell-num   { font-size: 20px; font-weight: 700; }
.rp-cell-sm    { font-size: 15px; }
.rp-cell-of    { font-size: 12px; font-weight: 400; opacity: .6; }
.rp-cell-label { font-size: 11px; opacity: .7; margin-top: 2px; }
.rp-attn .rp-cell-num { color: var(--danger, #c0392b); }

.rp-diff-row { display: flex; align-items: baseline; gap: 8px; }
.rp-diff-num { font-size: 22px; font-weight: 700; }
.rp-diff-pct { font-size: 14px; font-weight: 600; }
.diff-up   { color: var(--danger, #c0392b); }
.diff-down { color: var(--accent, #2d7d46); }

.rp-movers { margin-top: 10px; }
.rp-qty { margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(148,163,184,.25); }
/* 件数が多いときは枠の中だけを縦に送る（見出しは残したまま全件を見られる） */
.rp-fold {
  display: flex; align-items: center; width: 100%; border: none; background: none; padding: 4px 0;
  text-align: left; font-family: inherit; cursor: pointer; color: inherit;
}
.rp-fold-arrow { margin-left: auto; font-size: 11px; opacity: .7; }
.rp-qty-list { max-height: 260px; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
.rp-movers-title { font-size: 12px; font-weight: 600; opacity: .8; margin-bottom: 4px; }
.rp-mover {
  display: flex; justify-content: space-between; gap: 10px;
  padding: 5px 0; font-size: 13px; border-top: 1px solid var(--border, #eee);
}
.rp-mover-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rp-mover-diff { flex: none; font-weight: 600; }

.rp-person {
  display: flex; justify-content: space-between; gap: 10px;
  padding: 6px 0; font-size: 13px; border-top: 1px solid var(--border, #eee);
}
.rp-person-meta { flex: none; font-size: 12px; opacity: .75; }

</style>
