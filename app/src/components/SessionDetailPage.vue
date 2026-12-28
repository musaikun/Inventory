<script setup lang="ts">
import LineIcon from './LineIcon.vue'
import { ref, computed } from 'vue'
import { useHistory } from '../composables/useHistory.js'
import { useMovements } from '../composables/useMovements.js'
import { stockGap } from '../services/stockGap.js'
import { useDetailTabs } from '../composables/useDetailTabs'
import { useCorrectionWindow } from '../composables/useCorrectionWindow'
import InventoryTable from './InventoryTable.vue'
import { participantStats as buildParticipantStats, sharedItemCounts } from '../services/participantStats.js'
import ItemHistoryModal from './ItemHistoryModal.vue'
import { buildResultUrl } from '../services/resultShare.js'
import { SNAPSHOT_SOURCE_LINES } from '../services/snapshotFromLines.js'
import { buildSessionReport, findPrevSnapshot } from '../services/sessionReport.js'
import { snapshotViewConfig, categoryOrderOf, snapshotInventory, snapshotFlags, snapshotFilledCount, snapshotAuditLog, fmtSnapshotDate } from '../services/snapshotView'
import ItemSearchBar from './ItemSearchBar.vue'
import SnapshotAuditLog from './SnapshotAuditLog.vue'
import SessionReportPanel from './SessionReportPanel.vue'
import ResultSharePanel from './ResultSharePanel.vue'
import ParticipantList from './ParticipantList.vue'
import { useConfig } from '../composables/useConfig.js'

const props = withDefaults(defineProps<{
  /** 完了した棚卸の記録（端末の記録・サーバーの明細から復元したもの） */
  snapshot: Record<string, unknown>
  isHost?: boolean
  // 共有リンクの組み立てに要る。未ログイン・未設定なら空で、共有UI自体を出さない。
  shopCode?: string
  // ルームの開始・終了時刻（D1 の sessions 行）。所要時間はこの差で出す。
  // スナップショットは savedAt（端末が保存した時刻）しか持たないため、外から渡す。
  startedAt?: string
  endedAt?: string
  // 続きから再開できる人か（オーナー・管理者・棚卸を完了できる人。最後はサーバーが決める・User決定 2026-11-30）
  canReopen?: boolean
}>(), { isHost: true, shopCode: '', startedAt: '', endedAt: '', canReopen: false })
// 修正は「続きから再開」にまとめた（ひとりで直す訂正の画面はやめた・User決定 2026-11-30）
const emit = defineEmits(['back', 'reopen'])

const { exportSnapshotCSV, getSnapshots } = useHistory()


// 閲覧用の品目検索。**絞り込むだけ**で、無い品目を足す導線は持たない
// （入力画面の検索は「無ければ追加」へ繋がるが、完了済みの記録に足す意味は無い）。
// 絞り込み自体は InventoryTable の searchTerm がやる（仕入れ画面と同じ経路）。
const itemSearch = ref('')

// ── スナップショット → InventoryTable 用データへ変換 ───────────────────────────
const snapItems = computed<unknown[]>(() => (Array.isArray(props.snapshot.items) ? props.snapshot.items : []))
// 見出しに出す値（記録の形は確かめないので、使う型のときだけ出す）
const snapDate       = computed(() => (typeof props.snapshot.date === 'string' ? props.snapshot.date : ''))
const snapTotalValue = computed(() => (typeof props.snapshot.totalValue === 'number' ? props.snapshot.totalValue : null))
const snapSessionId  = computed(() => (typeof props.snapshot.sessionId === 'string' ? props.snapshot.sessionId : ''))

const snapInventory = computed(() => snapshotInventory(snapItems.value))

// 並び・振り分けはホームに揃える（ホストはこの店舗の設定を正とする）。services/snapshotView.ts
const { config: liveConfig } = useConfig()
const snapConfig = computed(() => snapshotViewConfig(props.snapshot, { live: props.isHost ? liveConfig : null, withPrices: true }))

const snapFlags = computed(() => snapshotFlags(snapItems.value))

// ── ヘッダー集計 ──────────────────────────────────────────────────────────────
const filledCount = computed(() => snapshotFilledCount(snapItems.value))
const totalCount  = computed(() => snapItems.value.length)

// ── 変更履歴 ──────────────────────────────────────────────────────────────────
const sortedLog = computed(() => snapshotAuditLog(props.snapshot))
const hasAuditLog    = computed(() => sortedLog.value.length > 0)
const hasParticipants = computed(() => participantStats.value.length > 0)

// 過去の棚卸を取り込んだ日。日付（実施日）とは別に、いつ入れた記録かを小さく添える
const importedAtLabel = computed(() => {
  const s = props.snapshot
  if (!(s?.source === 'import' || s?.importBatchId) || !s.savedAt) return ''
  if (typeof s.savedAt !== 'string' && typeof s.savedAt !== 'number') return ''
  const d = new Date(s.savedAt)
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
})

// ── 続きから再開できる期間（3日間 または 次のセッション完了まで）→ useCorrectionWindow
const { isLocked, correctionDaysRemaining } = useCorrectionWindow(() => props.snapshot, getSnapshots)

// ── 結果の共有（完了済みのみ・ホストのみ）─────────────────────────────────────
// CSVではなく**アプリの画面のまま**見せるためのリンク。渡した相手には金額が出ない
// （Worker の _sanitizeForGuest が単価・小計・在庫金額を落とす）→ services/resultShare.js
const showShare  = ref(false)

const shareUrl      = computed(() => buildResultUrl(props.shopCode, snapSessionId.value))
// **この端末に記録が無く、サーバーの明細から復元して表示している詳細**（DATA-002 / R-001）。
// 共有リンクが読むのは `store_history` のスナップショットで、そこに無いからこの復元経路に
// 来ている。リンクを作っても相手には「この棚卸は閲覧できません」しか出ないので、
// 共有の入口自体を出さない。壊れたリンクを渡してしまうより、渡せないほうがいい。
const restoredFromLines = computed(() => props.snapshot?.source === SNAPSHOT_SOURCE_LINES)
const canShare = computed(() => !!shareUrl.value && !restoredFromLines.value)

// ── タブ（品目一覧・参加者別・変更履歴の3枚を払って移る。レポートは別）→ useDetailTabs
const { activeTab, swipe, reportSwipe, trackStyle } = useDetailTabs({
  hasParticipants: () => hasParticipants.value,
  hasAuditLog:     () => hasAuditLog.value,
  isHost:          () => props.isHost,
})

// ── 参加者別 ──────────────────────────────────────────────────────────────────
// 集計は services/participantStats に置く（数え方の定義が要るため）。
// 件数は**操作単位（重複あり）**。同じ品目を別の担当者が直したら、それぞれ1件と数える。
const participantStats = computed(() => buildParticipantStats(props.snapshot))

// 品目ごとの変更履歴。タイムスタンプのベタ書き（変更履歴タブ）では
// 「この品目に何が起きたか」を追えないので、品目から引ける導線を用意する。
const historyItem = ref<string | null>(null)
function openItemHistory(item: string) { historyItem.value = item }

// 複数人が変更した品目。一覧で色を変えて、重複変更があったことを分かるようにする。
const sharedItems = computed(() => {
  const out: Record<string, true> = {}
  for (const [item, n] of Object.entries(sharedItemCounts(props.snapshot))) if (n > 1) out[item] = true
  return Object.keys(out).length ? out : null
})

// ── フォーマット ──────────────────────────────────────────────────────────────
const fmtDate = fmtSnapshotDate

function fmtYen(n: number) {
  return '¥' + Math.round(n).toLocaleString('ja-JP')
}


// ── 完了後レポート（ホストのみ・金額を含む）───────────────────────────────────
// 品目を1行ずつ追う前に「この棚卸が信用できるか」を判断するための面。
// 合計金額だけを大きく出すと、単価未設定で一部しか計上されていない数字を
// 正しい在庫金額だと誤読させるため、金額に入っていない件数を必ず並べて出す。

// セッション行の開始・終了時刻をスナップショットへ重ねてから集計する。
// props.snapshot 自体は書き換えない（端末の記録の正本なので、表示のために触らない）。
const reportInput = computed(() => ({
  ...props.snapshot,
  startedAt: props.startedAt || props.snapshot?.startedAt || null,
  endedAt:   props.endedAt   || props.snapshot?.endedAt   || null,
}))

const report = computed(() =>
  buildSessionReport(reportInput.value, findPrevSnapshot(props.snapshot, getSnapshots()))
)
// 帳簿（前の棚卸＋入庫−出庫）との差（PROD-001）
const { getMovements } = useMovements()
const gap = computed(() => stockGap(props.snapshot, getSnapshots(), getMovements()))
function onDownload() {
  const csv  = exportSnapshotCSV(props.snapshot, { categoryOrder: categoryOrderOf(liveConfig) })
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href = url
  a.download = `棚卸_${props.snapshot.date}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
</script>

<template>
  <div class="detail-page">

    <!-- ヘッダー -->
    <div class="detail-header">
      <button class="btn-back" @click="emit('back')"><LineIcon name="left" /> 戻る</button>
      <div class="header-center">
        <div class="header-date">{{ fmtDate(snapDate) }}</div>
        <div v-if="importedAtLabel" class="header-imported">{{ importedAtLabel }} に取込</div>
        <div class="header-meta">
          {{ filledCount }}/{{ totalCount }}品目入力済み
          <span v-if="snapTotalValue != null" class="header-total">{{ fmtYen(snapTotalValue) }}</span>
        </div>
      </div>
      <div class="header-right">
        <button v-if="!isLocked && canReopen" type="button" class="correction-badge" @click="emit('reopen')">
          <LineIcon name="pencil" /> 続きから再開<small>{{ correctionDaysRemaining > 0 ? `あと${correctionDaysRemaining}日` : '今日まで' }}</small>
        </button>
        <span v-else class="lock-badge"><LineIcon name="lock" /> 確定</span>
        <button v-if="isHost && canShare" class="btn-icon" title="結果を共有" @click="showShare = !showShare"><LineIcon name="upload" /></button>
        <button v-if="isHost" class="btn-icon" title="CSVダウンロード" @click="onDownload"><LineIcon name="save" /></button>
      </div>
    </div>

    <!-- 結果の共有（アプリの見た目のまま渡す。CSVの代わり）。開く導線と同じくホスト限定 -->
    <ResultSharePanel v-if="isHost && showShare && canShare" :snapshot="snapshot" :url="shareUrl" />

    <!-- タブバー -->
    <div class="tab-bar">
      <button
        v-if="isHost"
        :class="['tab-btn', { active: activeTab === 'report' }]"
        @click="activeTab = 'report'"
      >レポート</button>
      <button :class="['tab-btn', { active: activeTab === 'items' }]" @click="activeTab = 'items'">品目一覧</button>
      <button
        :class="['tab-btn', { active: activeTab === 'participants' }]"
        :disabled="!hasParticipants"
        @click="activeTab = 'participants'"
      >参加者別{{ hasParticipants ? ` (${participantStats.length})` : '' }}</button>
      <button
        :class="['tab-btn', { active: activeTab === 'history' }]"
        :disabled="!hasAuditLog"
        @click="activeTab = 'history'"
      >変更履歴{{ hasAuditLog ? ` (${sortedLog.length})` : '' }}</button>
    </div>

    <!-- 品目の検索（品目一覧タブのみ）。スクロールする面の外に置いて、
         長い一覧をたどっている間も消えないようにする -->
    <ItemSearchBar v-if="activeTab === 'items'" v-model="itemSearch" />

    <!-- 完了後レポート（ホストのみ・金額を含む）
         タブの出し分けと**同じ条件をこの面自身にも持たせる**。金額を出すのはここだけで、
         `activeTab` の値だけを見ていると、まとめ役で開いたあとに isHost が下りたとき
         （ルームへ参加者として繋がる等）に単価・在庫金額の面が残る。 -->
    <div
      v-if="isHost && activeTab === 'report'" class="report-panel"
      @touchstart.passive="reportSwipe.onTouchStart"
      @touchmove.passive="reportSwipe.onTouchMove"
      @touchend.passive="reportSwipe.onTouchEnd"
      @touchcancel.passive="reportSwipe.onTouchCancel"
    >
      <SessionReportPanel :report="report" :gap="gap" />
    </div>

    <!-- スライドパネル（3枚固定） -->
    <div
      v-else
      class="tab-panels-wrapper"
      @touchstart.passive="swipe.onTouchStart"
      @touchmove.passive="swipe.onTouchMove"
      @touchend.passive="swipe.onTouchEnd"
      @touchcancel.passive="swipe.onTouchCancel"
    >
      <div class="tab-panels-track" :style="trackStyle">

        <!-- 品目一覧 -->
        <div class="tab-panel tab-panel-items">
          <InventoryTable
            :inventory="snapInventory"
            :filled-count="filledCount"
            :read-only="true"
            :recount-flags="snapFlags"
            :highlight-items="sharedItems"
            :config-source="snapConfig"
            :search-term="itemSearch"
            @tap="openItemHistory"
          />
        </div>

        <!-- 参加者別 -->
        <div class="tab-panel tab-panel-scroll">
          <ParticipantList :stats="participantStats" @open-item="openItemHistory" />
        </div>

        <!-- 変更履歴 -->
        <div class="tab-panel tab-panel-scroll">
          <SnapshotAuditLog :entries="sortedLog" />
        </div>

      </div>
    </div>


    <ItemHistoryModal
      v-if="historyItem"
      :snapshot="snapshot"
      :item="historyItem"
      @close="historyItem = null"
    />
  </div>
</template>

<style scoped>
.detail-page {
  /* 下部ナビ（全画面共通）の分だけ縮める。ナビが無いところでは 0 */
  height: calc(var(--app-h, 100dvh) - var(--app-footer-h, 0px));
  background: var(--bg-secondary, #f6fafb);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* ── 完了後レポート（中身は SessionReportPanel）── */
.report-panel { padding: 12px; display: flex; flex-direction: column; gap: 10px; overflow-y: auto; }

.detail-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px 12px;
  background: white;
  border-bottom: 1px solid #d6e6ea;
  flex-shrink: 0;
}

.btn-back {
  background: none;
  border: none;
  font-size: 18px;
  color: var(--primary, var(--primary-bright));
  cursor: pointer;
  padding: 4px 8px;
  flex-shrink: 0;
  transition: opacity 0.12s;
  -webkit-tap-highlight-color: transparent;
}
.btn-back:active { opacity: 0.5; }

.header-center {
  flex: 1;
  text-align: center;
  min-width: 0;
}

.header-imported { font-size: 11px; font-weight: 700; color: #4c6a72; }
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

.header-total {
  font-size: 12px;
  font-weight: 700;
  color: var(--primary, var(--primary-bright));
  background: var(--primary-weak);
  padding: 1px 7px;
  border-radius: 5px;
}

.btn-icon {
  background: none;
  border: none;
  font-size: 20px;
  cursor: pointer;
  padding: 4px;
  flex-shrink: 0;
  opacity: 0.7;
  transition: opacity 0.12s, transform 0.12s;
  -webkit-tap-highlight-color: transparent;
}
.btn-icon:active { opacity: 1; transform: scale(0.9); }

.header-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.correction-badge {
  font-size: 11px;
  font-weight: 700;
  color: #d97706;
  background: #fffbeb;
  border: 1px solid #fde68a;
  padding: 3px 9px;
  border-radius: 20px;
  cursor: pointer;
  white-space: nowrap;
  -webkit-tap-highlight-color: transparent;
}
.correction-badge:active { opacity: 0.7; }
button.correction-badge { font: inherit; font-size: 11.5px; font-weight: 800; display: inline-flex; align-items: center; gap: 4px; }
.correction-badge small { font-size: 10px; font-weight: 700; opacity: .8; margin-left: 2px; }

.lock-badge {
  font-size: 11px;
  font-weight: 700;
  color: #4c6a72;
  background: #edf5f7;
  border: 1px solid #d6e6ea;
  padding: 3px 9px;
  border-radius: 20px;
  white-space: nowrap;
}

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
  transition: color 0.2s, border-color 0.2s, transform 0.1s;
  -webkit-tap-highlight-color: transparent;
  white-space: nowrap;
}

.tab-btn.active {
  color: var(--primary, var(--primary-bright));
  border-bottom-color: var(--primary, var(--primary-bright));
}

.tab-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.tab-btn:not(:disabled):active { transform: scale(0.95); }

/* ── スライドパネル（3枚） ── */
.tab-panels-wrapper {
  flex: 1;
  overflow: hidden;
  min-height: 0;
  position: relative;
}

.tab-panels-track {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  width: 300%;
  height: 100%;
  will-change: transform;
}

.tab-panel {
  width: 33.333%;
  height: 100%;
  overflow: hidden;
  padding: 12px 0 24px;
  box-sizing: border-box;
  touch-action: pan-y;
  -webkit-overflow-scrolling: touch;
}

.tab-panel-scroll {
  overflow-y: auto;
  padding: 12px 12px 24px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* 品目一覧タブも縦スクロールできるようにする（メイン画面同様、最後まで見える） */
.tab-panel-items {
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}
</style>
