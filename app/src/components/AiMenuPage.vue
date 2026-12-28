<script setup lang="ts">
// メニューの「AI とつなぐ」（User 2026-12-15・docs/mcp-server.md）。何ができるか・つなぎ方（MCP の URL）・つないでいる AI と外す。
// つなぐときの「許可する」は AI の側から開く別の画面（AiConnectPage.vue）。つなぐ・外すは管理者以上
import LineIcon from './LineIcon.vue'
import { onMounted, ref } from 'vue'
import { isAdmin } from '../composables/useAuth.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { askConfirm } from '../composables/askConfirm.js'
import { MCP_URL, listConnectedAis, disconnectAi, updateAiScopes } from '../composables/aiMenu.js'
import type { ConnectedAi } from '../composables/aiMenu.js'

const emit = defineEmits<{ close: [] }>()
useEscapeKey(() => emit('close'), { key: 'ai-menu' })

const EXAMPLES = ['牛乳の在庫はいくつ？', 'このメールの品目を pantops に取り込んで', '今日の納品書の分を入庫して', '明日の朝、田中さんに「冷蔵庫の掃除」を頼んで']
const SCOPE_LABEL: Record<string, string> = { read: '読む', money: '金額も読む', 'tasks.add': '業務を足す', 'tasks.edit': '業務を直す', 'items.add': '品目を足す', 'stock.in': '入庫を記録する', 'items.image': '品目の画像を付ける' }

const ais = ref<ConnectedAi[]>([])
const loading = ref(false)
const error = ref('')
const copied = ref(false)

async function load() {
  if (!isAdmin.value) return
  loading.value = true
  error.value = ''
  try { ais.value = await listConnectedAis() } catch (e) { error.value = e instanceof Error ? e.message : '読み込めませんでした' }
  loading.value = false
}
onMounted(load)

async function copyUrl() {
  try { await navigator.clipboard.writeText(MCP_URL); copied.value = true; setTimeout(() => { copied.value = false }, 2000) } catch { copied.value = false }
}

async function remove(a: ConnectedAi) {
  if (!await askConfirm({ title: `${a.name} を外しますか？`, body: 'この AI は、すぐにこの店の pantops を使えなくなります。', ok: '外す', danger: true })) return
  try { await disconnectAi(a.id); await load() } catch (e) { error.value = e instanceof Error ? e.message : '外せませんでした' }
}

// 許可を変える（User 2026-12-15「接続したAIの権限をpantopsがわで後から変更できるようにしたい」）。読むは常に入る。行（名前）を押しても「許可」と同じく開く（User 2026-12-15「欄をタップしても何もおこらない」）
const EDITABLE = ['tasks.add', 'tasks.edit', 'items.add', 'stock.in', 'items.image', 'money'] as const
const editing = ref('')
const picked = ref<string[]>([])
const saving = ref(false)
function toggleEdit(a: ConnectedAi) {
  if (editing.value === a.id) { editing.value = ''; return }
  editing.value = a.id
  picked.value = a.scopes.filter(s => s !== 'read')
}
async function saveScopes(a: ConnectedAi) {
  saving.value = true
  error.value = ''
  try { await updateAiScopes(a.id, ['read', ...picked.value]); editing.value = ''; await load() } catch (e) { error.value = e instanceof Error ? e.message : '変えられませんでした' }
  saving.value = false
}

const dayLabel = (iso: string | null): string => (iso ? `${new Date(iso).getMonth() + 1}/${new Date(iso).getDate()}` : 'まだ')
</script>

<template>
  <div class="am pt-page" role="dialog" aria-label="AI とつなぐ">
    <header class="am-h">
      <button type="button" class="am-back" @click="emit('close')"><LineIcon name="left" /> 戻る</button>
      <b>AI とつなぐ</b>
      <span class="am-sp" aria-hidden="true"></span>
    </header>
    <div class="am-body">
      <section class="am-hero">
        <h2>話しかけるだけで、在庫とやることを</h2>
        <p>ChatGPT や Claude に pantops をつなぐと、AI に聞くだけで在庫を調べたり、やることや品目を足したりできます。仕入れの表・伝票・メールを渡せば、品目や入庫の形に整えて取り込みます。</p>
        <ul class="am-ex"><li v-for="e in EXAMPLES" :key="e">「{{ e }}」</li></ul>
      </section>

      <section class="am-card">
        <h3>つなぎ方</h3>
        <ol class="am-steps">
          <li>AI のアプリでコネクタ（MCP）を足す画面を開く（Claude は「コネクタ」、ChatGPT は開発者モードの「コネクタ」）</li>
          <li>この URL を入れる</li>
        </ol>
        <div class="am-url">
          <code>{{ MCP_URL }}</code>
          <button type="button" class="am-copy" @click="copyUrl">{{ copied ? 'コピーしました' : 'コピー' }}</button>
        </div>
        <ol class="am-steps" start="3">
          <li>pantops の画面が開いたら、内容を確かめて「許可する」</li>
        </ol>
        <p class="am-note">AI ができるのは、読むこと、業務・品目・入庫・画像を足すこと、業務と品目の画像を直すことです。完了と削除はできません。つなぐと全部許可されます。あとから下の「許可」で減らせます。</p>
        <p class="am-note">読んだ内容は、つないだ AI のサービスへ渡ります。<a href="./privacy.html#ai" target="_blank" rel="noopener">渡る情報を見る</a></p>
      </section>

      <section class="am-card">
        <h3>つないでいる AI</h3>
        <p v-if="!isAdmin" class="am-note">つなぐ・許可を変える・外すのは管理者です。</p>
        <template v-else>
          <p v-if="loading" class="am-note">読み込んでいます…</p>
          <p v-else-if="!ais.length" class="am-note">まだありません。</p>
          <template v-for="a in ais" :key="a.id">
            <div class="am-row">
              <button type="button" class="am-tx" :aria-expanded="editing === a.id" @click="toggleEdit(a)">
                <b>{{ a.name }}</b>
                <small>{{ a.scopes.map(s => SCOPE_LABEL[s] ?? s).join('・') }} ／ 最後に使った日 {{ dayLabel(a.lastUsedAt) }}</small>
              </button>
              <button type="button" class="am-edit" @click="toggleEdit(a)">許可</button>
              <button type="button" class="am-off" @click="remove(a)">外す</button>
            </div>
            <div v-if="editing === a.id" class="am-scopes">
              <p class="am-note">読むことは常に許します。印を外すとすぐ使えなくなり、付けるとつなぎ直さずに使えます。</p>
              <label v-for="s in EDITABLE" :key="s"><input v-model="picked" type="checkbox" :value="s" /> {{ SCOPE_LABEL[s] }}</label>
              <button type="button" class="am-copy" :disabled="saving" @click="saveScopes(a)">{{ saving ? '保存しています…' : '保存する' }}</button>
            </div>
          </template>
        </template>
        <p v-if="error" class="am-err" role="alert">{{ error }}</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.am { position: fixed; inset: 0; z-index: 45; display: flex; flex-direction: column; background: var(--bg, #edf5f7); }
.am-h { flex: none; display: flex; align-items: center; gap: 8px; padding: calc(12px + env(safe-area-inset-top, 0px)) 14px 10px; background: #fff; border-bottom: 1px solid #d6e6ea; }
.am-back, .am-sp { width: 64px; }
.am-back { text-align: left; border: none; background: none; color: var(--primary, #2f3130); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; padding: 4px 2px; }
.am-h b { flex: 1; text-align: center; font-size: 16px; font-weight: 800; color: #12303a; }
.am-body { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 12px calc(24px + env(safe-area-inset-bottom, 0px)); display: grid; gap: 12px; align-content: start; }
.am-hero { border-radius: 16px; padding: 18px 16px; color: #fff; background: #2f3130; box-shadow: 0 6px 14px rgba(47,49,48,.3); }
.am-hero h2 { margin: 0 0 6px; font-size: 18px; font-weight: 800; }
.am-hero p { margin: 0; font-size: 13.5px; line-height: 1.6; opacity: .92; }
.am-ex { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 6px; }
.am-ex li { font-size: 13px; padding: 7px 10px; border-radius: 10px; background: rgba(255,255,255,.14); }
.am-card { border-radius: 14px; padding: 14px; background: #fff; border: 1px solid #d6e6ea; }
.am-card h3 { margin: 0 0 8px; font-size: 15px; font-weight: 800; color: #12303a; }
.am-steps { margin: 0; padding-left: 20px; display: grid; gap: 6px; font-size: 13.5px; line-height: 1.5; color: #23414a; }
.am-url { display: flex; align-items: center; gap: 8px; margin: 8px 0; padding: 8px 10px; border-radius: 10px; background: #eef4f6; }
.am-url code { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 13px; color: #12303a; }
.am-copy { flex: none; min-height: 36px; padding: 0 12px; border: none; border-radius: 10px; background: var(--accent); color: var(--on-accent); font: inherit; font-size: 13px; font-weight: 800; cursor: pointer; }
.am-note { margin: 8px 0 0; font-size: 12.5px; color: #4c6a72; line-height: 1.5; }
.am-row { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-top: 1px solid #e4eef1; }
.am-tx { flex: 1; min-width: 0; display: grid; padding: 0; border: 0; background: none; font: inherit; text-align: left; cursor: pointer; }
.am-tx b { font-size: 15px; color: #12303a; }
.am-tx small { font-size: 12px; color: #4c6a72; }
.am-off { flex: none; min-height: 36px; padding: 0 12px; border: 1.5px solid #fecaca; border-radius: 10px; background: #fff; color: #b91c1c; font: inherit; font-size: 13px; font-weight: 800; cursor: pointer; }
.am-err { margin: 8px 0 0; font-size: 13px; color: #b91c1c; }
.am-edit { flex: none; min-height: 36px; padding: 0 12px; border: 1px solid #d6d7d6; border-radius: 10px; background: #fff; color: var(--primary, #2f3130); font: inherit; font-size: 13px; font-weight: 800; cursor: pointer; }
.am-scopes { display: grid; gap: 8px; padding: 10px 4px 12px; border-bottom: 1px solid #e3eef1; }
.am-scopes label { display: flex; align-items: center; gap: 8px; font-size: 14px; }
</style>
