<script setup lang="ts">
// 分類先の一括編集（⚙）: 追加・名前の変更・削除・並べ替え（カードを長押し → 上下へ運ぶ）。
// REF-001 で AxisAssignFocus から分けた。処理は composables/useAxisGroupEdit.ts。
import LineIcon from './LineIcon.vue'
import type { useAxisGroupEdit } from '../composables/useAxisGroupEdit.js'

const props = defineProps<{
  edit: ReturnType<typeof useAxisGroupEdit>
  groups: string[]
  groupCount: Record<string, number>
  /** 画面の言葉（分類先／場所） */
  word: string
}>()
const emit = defineEmits<{ 'open-assigned': [group: string] }>()
const {
  editOpen, editEl, editDoneEl, editListEl, groupDrag, closeEdit, trapEditFocus, openRename, askDelete, openAdd,
} = props.edit
</script>

<template>
  <div
    ref="editEl" class="af-edit" :class="{ on: editOpen }"
    role="dialog" aria-modal="true" aria-label="分類先の管理"
    :aria-hidden="editOpen ? 'false' : 'true'" :inert="!editOpen || undefined"
    @keydown="trapEditFocus"
  >
    <header class="af-edit-head">
      <div>
        <div class="af-edit-title">{{ word }}の管理</div>
        <div class="af-edit-sub">{{ groups.length }}件 ・ カードを長押しして並べ替え</div>
      </div>
      <button ref="editDoneEl" class="af-edit-done" @click="closeEdit">完了</button>
    </header>
    <div ref="editListEl" class="af-edit-list"
         @pointerdown="groupDrag.onDown" @pointermove="groupDrag.onMove"
         @pointerup="groupDrag.onUp" @pointercancel="groupDrag.onUp"
         @lostpointercapture="groupDrag.onUp"
         @touchmove="groupDrag.onTouchMove"
         @contextmenu.prevent>
      <div v-for="g in groups" :key="g" :data-group="g" class="af-erow" @dragstart.prevent>
        <button
          type="button" class="af-ehandle" draggable="false"
          :aria-label="`${g} を並べ替え。現在 ${groups.indexOf(g) + 1} 番目。上下矢印キーで移動`"
          @keydown="groupDrag.onKeydown($event, g)"
        ><LineIcon name="grip" /></button>
        <span class="af-ename">{{ g }}</span>
        <button
          type="button" class="af-ecount"
          :aria-label="`${g} の分けた品目 ${groupCount[g] || 0}件を見る`"
          @click="emit('open-assigned', g)"
        >{{ groupCount[g] || 0 }}</button>
        <button class="af-ebtn" :aria-label="`${g} の名前を変える`" @click="openRename(g)"><LineIcon name="pencil" tone /></button>
        <button class="af-ebtn del" :aria-label="`${g} を削除`" @click="askDelete(g)"><LineIcon name="trash" /></button>
      </div>
    </div>
    <div class="af-edit-foot">
      <button class="af-edit-add" @click="openAdd()"><LineIcon name="plus" /> {{ word }}を追加</button>
    </div>
  </div>
</template>

<style scoped>
.af-edit {
  position: fixed; inset: 0; z-index: 65; background: #f6fafb;
  display: flex; flex-direction: column;
  transform: translateY(100%); transition: transform 0.3s cubic-bezier(0.22,0.61,0.36,1);
  /* つまみを長押しすると、ブラウザは文字選択のジェスチャを始める。選択が始まると
     そのジェスチャがポインタを奪い、pointercancel / lostpointercapture が飛んで
     掴んだ瞬間にドラッグが外れる。選択ハンドルやコールアウトも出る。
     並べ替えの面に読ませたい文字はあっても、選ばせたい文字は無いので面ごと止める。 */
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
}
/* 名前の変更だけは打てる必要がある */
.af-edit input { user-select: text; -webkit-user-select: text; }
.af-edit.on { transform: translateY(0); }
.af-edit-head { flex-shrink: 0; display: flex; align-items: center; gap: 10px; padding: 14px 14px 12px; background: #fff; border-bottom: 1px solid #d6e6ea; }
.af-edit-title { font-size: 16px; font-weight: 800; color: #12303a; }
.af-edit-sub { font-size: 11px; color: #587076; font-weight: 700; }
.af-edit-done { margin-left: auto; border: none; background: var(--accent); color: var(--on-accent); border-radius: 10px; font-size: 14px; font-weight: 800; padding: 9px 18px; cursor: pointer; }
.af-edit-list { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 10px 14px 8px; }
.af-erow {
  display: flex; align-items: center; gap: 8px;
  background: #fff; border: 1.5px solid #d6e6ea; border-radius: 12px;
  padding: 8px 10px 8px 4px; margin-bottom: 8px;
  transition: box-shadow 0.16s, opacity 0.16s, background 0.16s, border-color 0.16s;
  cursor: grab;
}
.af-erow.drag { cursor: grabbing; }
.af-erow.drag { box-shadow: 0 12px 28px rgba(15,23,42,0.22); border-color: var(--primary, #2f3130); position: relative; z-index: 5; }
.af-edit-list.dragging .af-erow:not(.drag) { opacity: 0.55; }
/* つまみは「掴める場所」の目印とキーボード操作の受け口。指の掴みはカード全体が受けるので、
   ここで touch-action を奪わない（待っている間はブラウザに普通にスクロールさせる）。 */
.af-ehandle { flex-shrink: 0; width: 44px; height: 44px; padding: 0; border: 0; background: transparent; display: flex; align-items: center; justify-content: center; color: #587076; font-size: 17px; letter-spacing: -2px; cursor: grab; -webkit-tap-highlight-color: transparent; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-user-drag: none; }
.af-ehandle:focus-visible { outline: 3px solid var(--primary-border, #c5c9c7); outline-offset: -3px; border-radius: 9px; }
.af-erow.drag .af-ehandle { cursor: grabbing; color: var(--primary, #2f3130); }
/* 掴むまでの間。まだ動かないことと、待てば掴めることを同時に見せる */
.af-erow.holding { border-color: var(--primary-border, #c5c9c7); background: #f8fbff; }
.af-erow.holding .af-ehandle { color: var(--primary, #2f3130); }
.af-ename { flex: 1; min-width: 0; font-size: 15px; font-weight: 700; color: #12303a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.af-ecount { flex-shrink: 0; min-width: 44px; min-height: 34px; text-align: center; font-size: 13px; font-weight: 800; color: var(--primary, #2f3130); background: var(--primary-weak, #f3f4f3); border: 1px solid var(--primary-border, #c5c9c7); border-radius: 12px; padding: 5px 8px; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.af-ecount:active { background: #e3e5e4; }
.af-ebtn { flex-shrink: 0; width: 44px; height: 44px; border-radius: 9px; border: 1px solid #d6e6ea; background: #fff; color: #4c6a72; font-size: 14px; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.af-ebtn.del { border-color: #fecaca; color: #dc2626; }
.af-edit-foot { flex-shrink: 0; padding: 10px 14px calc(14px + env(safe-area-inset-bottom)); background: #fff; border-top: 1px solid #d6e6ea; }
.af-edit-add { width: 100%; border: 1.5px dashed var(--primary-border, #c5c9c7); background: #fff; color: var(--primary, #2f3130); border-radius: 12px; font-size: 14px; font-weight: 800; padding: 13px; cursor: pointer; }
@media (prefers-reduced-motion: reduce) {
  .af-edit { transition: none; }
}
</style>
