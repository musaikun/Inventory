<script setup lang="ts">
import { askConfirm } from '../composables/askConfirm.js'
import LineIcon from './LineIcon.vue'
import SyncInviteShare from './SyncInviteShare.vue'
import SyncParticipants, { type SyncPerson } from './SyncParticipants.vue'
import SyncAcceptingCard from './SyncAcceptingCard.vue'
import { ref, computed, onMounted, nextTick } from 'vue'
import { useSync, setGuestsClosed } from '../composables/useSync.js'
import { deviceName, setDeviceName } from '../composables/useDeviceId.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { useRoomInvite, type NewSessionEvent } from '../composables/useRoomInvite'
import { useInviteQr } from '../composables/useInviteQr'

const emit = defineEmits<{
  close: []
  newSession: [e: NewSessionEvent]
  viewMember: [person: SyncPerson]
}>()

const props = withDefaults(defineProps<{
  isInventoryCompleted?: boolean
  // メイン画面のCTAから開いたとき、マウント時に自動でルーム作成フローを起動する
  autoCreate?: boolean
  // 'stock'=棚卸ルーム / 'order'=発注ルーム（同一shopCodeでも別DO）
  roomType?: string
}>(), { isInventoryCompleted: false, autoCreate: false, roomType: 'stock' })

// 文言の主語（棚卸/発注）をルーム種別で切り替える
const actLabel = computed(() => props.roomType === 'order' ? '発注' : '棚卸')

useEscapeKey(() => emit('close'))
const {
  state, participantList, isHost, isGuest,
  leaveRoom, getShareUrl,
} = useSync()
const { createError, startInvite } = useRoomInvite({
  roomType: () => props.roomType,
  isInventoryCompleted: () => props.isInventoryCompleted,
  onNewSession: e => emit('newSession', e),
})
const { qrDataUrl, showQR, generateQR, toggleQR } = useInviteQr(getShareUrl)

// ゲストの受付を止める／再開する（User決定 2026-12-08）。ルームは解散しない（店のスタッフはそのまま続ける）。
// 止めると、招待リンク／QRで入っているゲストは外れ、新しく入れない。以前の「受付終了」はルームごと解散していた
async function onToggleGuests() {
  if (!state.guestsClosed) {
    const guests = participantList.value.filter(p => !p.isHost).length
    if (!await askConfirm({
      title: 'ゲストの受付を止めますか？',
      body: `招待リンク／QRでは入れなくなります。${guests > 0 ? `\n入っているゲスト（${guests}人）は退室します。` : ''}\n店のスタッフはこのまま続けられます。`,
      ok: '受付を止める', danger: true,
    })) return
  }
  setGuestsClosed(!state.guestsClosed)
}

// ── UI state ─────────────────────────────────────────────────────────────────
// 'home' | 'host' | 'guest' | 'namePrompt'
const view = ref('home')

// ── 端末名未設定時のプロンプト ─────────────────────────────────────────────────
const pendingAction = ref<'create' | null>(null)
const nameInput     = ref('')
const nameError     = ref('')

// ── ルーム状態が既にアクティブなら該当ビューへ ─────────────────────────────
onMounted(() => {
  if (isHost.value) view.value = 'host'
  else if (isGuest.value) view.value = 'guest'
  // CTA からの自動作成: まだホスト/ゲストでないときだけルーム作成を起動
  else if (props.autoCreate) onCreateRoom()
})

// ── ホスト作成 ────────────────────────────────────────────────────────────────
async function onCreateRoom() {
  if (!deviceName.value) {
    pendingAction.value = 'create'
    nameInput.value = ''
    nameError.value = ''
    view.value = 'namePrompt'
    return
  }
  if (!await startInvite()) return
  view.value = 'host'
  await nextTick()
  await generateQR()
  showQR.value = true
}

// ── 端末名確定後に保留アクションを実行 ──────────────────────────────────────
async function onConfirmName() {
  const trimmed = nameInput.value.trim()
  if (!trimmed) {
    nameError.value = '端末名を入力してください'
    return
  }
  setDeviceName(trimmed)
  if (pendingAction.value === 'create') {
    view.value = 'home'
    await onCreateRoom()
  }
  pendingAction.value = null
}

function onCancelNamePrompt() {
  pendingAction.value = null
  view.value = 'home'
}

// ── ゲスト退出 ────────────────────────────────────────────────────────────────
function onLeave() {
  leaveRoom()
  view.value = 'home'
}

// 参加者を押すと、その人の変更履歴へ（招待は閉じる）
function onViewMember(p: SyncPerson) {
  emit('viewMember', p)
  emit('close')
}
</script>

<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-sheet sync-sheet">
      <div class="sheet-handle"></div>

      <!-- ==== ホーム（初期）==== -->
      <template v-if="view === 'home'">
        <div class="sheet-title">複数デバイスで{{ actLabel }}</div>

        <div class="sync-intro">
          複数人で同時に{{ actLabel }}を行うと、お互いの入力がリアルタイムで共有されます。
        </div>

        <div v-if="!deviceName" class="sync-warn">
          <LineIcon name="alert" /> 端末名が未設定です。設定画面で「Aさん」「厨房」などの名前を付けると、誰が入力したか分かりやすくなります。
        </div>

        <button class="btn btn-primary sync-main-btn" @click="onCreateRoom">
          <LineIcon name="link" /> {{ actLabel }}に招待する
        </button>

        <div v-if="createError" class="msg error" style="margin-top:10px">
          <LineIcon name="alert" /> {{ createError }}
        </div>

        <div class="sync-note">
          ※ メンバーはこの画面で発行される招待リンク／QRから参加します。<br>
          完全オフラインで一人で使う場合は、このまま閉じてください。
        </div>
      </template>

      <!-- ==== ホスト画面 ==== -->
      <template v-else-if="view === 'host'">
        <div class="sheet-title">招待する</div>

        <!-- 参加受付状態 -->
        <SyncAcceptingCard :closed="state.guestsClosed" @toggle="onToggleGuests" />

        <!-- 招待リンク共有 -->
        <SyncInviteShare
          v-if="!state.guestsClosed"
          :url="getShareUrl()" :label="actLabel" :qr-data-url="qrDataUrl" :show-q-r="showQR"
          @toggle-qr="toggleQR"
        />

        <SyncParticipants :people="participantList" @view="onViewMember" />

        <div class="actions">
          <button class="btn btn-secondary" @click="$emit('close')">{{ actLabel }}に戻る</button>
        </div>
      </template>

      <!-- ==== 端末名設定プロンプト ==== -->
      <template v-else-if="view === 'namePrompt'">
        <div class="sheet-title">端末名を設定</div>

        <div class="sync-intro">
          参加するには端末名が必要です。<br>
          他の参加者にはこの名前が表示されます。
        </div>

        <input
          v-model="nameInput"
          type="text"
          class="name-input"
          placeholder="例：Aさん、厨房、ホール"
          maxlength="20"
          autofocus
          @keyup.enter="onConfirmName"
        />

        <div v-if="nameError" class="msg error">{{ nameError }}</div>

        <div class="actions">
          <button class="btn btn-secondary" @click="onCancelNamePrompt">キャンセル</button>
          <button class="btn btn-primary" @click="onConfirmName">設定して続行</button>
        </div>
      </template>

      <!-- ==== ゲスト画面（参加中）==== -->
      <template v-else-if="view === 'guest'">
        <div class="sheet-title">参加中</div>

        <div class="connect-status connected">
          <span class="status-dot"></span>
          同期中
        </div>

        <SyncParticipants :people="participantList" @view="onViewMember" />

        <div class="actions">
          <button class="btn btn-secondary" @click="$emit('close')">{{ actLabel }}に戻る</button>
          <button class="btn btn-danger-block" @click="onLeave">退出する</button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.sync-sheet {
  max-height: 88vh;
  overflow-y: auto;
  padding-bottom: 32px;
}

.sync-intro {
  font-size: 13px;
  color: var(--text-muted);
  line-height: 1.6;
  margin-bottom: 16px;
  text-align: center;
}

.sync-warn {
  padding: 10px 14px;
  background: #fefce8;
  border: 1.5px solid #fde047;
  border-radius: 10px;
  font-size: 12px;
  line-height: 1.5;
  color: #854d0e;
  margin-bottom: 14px;
}

.sync-note {
  font-size: 11px;
  color: var(--text-muted);
  text-align: center;
  margin-top: 16px;
  line-height: 1.5;
}

.sync-main-btn {
  width: 100%;
  padding: 16px;
  font-size: 15px;
}

/* ── 接続状態 ── */
.connect-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 10px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 700;
  margin-bottom: 16px;
}
.connect-status.connected {
  background: #f0fdf4;
  color: var(--success);
}
.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--success);
  animation: pulse 1.5s ease-in-out infinite;
}
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}

/* ── 名前入力 ── */
.name-input {
  width: 100%;
  padding: 14px 16px;
  font-size: 17px;
  font-weight: 600;
  border: 2px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  outline: none;
  font-family: inherit;
  margin-bottom: 14px;
}
.name-input:focus { border-color: var(--primary); }

.msg {
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 14px;
}
.msg.error { background: #fef2f2; color: var(--danger); }

/* ── アクション ── */
.actions {
  display: flex;
  gap: 10px;
  margin-top: 8px;
}

.btn-danger-block {
  background: transparent;
  color: var(--danger);
  border: 2px solid var(--danger);
  border-radius: 12px;
  padding: 14px;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
  flex: 1;
}
.btn-danger-block:active { background: #fef2f2; }
</style>
