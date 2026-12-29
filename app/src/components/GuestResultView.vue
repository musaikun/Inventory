<script setup lang="ts">
import LineIcon from './LineIcon.vue'
import { ref, reactive, computed, watch } from 'vue'
import InventoryTable from './InventoryTable.vue'
import { useHorizontalSwipe } from '../composables/useSwipe.js'
import { snapshotViewConfig, snapshotInventory, snapshotFlags, snapshotFilledCount, snapshotAuditLog, fmtSnapshotDate } from '../services/snapshotView'
import { buildSessionReport, findPrevSnapshot } from '../services/sessionReport.js'
import SessionReportPanel from './SessionReportPanel.vue'
import ItemSearchBar from './ItemSearchBar.vue'
import SnapshotAuditLog from './SnapshotAuditLog.vue'

const props = defineProps({
  result:       { type: [Object, null], default: null },   // null = エラー（期間切れ・未完了・未発見）
  errorMessage: { type: String, default: '' },
})
const emit = defineEmits(['home'])

const activeTab = ref('items')

// 閲覧用の品目検索。**絞り込むだけ**（ゲストは記録を変えられないので追加導線は無い）。
const itemSearch = ref('')

const snapItems = computed(() => props.result?.items ?? [])

// InventoryTable 用に変換（金額は持たない＝prices 空 → 金額列は出ない）
const snapInventory = computed(() => snapshotInventory(snapItems.value))

// 金額は持たない（prices 空 → 金額列は出ない）。並び・振り分けはホームと同じ（services/snapshotView.ts）
// 並びは「店舗のいまのホームの並び」（サーバーが homeLayout で渡す）を最優先。無ければ完了時に残した並び
const snapConfig = computed(() => {
  const r = props.result ?? {}
  const h = r.homeLayout
  return snapshotViewConfig(h ? {
    ...r,
    categoryOrder: h.categoryOrder?.length ? h.categoryOrder : r.categoryOrder,
    axisGroupsA:   h.axisGroupsA?.length ? h.axisGroupsA : r.axisGroupsA,
    axisGroupsB:   h.axisGroupsB?.length ? h.axisGroupsB : r.axisGroupsB,
  } : r)
})

// レポート。履歴から開く詳細画面のレポートと同じもの（User指示 2026-09-30）。
// 前回は、サーバーが返す候補（この棚卸より前の記録）から履歴と同じ決め方で選ぶ。
// 前回と比べて数量が大きく動いた品目（多い＝2倍以上 / 少ない＝半分以下か0）。閲覧した人に、
// まずレポートを見てもらうための目立つ知らせにする（User 2026-10-01）
const qtyAlert = computed(() => {
  const q = report.value.prev?.qty
  if (!q) return null
  const more = q.tooMuch.count
  const fewer = q.tooLittle.count + q.zeroNow.count
  return more + fewer > 0 ? { more, fewer } : null
})
const report = computed(() => buildSessionReport(
  props.result ?? {},
  findPrevSnapshot(props.result ?? {}, props.result?.prevCandidates ?? []),
))

const snapFlags = computed(() => snapshotFlags(snapItems.value))

const filledCount = computed(() => snapshotFilledCount(snapItems.value))
const totalCount  = computed(() => snapItems.value.length)

const participants = computed(() => props.result?.participants ?? [])
const hasParticipants = computed(() => participants.value.length > 0)
// 参加者ごとの開閉。**既定は閉じた状態**（まず「誰が何品目」を並べ、開いた人の品目だけを読む）。
// 以前は全員ぶんを開いたまま並べ、枠が縦に縮められて品目が途中で切れ、送って見られなかった（User報告 2026-09-30）。
const openParticipants = reactive<Record<string, boolean>>({})
const isParticipantOpen = (name: string) => !!openParticipants[name]
function toggleParticipant(name: string) {
  if (openParticipants[name]) delete openParticipants[name]
  else openParticipants[name] = true
}

const sortedLog = computed(() => snapshotAuditLog(props.result))
const hasAuditLog = computed(() => sortedLog.value.length > 0)

// 左右スワイプでタブを移る（User指示 2026-09-30）。中身の無いタブ（押せないタブ）は飛ばす。
const tabs = computed(() => [
  'report', 'items',
  ...(hasParticipants.value ? ['participants'] : []),
  ...(hasAuditLog.value ? ['history'] : []),
])
const slideDir = ref('')   // 'l' = 右のタブへ ／ 'r' = 左のタブへ（移った面の入り方）
function goTab(step: number) {
  const list = tabs.value
  const next = list[list.indexOf(activeTab.value) + step]
  if (!next) return
  slideDir.value = step > 0 ? 'l' : 'r'
  _swiping = true
  activeTab.value = next
}
// 移った面にだけ付ける（v-show で出た瞬間にアニメーションが走る）
const slideClass = (name: string) => (activeTab.value === name && slideDir.value ? `slide-${slideDir.value}` : '')
// タブを押して移ったときは滑らせない
let _swiping = false
watch(activeTab, () => { if (!_swiping) slideDir.value = ''; _swiping = false })
const swipe = useHorizontalSwipe({ onLeft: () => goTab(1), onRight: () => goTab(-1) })

const fmtDate = fmtSnapshotDate
</script>

<template>
  <div class="guest-page">

    <!-- ── エラー（期間切れ・未完了・未発見）── -->
    <div v-if="!result" class="guest-empty">
      <div class="guest-empty-icon"><LineIcon name="lock" tone /></div>
      <div class="guest-empty-title">閲覧できません</div>
      <div class="guest-empty-msg">{{ errorMessage || 'この棚卸の閲覧期間が終了したか、まだ完了していません。' }}</div>
      <button class="guest-home-btn" @click="emit('home')">ホームへ</button>
    </div>

    <!-- ── 結果（読み取り専用・金額なし）── -->
    <template v-else>
      <div class="guest-header">
        <div class="header-center">
          <div class="header-date">{{ fmtDate(result.date) }}</div>
          <div class="header-meta">
            {{ filledCount }}/{{ totalCount }}品目入力済み
            <span class="guest-badge"><LineIcon name="eye" /> 閲覧専用</span>
          </div>
        </div>
        <button class="btn-home" @click="emit('home')">ホーム</button>
      </div>

      <button v-if="qtyAlert && activeTab !== 'report'" type="button" class="qty-alert" role="alert" @click="activeTab = 'report'">
        <span class="qa-ico"><LineIcon name="alert" /></span>
        <span class="qa-body">
          <b>前回より多い品目 {{ qtyAlert.more }}件・少ない品目 {{ qtyAlert.fewer }}件があります</b>
          <small>レポートから確認してください</small>
        </span>
        <span class="qa-go">レポート <LineIcon name="right" /></span>
      </button>

      <div class="tab-bar">
        <button :class="['tab-btn', { active: activeTab === 'report' }]" @click="activeTab = 'report'">レポート</button>
        <button :class="['tab-btn', { active: activeTab === 'items' }]" @click="activeTab = 'items'">品目一覧</button>
        <button
          :class="['tab-btn', { active: activeTab === 'participants' }]"
          :disabled="!hasParticipants"
          @click="activeTab = 'participants'"
        >参加者別{{ hasParticipants ? ` (${participants.length})` : '' }}</button>
        <button
          :class="['tab-btn', { active: activeTab === 'history' }]"
          :disabled="!hasAuditLog"
          @click="activeTab = 'history'"
        >変更履歴{{ hasAuditLog ? ` (${sortedLog.length})` : '' }}</button>
      </div>

      <!-- 品目の検索（品目一覧タブのみ）。スクロールする面の外に置く -->
      <ItemSearchBar v-if="activeTab === 'items'" v-model="itemSearch" />

      <div
        class="guest-body"
        @touchstart.passive="swipe.onTouchStart"
        @touchmove.passive="swipe.onTouchMove"
        @touchend.passive="swipe.onTouchEnd"
        @touchcancel.passive="swipe.onTouchCancel"
      >
        <!-- レポート（履歴のレポートと同じ）-->
        <div v-show="activeTab === 'report'" :class="['panel panel-scroll', slideClass('report')]">
          <SessionReportPanel :report="report" fold-lists />
        </div>

        <!-- 品目一覧 -->
        <div v-show="activeTab === 'items'" :class="['panel panel-items', slideClass('items')]">
          <InventoryTable
            :inventory="snapInventory"
            :filled-count="filledCount"
            :read-only="true"
            :recount-flags="snapFlags"
            category-scope="all"
            :config-source="snapConfig"
            :search-term="itemSearch"
          />
        </div>

        <!-- 参加者別 -->
        <div v-show="activeTab === 'participants'" :class="['panel panel-scroll', slideClass('participants')]">
          <div v-if="!hasParticipants" class="empty-msg">参加者情報がありません</div>
          <div v-for="p in participants" :key="p.name" class="participant-section">
            <button
              class="participant-header"
              type="button"
              :aria-expanded="isParticipantOpen(p.name) ? 'true' : 'false'"
              @click="toggleParticipant(p.name)"
            >
              <span class="participant-arrow"><LineIcon :name="isParticipantOpen(p.name) ? 'down' : 'right'" /></span>
              <span class="participant-name">{{ p.name }}</span>
              <span class="pmeta-chip">{{ p.items.length }}品目</span>
            </button>
            <div v-if="isParticipantOpen(p.name)" class="participant-items">
              <div v-for="it in p.items" :key="it.item" class="pi-row">
                <span class="pi-name">{{ it.item }}</span>
                <span class="pi-qty">{{ it.qty }}{{ it.unit }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- 変更履歴 -->
        <div v-show="activeTab === 'history'" :class="['panel panel-scroll', slideClass('history')]">
          <SnapshotAuditLog :entries="sortedLog" />
        </div>
      </div>
    </template>

  </div>
</template>

<style scoped>
.guest-page {
  height: var(--app-h, 100dvh);
  background: var(--bg-secondary, #f6fafb);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* ── エラー ── */
.guest-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 32px;
  text-align: center;
}
.guest-empty-icon { font-size: 44px; }
.guest-empty-title { font-size: 18px; font-weight: 700; color: var(--text-primary, #12303a); }
.guest-empty-msg { font-size: 14px; color: var(--text-muted, #4c6a72); max-width: 320px; line-height: 1.6; }
.guest-home-btn {
  margin-top: 8px;
  padding: 10px 24px;
  background: var(--accent);
  color: var(--on-accent);
  border: none;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}

/* ── ヘッダー ── */
.guest-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px 12px;
  background: white;
  border-bottom: 1px solid #d6e6ea;
  flex-shrink: 0;
}
.header-center { flex: 1; text-align: center; min-width: 0; }
.header-date {
  font-size: 14px;
  font-weight: 700;
  color: var(--text-primary, #12303a);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.header-meta {
  font-size: 11px;
  color: var(--text-muted, #4c6a72);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex-wrap: wrap;
}
.guest-badge {
  font-size: 11px;
  font-weight: 700;
  color: #3d3e3d;
  background: #e0f2fe;
  border: 1px solid #e5e6e5;
  padding: 1px 8px;
  border-radius: 20px;
}
.btn-home {
  background: none;
  border: none;
  font-size: 14px;
  color: var(--primary, var(--primary-bright));
  font-weight: 600;
  cursor: pointer;
  padding: 4px 8px;
  flex-shrink: 0;
  -webkit-tap-highlight-color: transparent;
}
.btn-home:active { opacity: 0.5; }

/* ── タブバー ── */
.tab-bar {
  display: flex;
  background: white;
  border-bottom: 1.5px solid #d6e6ea;
  padding: 0 8px;
  flex-shrink: 0;
}
.tab-btn {
  flex: 1;
  padding: 10px 4px;
  background: none;
  border: none;
  border-bottom: 2.5px solid transparent;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-muted, #4c6a72);
  cursor: pointer;
  transition: color 0.2s, border-color 0.2s;
  -webkit-tap-highlight-color: transparent;
  white-space: nowrap;
}
.tab-btn.active {
  color: var(--primary, var(--primary-bright));
  border-bottom-color: var(--primary, var(--primary-bright));
}
.tab-btn:disabled { opacity: 0.35; cursor: not-allowed; }

/* ── 前回との差の知らせ ── */
.qty-alert {
  display: flex; align-items: center; gap: 10px; width: calc(100% - 24px); margin: 8px 12px 0;
  padding: 10px 12px; border-radius: 12px; border: 2px solid #f59e0b; background: #fffbeb;
  color: #92400e; text-align: left; font-family: inherit; cursor: pointer;
  animation: qa-pulse 1.6s ease-in-out 2;
}
.qa-ico { font-size: 22px; flex-shrink: 0; }
.qa-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.qa-body b { font-size: 14px; line-height: 1.4; }
.qa-body small { font-size: 12px; font-weight: 700; color: #b45309; }
.qa-go { flex-shrink: 0; font-size: 12.5px; font-weight: 800; color: #b45309; }
@keyframes qa-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0); } 50% { box-shadow: 0 0 0 6px rgba(245, 158, 11, .25); } }

/* ── 本文 ── */
.guest-body { flex: 1; overflow: hidden; min-height: 0; position: relative; touch-action: pan-y; }
/* スワイプで移ったタブの入り方（移った向きから少し滑り込む） */
.panel.slide-l { animation: guest-slide-l 0.22s ease-out; }
.panel.slide-r { animation: guest-slide-r 0.22s ease-out; }
@keyframes guest-slide-l { from { transform: translateX(24px); opacity: 0.4; } to { transform: none; opacity: 1; } }
@keyframes guest-slide-r { from { transform: translateX(-24px); opacity: 0.4; } to { transform: none; opacity: 1; } }
.panel { height: 100%; box-sizing: border-box; padding: 12px 0 24px; overflow: hidden; }
/* 品目一覧タブも縦スクロールできるようにする（最後の品目まで見える） */
.panel-items {
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}
.panel-scroll {
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  padding: 12px 12px 24px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* ── 参加者別 ── */
.participant-section {
  background: white;
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 1px 4px rgba(0,0,0,0.06);
  /* 親は縦フレックス。縮められると overflow:hidden で品目が途中で切れる */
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
  text-align: left;
  font: inherit;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.participant-arrow { font-size: 10px; width: 12px; flex-shrink: 0; color: var(--text-muted, #587076); }

.participant-name { font-size: 14px; font-weight: 700; color: var(--text-primary, #12303a); flex: 1; }
.pmeta-chip {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted, #4c6a72);
  background: #d6e6ea;
  padding: 2px 8px;
  border-radius: 10px;
}
.participant-items {
  padding: 4px 0;
  /* 見出しを残したまま、開いた人の品目だけをこの中で送る */
  max-height: 55dvh;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}
.pi-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  font-size: 13px;
  border-bottom: 1px solid #edf5f7;
}
.pi-row:last-child { border-bottom: none; }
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
.pi-qty { font-size: 13px; font-weight: 700; color: var(--primary, var(--primary-bright)); white-space: nowrap; flex-shrink: 0; }

.empty-msg { text-align: center; color: var(--text-muted, #4c6a72); font-size: 13px; padding: 32px 16px; }
</style>
