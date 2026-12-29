<script setup lang="ts">
import { askConfirm, notify } from '../composables/askConfirm.js'
import LineIcon from './LineIcon.vue'
import { can, denyMessage } from '../composables/useAuth.js'
import { ref, computed } from 'vue'
import { useConfig } from '../composables/useConfig.js'
import { shopCode } from '../composables/useStore.js'

// embedded: ホームの「設定」タブに置くとき（以前の「管理」・User決定 2026-10-14）。
// 見出しと戻るを出さず、#extra（発注の設定・各種設定など）と #bottom（この端末・アカウントなど）を並べ、
// 品目の一括削除はいちばん下の小さな文字から開く（控えめに・User決定 2026-11-09）。
// 取り込む・書き出すはホームへ移した（DataPort.vue）
const props = defineProps({
  embedded: { type: Boolean, default: false },
  // 完了していない棚卸・発注（中断中＋取り戻せる破棄）の件数。一括削除で一緒に消える
  unfinishedCount: { type: Number, default: 0 },
})
const emit = defineEmits(['back', 'clear-master'])

const { itemCount, configSize } = useConfig()

// ── 一括削除（店舗コード入力ゲート）─────────────────────────────
const delOpen = ref(false)   // 開くまでは小さな文字の行だけ
const delCode = ref('')
const resetAssign = ref(false)   // 振り分け（品目→分類先の割り当て）の記憶も消すか
const canDelete = computed(() => !!shopCode.value && delCode.value.trim().toUpperCase() === shopCode.value)
async function onClear() {
  if (!can('item.purge')) { notify(denyMessage('item.purge')); return }
  if (!canDelete.value) return
  const note = resetAssign.value
    ? 'どこに分けたかの記憶も消します。'
    : '軸の名前・グループ定義・どこに分けたかの記憶は残り、同じ品目を再登録すれば割り当ては復活します。'
  const sessNote = props.unfinishedCount > 0
    ? `\n中断中・破棄した棚卸と発注（${props.unfinishedCount}件）も消え、元に戻せなくなります。`
    : ''
  if (!await askConfirm({ title: `登録済みの品目 ${itemCount.value} 件をすべて削除しますか？`, body: `${note}${sessNote}\nこの操作は取り消せません。`, ok: 'すべて削除する', danger: true })) return
  emit('clear-master', { resetAssignments: resetAssign.value })
  delCode.value = ''
  resetAssign.value = false
}
</script>

<template>
  <div :class="['mp', { embedded }]">
    <header v-if="!embedded" class="mp-header">
      <button class="mp-back" @click="emit('back')"><LineIcon name="left" /> 戻る</button>
      <span class="mp-title"><LineIcon name="folders" tone /> データ管理</span>
      <span class="mp-count">{{ itemCount }}件</span>
    </header>

    <div class="mp-scroll">
      <!-- 品目の情報が保存できる量に近い（CAP-001 段1） -->
      <p v-if="configSize.warn" class="mm-size-warn" role="status">
        品目の情報が保存できる量の{{ Math.min(configSize.percent, 100) }}%です。使わない品目を消すと減らせます
      </p>

      <!-- 設定タブの項目（発注の設定・各種設定など） -->
      <slot name="extra" />

      <!-- 設定タブの下のほう（この端末・アカウント・サポート・ログアウト） -->
      <slot name="bottom" />

      <!-- 一括削除（危険操作・店舗コードゲート）。いちばん下に小さな文字だけ置き、押すと開く（控えめに・User決定 2026-11-09） -->
      <template v-if="itemCount > 0 && can('item.purge')">
        <button v-if="!delOpen" type="button" class="mm-del-open" @click="delOpen = true">品目をすべて削除…</button>
        <div v-else class="mm-block danger">
          <div class="mm-block-head">
            <span class="mm-block-title danger">品目をすべて削除</span>
            <button type="button" class="mm-help-btn danger" aria-label="閉じる" @click="delOpen = false"><LineIcon name="close" /></button>
          </div>
          <div class="mm-block-sub">
            元に戻せません。中断中の棚卸と発注も消えます。<br>
            店舗コード <b>{{ shopCode || '（未取得）' }}</b> を入れてください。
          </div>
          <input v-model="delCode" class="mm-del-input" placeholder="店舗コード" autocapitalize="characters" />
          <label class="mm-del-reset"><input v-model="resetAssign" type="checkbox" />分類の割り当ても消す</label>
          <button class="mm-del-btn" :disabled="!canDelete" @click="onClear">全品目を削除</button>
        </div>
      </template>
    </div>

  </div>
</template>

<style scoped>
.mp { min-height: 100vh; background: #f6fafb; }
.mp.embedded { min-height: 0; padding-bottom: 12px; }
.mp-header {
  position: sticky; top: 0; z-index: 2;
  display: flex; align-items: center; gap: 10px;
  padding: 12px 14px; background: #fff; border-bottom: 1px solid #d6e6ea;
}
.mp-back { border: none; background: none; color: var(--primary, #2f3130); font-size: 14px; font-weight: 700; cursor: pointer; padding: 4px 2px; }
.mp-title { font-size: 16px; font-weight: 800; color: #12303a; }
.mp-count { margin-left: auto; font-size: 13px; font-weight: 800; color: var(--primary, #2f3130); }
.mm-size-warn { margin: 0 0 12px; padding: 10px 12px; border-radius: 10px; background: #fff6e5; border: 1px solid #f1d39a; color: #7a5410; font-size: 13px; line-height: 1.5; }
.mm-del-open { display: block; margin: 18px auto 4px; border: none; background: none; font: inherit; font-size: 12px; color: #9fb3ba; text-decoration: underline; cursor: pointer; padding: 8px; }

.mp-scroll { padding: 14px; max-width: 620px; margin: 0 auto; }

/* 同じ用途の行は1枚のカードにまとめ、区切り線だけで分ける */

.mm-help-btn {
  flex-shrink: 0;
  width: 22px; height: 22px;
  display: inline-flex; align-items: center; justify-content: center;
  margin-left: auto;
  border: 1px solid #bfd6dc; border-radius: 50%;
  background: #fff; color: #587076;
  font-size: 12px; font-weight: 800; line-height: 1;
  cursor: pointer;
}
.mm-help-btn.on { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
.mm-help-btn.danger.on { background: #dc2626; border-color: #dc2626; }

.mm-block { background: #fff; border: 1px solid #d6e6ea; border-radius: 12px; padding: 12px 14px; margin-bottom: 12px; }
.mm-block.danger { border-color: #fecaca; }
.mm-block-head { display: flex; align-items: center; gap: 8px; width: 100%; border: none; background: none; padding: 0; }

.mm-block-title { font-size: 14px; font-weight: 800; color: #1f3d45; }
.mm-block-title.danger { color: #dc2626; }

.mm-block-sub { font-size: 12px; color: #4c6a72; margin: 8px 0; line-height: 1.6; }

/* 取り込む / 書き出す の種類を選ぶシート */

@keyframes mm-pick-up { from { transform: translateY(100%); } to { transform: translateY(0); } }

/* ジャンルは名前も中身も編集できない。触れるものが無いことを、空白ではなく言葉で出す */

.mm-del-input { width: 100%; border: 1.5px solid #fecaca; border-radius: 8px; padding: 10px; font-size: 15px; letter-spacing: 0.1em; text-transform: uppercase; margin-bottom: 8px; }
.mm-del-reset { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #4c6a72; margin-bottom: 10px; cursor: pointer; }
.mm-del-reset input { width: 16px; height: 16px; }
.mm-del-btn { width: 100%; border: none; border-radius: 10px; padding: 11px; background: #dc2626; color: #fff; font-size: 14px; font-weight: 800; cursor: pointer; }
.mm-del-btn:disabled { background: #fca5a5; cursor: not-allowed; }
</style>
