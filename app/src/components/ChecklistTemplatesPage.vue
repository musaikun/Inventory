<script setup lang="ts">
/**
 * 登録の途中で、チェック表・お気に入りを選ぶ（User決定 2026-11-07）。一覧で見る・直すのは業務管理と TemplateDetailPage。
 * - チェック表を押すと中身が開き、「このチェック表で業務を追加」→ 追加の画面にこの項目を付けて開く。ここで新しく作ることもできる
 * - お気に入り（業務ごとのひな形）は、押すとその中身で追加の画面へ
 */
import { useEscapeKey } from '../composables/useEscapeKey.js'
import LineIcon from './LineIcon.vue'
import ChecklistEditSheet from './ChecklistEditSheet.vue'
import { ref, onMounted } from 'vue'
import { checklistTemplates, canAddTemplate, templateSummary, pullTemplates, KIND_ICON, type TaskTemplate } from '../composables/useTemplates.js'
import { favorites } from '../composables/workLinks.js'

const emit = defineEmits<{
  close: []
  'use-checklist': [template: TaskTemplate]
  'use-template': [template: TaskTemplate]
}>()
onMounted(() => { pullTemplates() })
// 開いている1枚（t が null なら新しく作る）
const edit = ref<{ t: TaskTemplate | null } | null>(null)
useEscapeKey(() => emit('close'))
</script>

<template>
  <Teleport to="body">
    <div class="ct pt-page" role="dialog" aria-label="チェック表">
      <header class="ct-h">
        <button type="button" class="ct-back" aria-label="もどる" @click="emit('close')"><LineIcon name="left" /></button>
        <h2>チェック表</h2>
      </header>
      <div class="ct-list">
        <p v-if="!checklistTemplates.length && !favorites.length" class="ct-empty">まだありません</p>
        <button v-for="t in checklistTemplates" :key="t.id" type="button" class="ct-card" @click="edit = { t }">
          <span class="ct-t"><b>{{ t.name }}</b><small>{{ t.data?.items?.length ?? 0 }}項目</small></span>
          <span class="ct-p">{{ (t.data?.items ?? []).map(x => x.text).join('・') }}</span>
        </button>
        <template v-if="favorites.length">
          <span class="ct-sec"><LineIcon name="star" tone /> お気に入り</span>
          <button v-for="t in favorites" :key="t.id" type="button" class="ct-card fav" @click="emit('use-template', t)">
            <span class="ct-t"><b><LineIcon :name="KIND_ICON[t.kind] ?? ''" size="1em" tone /> {{ t.name }}</b></span>
            <span class="ct-p">{{ templateSummary(t) }}</span>
          </button>
        </template>
      </div>
      <button v-if="canAddTemplate" type="button" class="ct-fab" @click="edit = { t: null }"><LineIcon name="plus" /> チェック表を作る</button>
    </div>
    <ChecklistEditSheet v-if="edit" :template="edit.t" use-label="このチェック表で業務を追加" @close="edit = null" @use="t => { edit = null; emit('use-checklist', t) }" />
  </Teleport>
</template>

<style scoped>
.ct { position: fixed; inset: 0; z-index: 122; display: flex; flex-direction: column; background: var(--surface, #fff); max-width: 600px; margin: 0 auto; }
.ct-h { display: flex; align-items: center; gap: 10px; padding: 12px; background: var(--surface, #fff); border-bottom: 1px solid #e3ecef; }
.ct-h h2 { margin: 0; font-size: 19px; }
.ct-back { width: 40px; height: 40px; border: none; border-radius: 12px; background: #eef4f6; font: inherit; font-size: 22px; font-weight: 800; color: var(--text); cursor: pointer; }
.ct-list { flex: 1; overflow-y: auto; padding: 0 16px 100px; display: flex; flex-direction: column; }
.ct-empty { margin: 48px 0; text-align: center; font-weight: 800; color: var(--text-muted); }
/* カードにせず、線で区切る（User 2026-12-28） */
.ct-card { flex: none; display: flex; flex-direction: column; justify-content: center; gap: 3px; min-height: 60px; padding: 10px 0; border: none; border-bottom: 1px solid #dbe5e9; background: none; font: inherit; text-align: left; color: var(--text); cursor: pointer; }
.ct-t { display: flex; align-items: center; gap: 8px; }
.ct-t b { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 16px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px; }
.ct-t small { flex: none; font-size: 13px; font-weight: 500; color: #526570; }
.ct-p { font-size: 13px; font-weight: 500; color: #526570; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ct-sec { display: inline-flex; align-items: center; gap: 6px; padding: 22px 0 6px; border-bottom: 1px solid #dbe5e9; font-size: 13px; font-weight: 700; color: #526570; }
.ct-fab { position: absolute; right: 16px; bottom: calc(22px + env(safe-area-inset-bottom)); height: 52px; padding: 0 20px; border: none; border-radius: 999px; display: inline-flex; align-items: center; gap: 6px;
  background: var(--accent); color: var(--on-accent); font: inherit; font-size: 15px; font-weight: 900; cursor: pointer; box-shadow: 0 8px 20px rgba(47,49,48,.4); }
</style>
