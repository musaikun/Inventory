<script setup lang="ts">
// 棚卸の画面の注意書き: 同時入力の競合の解決・品目の追加の申請と承認待ち・あとで数える・複数人が入力した品目（App.vue から移した・TS-001 段階A）
import { computed } from 'vue'
import LineIcon from './LineIcon.vue'
import { useSync, pendingItemRequests } from '../composables/useSync.js'
import { useInventory } from '../composables/useInventory.js'
import { conflictQueue, pendingGuestRequest } from '../composables/sessionScreenState.js'
import { isRecord } from '../composables/configShape.js'
import type { ItemAddRequest } from '../composables/sessionScreenContext.js'
import type { ItemAddRequest as ReceivedItemAddRequest } from '../composables/syncHooks.js'

withDefaults(defineProps<{ inputLocked?: boolean }>(), { inputLocked: false })
const approvedAddItem = defineModel<string | null>('approvedAddItem', { default: null })
// 開閉は App が持つ（戻るの層を App の並びで積むため）
const recountOpen = defineModel<boolean>('recountOpen', { default: false })
const conflictOpen = defineModel<boolean>('conflictOpen', { default: false })
const emit = defineEmits<{
  'resolve-conflict': [c: Record<string, unknown>, how: string], approve: [req: ItemAddRequest], reject: [req: ItemAddRequest],
  'approved-qty': [], tap: [item: string], 'toggle-recount': [item: string, on: boolean],
}>()

const { isActive: syncActive, isHost: syncIsHost, auditLog } = useSync()
const { inventory, recountFlags } = useInventory()

const onResolveConflict = (c: Record<string, unknown>, how: string) => emit('resolve-conflict', c, how)
// 申請はルームから届いた値。申請の ID と名前が文字のものだけを承認・拒否へ渡す
function _req(r: ReceivedItemAddRequest): ItemAddRequest | null {
  if (typeof r.requestId !== 'string' || typeof r.name !== 'string') return null
  return { ...r, requestId: r.requestId, name: r.name, unit: typeof r.unit === 'string' ? r.unit : null, code: typeof r.code === 'string' ? r.code : null }
}
const approveItemAdd = (r: ReceivedItemAddRequest) => { const req = _req(r); if (req) emit('approve', req) }
const rejectItemAdd = (r: ReceivedItemAddRequest) => { const req = _req(r); if (req) emit('reject', req) }
const onApprovedAddQty = () => emit('approved-qty')
const onTableTap = (item: string) => emit('tap', item)
const onToggleRecountFlag = (item: string, on: boolean) => emit('toggle-recount', item, on)

// ── 同時入力の競合（ルームから届いた値なので、記録の形のものだけ出す）──
const conflicts = computed(() => conflictQueue.value.filter(isRecord).map(c => {
  const local = isRecord(c.local) ? c.local : {}
  return { raw: c, ingredient: String(c.ingredient), localQty: local.qty, localUnit: local.unit, remoteBy: c.remoteBy, remoteQty: c.remoteQty, remoteUnit: c.remoteUnit,
    sum: Math.round((Number(local.qty) + Number(c.remoteQty)) * 10000) / 10000 }
}))

// ── あとで数える ──
const recountItems = computed(() => Object.keys(recountFlags))

// ── 複数人編集品目（同期中のみ）──
const conflictItems = computed(() => {
  if (!syncActive.value || auditLog.length === 0) return []
  const byIngredient = new Map<unknown, { entries: Record<string, unknown>[], editors: Set<unknown> }>()
  for (const entry of auditLog) {
    // フラグ操作は数量編集ではないため複数人編集判定から除外
    if (entry.action === 'flag_recount' || entry.action === 'unflag_recount') continue
    if (!byIngredient.has(entry.ingredient)) {
      byIngredient.set(entry.ingredient, { entries: [], editors: new Set() })
    }
    const g = byIngredient.get(entry.ingredient)
    if (!g) continue
    g.entries.push(entry)
    if (entry.enteredBy) g.editors.add(entry.enteredBy)
  }
  const result: { ingredient: string, editors: unknown[], recentQty: unknown, recentUnit: unknown }[] = []
  for (const [ingredient, { entries, editors }] of byIngredient) {
    if (editors.size >= 2) {
      result.push({ ingredient: String(ingredient), editors: [...editors], recentQty: entries[entries.length - 1]?.totalQty, recentUnit: entries[entries.length - 1]?.unit })
    }
  }
  return result
})
</script>

<template>
  <!-- 同時入力 競合解決バナー（入力欄直下） -->
  <div v-if="conflictQueue.length > 0" class="conflict-resolve-wrap">
    <div v-for="c in conflicts" :key="c.ingredient" class="conflict-resolve-card">
      <div class="conflict-resolve-title"><LineIcon name="zap" /> 「{{ c.ingredient }}」の同時入力</div>
      <div class="conflict-resolve-vals">
        <span class="crv-mine">あなた: {{ c.localQty }}{{ c.localUnit }}</span>
        <span class="crv-sep">｜</span>
        <span class="crv-theirs">{{ c.remoteBy }}: {{ c.remoteQty }}{{ c.remoteUnit }}</span>
      </div>
      <div class="conflict-resolve-actions">
        <button class="crv-btn crv-sum"    @click="onResolveConflict(c.raw, 'sum')">
          合計 {{ c.sum }}{{ c.localUnit }}
        </button>
        <button class="crv-btn crv-mine"   @click="onResolveConflict(c.raw, 'mine')">
          自分 ({{ c.localQty }}{{ c.localUnit }})
        </button>
        <button class="crv-btn crv-theirs" @click="onResolveConflict(c.raw, 'theirs')">
          相手 ({{ c.remoteQty }}{{ c.remoteUnit }})
        </button>
      </div>
    </div>
  </div>

  <!-- ホスト: ゲストからの品目追加申請 -->
  <div v-if="syncIsHost && pendingItemRequests.length > 0" class="item-req-wrap">
    <div v-for="req in pendingItemRequests" :key="String(req.requestId)" class="item-req-card">
      <div class="item-req-info">
        <span class="item-req-icon"><LineIcon name="clipboard" /></span>
        <span class="item-req-text">
          <strong>{{ req.fromDeviceName }}</strong> が
          「<strong>{{ req.name }}</strong>」の追加を申請
        </span>
      </div>
      <div class="item-req-actions">
        <button class="item-req-btn item-req-approve" @click="approveItemAdd(req)">承認</button>
        <button class="item-req-btn item-req-reject"  @click="rejectItemAdd(req)">拒否</button>
      </div>
    </div>
  </div>

  <!-- ゲスト: ホスト承認待ち状態 -->
  <div v-if="approvedAddItem" class="item-req-pending-guest item-req-approved">
    <span class="item-req-pending-icon"><LineIcon name="check-circle" /></span>
    「<strong>{{ approvedAddItem }}</strong>」の追加が承認されました
    <button class="item-req-pending-cancel item-req-go" @click="onApprovedAddQty">数量を入れる</button>
    <button class="item-req-pending-cancel" aria-label="閉じる" @click="approvedAddItem = null"><LineIcon name="close" /></button>
  </div>

  <div v-if="pendingGuestRequest" class="item-req-pending-guest">
    <span class="item-req-pending-icon"><LineIcon name="hourglass" /></span>
    「<strong>{{ pendingGuestRequest.name }}</strong>」の追加をまとめ役に申請中…
    <button class="item-req-pending-cancel" @click="pendingGuestRequest = null">取消</button>
  </div>

  <!-- あとで数える 一覧バナー（ソロ・複数人 共通）-->
  <div v-if="recountItems.length > 0" class="recount-notice">
    <button class="recount-notice-toggle" type="button" @click="recountOpen = !recountOpen">
      <span class="recount-notice-icon"><LineIcon name="bookmark" /></span>
      <span class="recount-notice-label">あとで数える品目が {{ recountItems.length }}件あります</span>
      <span class="recount-notice-arrow"><LineIcon :name="recountOpen ? 'up' : 'down'" /></span>
    </button>
    <div v-if="recountOpen" class="recount-notice-body">
      <div
        v-for="item in recountItems"
        :key="item"
        class="recount-notice-item"
      >
        <span class="recount-notice-name" @click="onTableTap(item)">
          {{ item }}
          <span v-if="inventory[item]" class="recount-notice-qty">{{ inventory[item].qty }}{{ inventory[item].unit }}</span>
          <span v-else class="recount-notice-empty">未入力</span>
        </span>
        <button
          v-if="!inputLocked"
          class="recount-notice-clear"
          type="button"
          @click="onToggleRecountFlag(item, false)"
        >解除</button>
      </div>
    </div>
  </div>

  <!-- 複数人編集品目バナー -->
  <div v-if="conflictItems.length > 0" class="conflict-notice">
    <button class="conflict-notice-toggle" type="button" @click="conflictOpen = !conflictOpen">
      <span class="conflict-notice-icon"><LineIcon name="zap" /></span>
      <span class="conflict-notice-label">複数人が入力した品目が {{ conflictItems.length }}件あります</span>
      <span class="conflict-notice-arrow"><LineIcon :name="conflictOpen ? 'up' : 'down'" /></span>
    </button>
    <div v-if="conflictOpen" class="conflict-notice-body">
      <div
        v-for="ci in conflictItems"
        :key="ci.ingredient"
        class="conflict-notice-item"
        @click="onTableTap(ci.ingredient)"
      >
        <span class="conflict-notice-name">{{ ci.ingredient }}</span>
        <span class="conflict-notice-meta">{{ ci.editors.join('・') }} / 現在 {{ ci.recentQty }}{{ ci.recentUnit }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* ── あとで数える 一覧バナー ── */
.recount-notice {
  margin: 0 16px 8px;
  border: 1.5px solid #fdba74;
  border-radius: 12px;
  overflow: hidden;
}

.recount-notice-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: #fff7ed;
  border: none;
  cursor: pointer;
  font-size: 13px;
  font-weight: 700;
  color: #9a3412;
  text-align: left;
  -webkit-tap-highlight-color: transparent;
}

.recount-notice-toggle:active { background: #ffedd5; }
.recount-notice-icon  { flex-shrink: 0; }
.recount-notice-label { flex: 1; }
.recount-notice-arrow { font-size: 10px; flex-shrink: 0; }

.recount-notice-body {
  background: #fff;
  border-top: 1px solid #fed7aa;
}

.recount-notice-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 14px;
  border-bottom: 1px solid #edf5f7;
  gap: 8px;
}

.recount-notice-item:last-child { border-bottom: none; }

.recount-notice-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.recount-notice-qty {
  font-size: 11px;
  font-weight: 700;
  color: var(--primary);
  margin-left: 6px;
}

.recount-notice-empty {
  font-size: 11px;
  color: var(--text-muted);
  margin-left: 6px;
}

.recount-notice-clear {
  flex-shrink: 0;
  padding: 5px 12px;
  font-size: 12px;
  font-weight: 700;
  color: #9a3412;
  background: #fff7ed;
  border: 1.5px solid #fdba74;
  border-radius: 8px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.recount-notice-clear:active { background: #ffedd5; }

/* ── 複数人編集品目バナー ── */
.conflict-notice {
  margin: 0 16px 8px;
  border: 1.5px solid #fcd34d;
  border-radius: 12px;
  overflow: hidden;
}

.conflict-notice-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: #fffbeb;
  border: none;
  cursor: pointer;
  font-size: 13px;
  font-weight: 700;
  color: #92400e;
  text-align: left;
  -webkit-tap-highlight-color: transparent;
}

.conflict-notice-toggle:active { background: #fef3c7; }
.conflict-notice-icon { flex-shrink: 0; }
.conflict-notice-label { flex: 1; }
.conflict-notice-arrow { font-size: 10px; flex-shrink: 0; }

.conflict-notice-body {
  background: #fff;
  border-top: 1px solid #fde68a;
}

.conflict-notice-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 14px;
  border-bottom: 1px solid #edf5f7;
  cursor: pointer;
  gap: 8px;
  -webkit-tap-highlight-color: transparent;
}

.conflict-notice-item:last-child { border-bottom: none; }
.conflict-notice-item:active { background: #fffbeb; }

.conflict-notice-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conflict-notice-meta {
  font-size: 11px;
  color: #b45309;
  white-space: nowrap;
  flex-shrink: 0;
}

/* ── 同時入力 競合解決 ── */
.conflict-resolve-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0 16px 8px;
}

.conflict-resolve-card {
  background: #fff;
  border: 2px solid #f59e0b;
  border-radius: 14px;
  padding: 14px 16px 12px;
  box-shadow: 0 2px 12px rgba(245,158,11,0.15);
}

.conflict-resolve-title {
  font-size: 13px;
  font-weight: 800;
  color: #92400e;
  margin-bottom: 8px;
}

.conflict-resolve-vals {
  font-size: 13px;
  color: var(--text);
  margin-bottom: 10px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.conflict-resolve-vals .crv-mine   { font-weight: 700; color: var(--primary); }
.conflict-resolve-vals .crv-sep    { color: var(--text-muted); }
.conflict-resolve-vals .crv-theirs { font-weight: 700; color: #dc2626; }

.conflict-resolve-actions {
  display: flex;
  gap: 8px;
}

.crv-btn {
  flex: 1;
  padding: 9px 4px;
  font-size: 12px;
  font-weight: 700;
  border-radius: 9px;
  border: none;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: opacity 0.15s;
}
.crv-btn:active { opacity: 0.75; }

.crv-btn.crv-sum    { background: #d1fae5; color: #065f46; }
.crv-btn.crv-mine   { background: var(--primary-soft); color: var(--primary-deep); }
.crv-btn.crv-theirs { background: #fee2e2; color: #991b1b; }

/* ── ゲスト品目追加申請 ── */
.item-req-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0 16px 8px;
}

.item-req-card {
  background: #fff;
  border: 2px solid var(--primary);
  border-radius: 14px;
  padding: 12px 14px 10px;
  box-shadow: 0 2px 10px rgba(99,102,241,0.12);
  display: flex;
  align-items: center;
  gap: 10px;
}

.item-req-info {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}

.item-req-icon {
  font-size: 18px;
  flex-shrink: 0;
}

.item-req-text {
  font-size: 13px;
  color: var(--text);
  line-height: 1.4;
}

.item-req-actions {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}

.item-req-btn {
  padding: 7px 14px;
  font-size: 13px;
  font-weight: 700;
  border-radius: 9px;
  border: none;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: opacity 0.15s;
}
.item-req-btn:active { opacity: 0.75; }
.item-req-approve { background: #d1fae5; color: #065f46; }
.item-req-reject  { background: #fee2e2; color: #991b1b; }

.item-req-pending-guest {
  margin: 0 16px 8px;
  background: var(--primary-weak);
  border: 1.5px solid var(--primary-mid);
  border-radius: 12px;
  padding: 10px 14px;
  font-size: 13px;
  color: var(--primary-deep);
  display: flex;
  align-items: center;
  gap: 8px;
}

.item-req-pending-icon { font-size: 16px; }
.item-req-approved { background: #f0fdf4; border-color: #86efac; color: #166534; }
.item-req-go { margin-left: auto; background: #16a34a !important; color: #fff !important; border-color: #16a34a !important; font-weight: 800; }
.item-req-go + .item-req-pending-cancel { margin-left: 4px; }

.item-req-pending-cancel {
  margin-left: auto;
  background: none;
  border: 1px solid var(--primary-mid);
  border-radius: 7px;
  padding: 4px 10px;
  font-size: 12px;
  color: var(--primary-bright);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
</style>
