<script setup lang="ts">
/** 設定の下: 古い未完了の棚卸（再開・破棄）・ログイン中の人・ログアウト（SessionListPage から分けた） */
import { computed } from 'vue'
import { isAuthenticated, currentStaff, ROLE_LABELS, ownerName } from '../composables/useAuth.js'
import { canDiscardSession } from '../composables/sessionRights.js'
import { isRecord } from '../composables/configShape'
import { startedLabel } from '../utils/sessionDay'
import type { SessionRow } from '../utils/sessionDay'

defineProps<{
  /** 主でない未完了の棚卸（古いもの） */
  otherSessions: readonly SessionRow[]
  deletingId: string | null
  countOf: (s: SessionRow | null) => number
}>()
const emit = defineEmits<{ resume: [s: SessionRow], discard: [s: SessionRow], logout: [] }>()

const _roles: Record<string, string> = ROLE_LABELS
// スタッフは名前と役割、オーナーは名前（無ければ「オーナー」）
const who = computed(() => {
  const st: unknown = currentStaff.value
  if (isRecord(st)) return `${st.name}（${_roles[String(st.role)]}）`
  return `${ownerName.value || 'オーナー'}（オーナー）`
})
</script>

<template>
  <template v-if="otherSessions.length">
    <div class="m-h">その他の未完了（古い）</div>
    <div v-for="s in otherSessions" :key="s.id" class="m-old">
      <span>{{ startedLabel(s.startedAt) }} 開始 ・ {{ countOf(s) }}品目</span>
      <button type="button" class="m-old-btn" @click="emit('resume', s)">再開</button>
      <button v-if="canDiscardSession(s)" type="button" class="m-old-btn ng" :disabled="deletingId === s.id" @click="emit('discard', s)">破棄</button>
    </div>
  </template>
  <p v-if="isAuthenticated" class="m-who">ログイン中：{{ who }}</p>
  <p v-if="isAuthenticated && currentStaff" class="m-who-note">アプリを開いている時間は、管理者から見えます</p>
  <button v-if="isAuthenticated" class="m-logout" type="button" @click="emit('logout')">ログアウト</button>
</template>

<style scoped>
.m-h { font-size: 12px; font-weight: 800; color: #4c6a72; margin: 14px 2px 6px; }
.m-old { display: flex; align-items: center; gap: 8px; background: #fff; border: 1px solid #d6e6ea; border-radius: 12px; padding: 10px 12px; margin-bottom: 8px; font-size: 12.5px; color: #1f3d45; }
.m-old span { flex: 1; }
.m-old-btn { border: 1.5px solid #bfd6dc; background: #fff; border-radius: 8px; padding: 5px 10px; font-weight: 800; font-size: 12px; cursor: pointer; }
.m-old-btn.ng { border-color: #fca5a5; color: #b91c1c; }
.m-who-note { margin: 4px 0 0; text-align: center; font-size: 11.5px; color: #587076; }
.m-who { margin: 20px 0 0; text-align: center; font-size: 12.5px; color: #4c6a72; }
.m-logout { display: block; margin: 24px auto 0; border: none; background: none; color: #dc2626; font-weight: 700; font-size: 14px; cursor: pointer; }
</style>
