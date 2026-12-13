<script setup>
// 棚卸・発注の画面（App.vue の template から移した・TS-001 段階A）。
// 在庫・同期・画面の状態は singleton をそのまま読み、App が持つ値と関数は inject で受ける（composables/sessionScreenContext.js）
import SessionHeader from './SessionHeader.vue'
import SessionSearchBar from './SessionSearchBar.vue'
import SessionNotices from './SessionNotices.vue'
import SessionQtySheet from './SessionQtySheet.vue'
import SessionFooter from './SessionFooter.vue'
import ReopenMovesSheet from './ReopenMovesSheet.vue'
import InventoryTable from './InventoryTable.vue'
import ItemFormModal from './ItemFormModal.vue'
import CandidateModal from './CandidateModal.vue'
import { useConfig } from '../composables/useConfig.js'
import { useInventory } from '../composables/useInventory.js'
import { useSync, typingMap, lockedIngredients, broadcastRemove } from '../composables/useSync.js'
import { useSession } from '../composables/useSession.js'
import { can } from '../composables/useAuth.js'
import { sessionMode, candidateState, itemForm, orderDraft, orderNone, pendingGuestRequest } from '../composables/sessionScreenState.js'
import { useSessionScreen } from '../composables/sessionScreenContext.js'

const { config } = useConfig()
const { inventory, filledCount, itemNotes, recountFlags, isCompleted, removeItem } = useInventory()
const { isActive: syncActive, isHost: syncIsHost, participantList } = useSync()
const { pendingSession } = useSession()
const {
  _todayStr, actNoun, approveItemAdd, approvedAddItem, canDiscardFromMenu, carriedStock, completedAtDisplay,
  confirmCanNext, confirmCanPrev, confirmExisting, confirmSlide, conflictOpen, continuousMode, dateStr,
  existingCategories, existingTagsA, existingTagsB, guestReported, historyMembers, inputLocked, isListening, itemEdit,
  inventoryTableRef, searchInputRef,
  onApprovedAddQty, onBulk, onCancelCandidate, onCancelConfirm, onCandidateCreate, onCandidateSelect, onComplete, onConfirm,
  onConfirmNavigate, onConfirmRevert, onCreateRoomFromMain, onDeleteConfigItem, onDiscardBtn, onEditSave, onExport, onForceStop,
  onHomeBtn, onItemEditDeleted, onItemEditSaved, onItemNote, onResolveConflict, onSearchFocus,
  onSessionItemAdded, onSessionItemFormClose, onSessionItemRequest, onSessionItemUnhide, onSessionItemUseExisting,
  onStartNew, onSwipeZero, onTableTap, onTableUpdate, onTextSearch, onToggleRecountFlag, onUndone, onVoiceButtonTap,
  openMemberHistory, openMyHistory, practiceMode, recountOpen, rejectItemAdd, reopenInfo, reopenMovesOpen,
  sessionElapsed, sessionPaused, showChat, showSync, showToast, soloRoom, startEditItem,
} = useSessionScreen()
</script>

<template>
  <!-- 見出しと同期の帯（components/SessionHeader.vue） -->
  <SessionHeader
    :practice-mode="practiceMode"
    :can-discard="canDiscardFromMenu"
    :act-noun="actNoun"
    :session-paused="sessionPaused"
    :session-elapsed="sessionElapsed"
    :date-str="dateStr"
    :solo-room="soloRoom"
    :history-members="historyMembers"
    @home="onHomeBtn"
    @discard="onDiscardBtn"
    @open-sync="showSync = true"
    @open-chat="showChat = true"
    @invite="onCreateRoomFromMain"
    @member-history="openMemberHistory"
  />

  <!-- 再開中の棚卸: どの時点の数を入れるか・その後の入出庫（User決定 2026-11-30） -->
  <div v-if="reopenInfo" class="reopen-bar" role="note">
    <b>{{ reopenInfo.day }} 時点の数を入れてください</b>
    <button v-if="reopenInfo.moves.length" type="button" @click="reopenMovesOpen = true">その後の入出庫 {{ reopenInfo.moves.length }}件は自動で反映 ›</button>
    <span v-else>完了した棚卸を直しています</span>
  </div>
  <ReopenMovesSheet v-if="reopenMovesOpen && reopenInfo" :day="reopenInfo.day" :moves="reopenInfo.moves" @close="reopenMovesOpen = false" />

  <!-- 棚卸完了バナー -->
  <div v-if="isCompleted" class="complete-banner">
    <span class="complete-icon">✓</span>
    <span class="complete-text">{{ actNoun }}完了 — {{ completedAtDisplay }}</span>
  </div>

  <!-- 音声入力 / テキスト検索（完了時・ゲスト棚卸完了後は非表示。components/SessionSearchBar.vue） -->
  <SessionSearchBar
    v-if="!inputLocked"
    ref="searchInputRef"
    :continuous-mode="continuousMode"
    :is-listening="isListening"
    @force-stop="onForceStop"
    @text-search="onTextSearch"
    @search-focus="onSearchFocus"
    @voice-toggle="onVoiceButtonTap"
  />

  <!-- 競合の解決・追加の申請・あとで数える・複数人の入力（components/SessionNotices.vue） -->
  <SessionNotices
    v-model:approved-add-item="approvedAddItem"
    v-model:recount-open="recountOpen"
    v-model:conflict-open="conflictOpen"
    :input-locked="inputLocked"
    @resolve-conflict="onResolveConflict"
    @approve="approveItemAdd"
    @reject="rejectItemAdd"
    @approved-qty="onApprovedAddQty"
    @tap="onTableTap"
    @toggle-recount="onToggleRecountFlag"
  />

  <InventoryTable
    ref="inventoryTableRef"
    fill-height
    :inventory="inventory"
    :filled-count="filledCount"
    :progress-tappable="!practiceMode && (!syncActive || participantList.length <= 1)"
    @progress-tap="openMyHistory"
    :read-only="inputLocked"
    :recount-flags="recountFlags"
    :typing-map="syncActive ? typingMap : null"
    :conflict-locked="syncActive ? lockedIngredients : null"
    :open-state-key="pendingSession?.id ?? ''"
    :manual-items="config.manualItems"
    :hidden-items="config.hiddenItems"
    :order-map="sessionMode === 'order' ? orderDraft : null"
    :order-none="sessionMode === 'order' ? orderNone : null"
    :order-mode="sessionMode === 'order'"
    :carried-stock="sessionMode === 'order' ? carriedStock?.items ?? null : null"
    :item-notes="itemNotes"
    :can-manage-list="(!syncActive || syncIsHost) && can('item.edit')"
    :swipe-actions="!isCompleted"
    @update="onTableUpdate"
    @remove="item => { removeItem(item); if (syncActive) broadcastRemove(item) }"
    @tap="onTableTap"
    @edit-item="startEditItem"
    @delete-item="onDeleteConfigItem"
    @swipe-zero="onSwipeZero"
    @bulk="onBulk"
    @swipe-later="item => onToggleRecountFlag(item, !recountFlags[item])"
  />

  <!-- 確認モーダル -->
  <ItemFormModal
  v-if="itemEdit"
  mode="edit"
  :item="itemEdit"
  @saved="onItemEditSaved"
  @deleted="onItemEditDeleted"
  @merge="itemEdit = ''; showToast('まとめるのは、品目・在庫の品目の情報から行えます', 3200, 'default')"
  @close="itemEdit = ''"
/>
  <ItemFormModal
  v-if="itemForm"
  :context="itemForm.request ? 'request' : 'session'"
  :initial-name="itemForm.name"
  :initial-unit="itemForm.unit"
  @added="onSessionItemAdded"
  @request="onSessionItemRequest"
  @unhide="onSessionItemUnhide"
  @use-existing="onSessionItemUseExisting"
  @close="onSessionItemFormClose"
/>
  <!-- 数量の確認（発注は OrderSheet・棚卸は ConfirmModal。components/SessionQtySheet.vue） -->
  <SessionQtySheet
    :slide="confirmSlide"
    :can-prev="confirmCanPrev"
    :can-next="confirmCanNext"
    :existing="confirmExisting"
    :carried-stock="carriedStock"
    :today="_todayStr()"
    :existing-categories="existingCategories"
    :existing-tags-a="existingTagsA"
    :existing-tags-b="existingTagsB"
    @note="onItemNote"
    @confirm="onConfirm"
    @navigate="onConfirmNavigate"
    @cancel="onCancelConfirm"
    @revert="onConfirmRevert"
    @edit-save="onEditSave"
    @toggle-flag="onToggleRecountFlag"
  />

  <!-- 候補選択モーダル -->
  <CandidateModal
    v-if="candidateState"
    :search-term="candidateState.searchTerm"
    :matched="candidateState.matched"
    :qty="candidateState.qty"
    :unit="candidateState.unit"
    :can-create="!(syncActive && !syncIsHost) || !pendingGuestRequest"
    @select="onCandidateSelect"
    @create="onCandidateCreate"
    @cancel="onCancelCandidate"
  />

  <!-- フッター（components/SessionFooter.vue） -->
  <SessionFooter
    :guest-reported="guestReported"
    :act-noun="actNoun"
    @complete="onComplete"
    @undone="onUndone"
    @export="onExport"
    @start-new="onStartNew"
  />
</template>
