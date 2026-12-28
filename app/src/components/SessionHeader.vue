<script setup lang="ts">
// 棚卸・発注の画面の見出し（戻る・破棄・練習・時計・日付・招待）と同期の帯（参加者・チャット）（App.vue から移した・TS-001 段階A）
import { computed } from 'vue'
import LineIcon from './LineIcon.vue'
import { useSync } from '../composables/useSync.js'
import { useInventory } from '../composables/useInventory.js'
import { isAuthenticated } from '../composables/useAuth.js'
import { shopCode } from '../composables/useStore.js'
import { isCompleting as completing } from '../composables/useSession.js'

interface HistoryMember { id: string, name: string, isDone?: boolean, isMe?: boolean, present?: boolean }
const props = withDefaults(defineProps<{
  practiceMode?: boolean
  canDiscard?: boolean
  actNoun?: string
  sessionPaused?: boolean
  sessionElapsed?: string | null   // 1分未満は null
  dateStr?: string
  soloRoom?: boolean
  historyMembers?: HistoryMember[]
}>(), { practiceMode: false, canDiscard: false, actNoun: '棚卸', sessionPaused: false, sessionElapsed: null, dateStr: '', soloRoom: false, historyMembers: () => [] })
const emit = defineEmits(['home', 'discard', 'open-sync', 'open-chat', 'invite', 'member-history'])
const { state: syncState, isActive: syncActive, isHost: syncIsHost, participantList, unreadCount } = useSync()
const { isCompleted } = useInventory()

// 発注セッションから離れる先。以前は仕入れの発注タブへ返していたが、発注の入口はホームの
// 操作ボタンへ移った（画面の再設計・2026-09-30）ので、棚卸と同じくホームへ返す。
const leaveSessionIcon  = computed(() => 'home')   // 線のアイコンの名前
const leaveSessionTitle = computed(() => (props.practiceMode ? '練習を終了して戻る' : 'ホームに戻る'))
</script>

<template>
  <!-- ヘッダー -->
  <header class="app-header">
    <div class="header-left">
      <button v-if="isAuthenticated" class="settings-btn home-btn" :disabled="completing" :title="leaveSessionTitle" @click="emit('home')"><LineIcon :name="leaveSessionIcon" /></button>
      <button v-if="canDiscard" class="settings-btn discard-btn" type="button" :disabled="completing" :title="`この${actNoun}を破棄`" :aria-label="`この${actNoun}を破棄`" @click="emit('discard')"><LineIcon name="trash" /></button>
      <span v-if="practiceMode" class="practice-chip"><LineIcon name="target" /> 練習モード</span>
    </div>
    <div class="header-right">
      <div v-if="sessionPaused" class="session-elapsed paused" title="5分間操作が無いため計測を一時停止しています。操作すると自動で再開します"><LineIcon name="pause" /> 一時停止中</div>
      <div v-else-if="sessionElapsed" class="session-elapsed" title="棚卸の実働時間（離席時間は除外）"><LineIcon name="timer" /> {{ sessionElapsed }}</div>
      <div class="date">{{ dateStr }}</div>
      <!-- 同期中はステータス表示（タップで詳細）。未同期時はメニューから開く -->
      <button
        v-if="syncActive && !soloRoom"
        class="settings-btn sync-btn active"
        :title="`招待 ${syncState.roomCode}（${participantList.length}名）`"
        @click="emit('open-sync')"
      >
        <span class="sync-badge"><LineIcon name="link" /><span class="sync-count">{{ participantList.length }}</span></span>
      </button>
      <!-- ひとりで数えているとき、途中からスタッフを呼ぶ入口（大きなカードはやめて小さく・User決定 2026-10-04） -->
      <button
        v-if="(!syncActive || soloRoom) && !isCompleted && shopCode && !practiceMode"
        class="room-mini" type="button" title="招待して、スタッフのスマホをつなぐ" @click="emit('invite')"
      ><LineIcon name="users" /> 招待する</button>
    </div>
  </header>

  <!-- 同期中バナー -->
  <div v-if="syncActive && !soloRoom" class="sync-banner" :class="{ offline: !syncState.isConnected }">
    <div class="sync-banner-top">
      <span class="sync-banner-dot"></span>
      <span class="sync-banner-text">
        <strong>{{ syncIsHost ? 'まとめ役' : '参加中' }}</strong>
        ・{{ syncState.isConnected ? '招待 ' + syncState.roomCode : '再接続中…' }}
      </span>
      <button class="sync-banner-btn sync-msg-btn" title="チャット" @click="emit('open-chat')">
        <LineIcon name="chat" /><span v-if="unreadCount > 0" class="unread-badge">!</span>
      </button>
      <button class="sync-banner-btn" @click="emit('open-sync')">詳細</button>
    </div>
    <div class="sync-banner-participants">
      <button
        v-for="p in historyMembers"
        :key="p.id"
        class="sync-participant-chip"
        :class="{ done: p.isDone, me: p.isMe, left: !p.present }"
        :title="p.present ? 'タップでこのメンバーの変更履歴を見る' : '退室済み — タップで履歴を見る'"
        @click="emit('member-history', p)"
      >{{ p.name }}<span v-if="p.isDone" class="chip-check"> <LineIcon name="check" /></span><span v-else-if="!p.present" class="chip-left"> ·退室</span></button>
    </div>
  </div>
</template>

<style scoped>
/* 棚卸・発注中の破棄（始めた人と管理者以上だけ・確認を挟む）。目立たせない */
.discard-btn { color: #e3e5e4; }
/* ひとりのときの「みんなで」（ルーム作成）。大きなカードの代わりに見出しの右に小さく */
.room-mini {
  flex: none; height: 34px; padding: 0 12px; border-radius: 999px; border: 1.5px solid rgba(255, 255, 255, .7);
  background: rgba(255, 255, 255, .16); color: #fff; font: inherit; font-size: 12.5px; font-weight: 800; cursor: pointer; white-space: nowrap;
}

/* ── バナー内メッセージボタン ── */
.sync-msg-btn {
  position: relative;
  font-size: 16px;
  padding: 4px 8px;
}

.unread-badge {
  position: absolute;
  top: -3px;
  right: -3px;
  background: var(--danger);
  color: #fff;
  font-size: 9px;
  font-weight: 800;
  border-radius: 50%;
  width: 15px;
  height: 15px;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  pointer-events: none;
}
</style>
