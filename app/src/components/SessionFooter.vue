<script setup lang="ts">
// 棚卸・発注の画面の下の帯: 在庫の合計・完了／再開・CSV・新しい棚卸（App.vue から移した・TS-001 段階A）
import LineIcon from './LineIcon.vue'
import { useInventory } from '../composables/useInventory.js'
import { useSync } from '../composables/useSync.js'
import { isCompleting as completing } from '../composables/useSession.js'

defineProps({ guestReported: { type: Boolean, default: false }, actNoun: { type: String, default: '棚卸' } })
const emit = defineEmits(['complete', 'undone', 'export', 'start-new'])
const { totalValue, isCompleted } = useInventory()
const { isActive: syncActive, isHost: syncIsHost } = useSync()
</script>

<template>
  <div class="app-footer">
    <div v-if="totalValue != null" class="footer-total">
      在庫合計&#x3000;<strong>¥{{ totalValue.toLocaleString('ja-JP') }}</strong>
    </div>
    <div class="footer-actions">
      <template v-if="!isCompleted">
        <button
          class="btn-complete"
          :class="{ reported: guestReported }"
          :disabled="completing"
          @click="guestReported ? emit('undone') : emit('complete')"
        >{{ guestReported
            ? (syncActive && !syncIsHost ? '↩ 入力再開' : `↩ ${actNoun}再開`)
            : (syncActive && !syncIsHost ? '✓ 入力完了' : `✓ ${actNoun}完了`)
          }}</button>
        <button v-if="!syncActive || syncIsHost" class="btn-export" @click="emit('export')"><LineIcon name="save" /> CSV</button>
      </template>
      <template v-else>
        <button class="btn-new-session" @click="emit('start-new')">＋ 新規棚卸</button>
        <button v-if="!syncActive || syncIsHost" class="btn-export" @click="emit('export')"><LineIcon name="save" /> CSV</button>
      </template>
    </div>
  </div>
</template>

<style scoped>
/* ── 担当完了 報告済みボタン ── */
.btn-complete.reported {
  background: #6b7280;
  cursor: default;
  opacity: 0.75;
}
.btn-complete:disabled {
  pointer-events: none;
}
</style>
