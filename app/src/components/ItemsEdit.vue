<script setup lang="ts">
/** チェック表の項目を書く・直す・消す・並べ替える（⋮⋮ を長押し・上下キー）。チェック表そのもの（ChecklistEditSheet）と業務の登録（WorkItemsPick）で同じもの。書く欄は上に置き、項目が増えても動かさない */
import { nextTick, onUnmounted, ref } from 'vue'
import LineIcon from './LineIcon.vue'
import { newItemId, CL_ITEM_MAX, CL_ITEMS_MAX } from '../composables/useChecklists.js'
import { useListDragReorder } from '../composables/useListDragReorder.js'

interface Item { id: string, text: string }
const items = defineModel<Item[]>({ required: true })
const { word = '項目' } = defineProps<{ word?: string, hide?: boolean }>()   // 欄に出す呼び名（業務の登録では「サブタスク」）。hide: 並びの場所に、代わりのもの（slot）を出している
const draft = ref(''), root = ref<HTMLElement | null>(null)
function add() {
  const text = draft.value.trim().slice(0, CL_ITEM_MAX)
  if (!text || items.value.length >= CL_ITEMS_MAX) return
  items.value = [...items.value, { id: newItemId(), text }]
  draft.value = ''
  void nextTick(() => root.value?.lastElementChild?.scrollIntoView?.({ block: 'nearest' }))   // 足した行を見せる（書く欄は上に残る）
}
const drop = (id: string) => { items.value = items.value.filter(x => x.id !== id) }
/** 書き直し。空にしたら消す */
function fix(it: Item, e: Event) {
  const text = e.target instanceof HTMLInputElement ? e.target.value.trim() : it.text
  if (!text) drop(it.id)
  else if (text !== it.text) items.value = items.value.map(x => (x.id === it.id ? { ...x, text } : x))
}
const drag = useListDragReorder({
  listEl: root, rowSelector: '.ie-r', keyAttr: 'id', currentOrder: () => items.value.map(x => x.id),
  commitOrder: ids => { items.value = ids.flatMap(id => items.value.find(x => x.id === id) ?? []) },
})
function down(e: PointerEvent) { if (e.target instanceof Element && e.target.closest('.ie-h')) drag.onDown(e) }
function blur(e: Event) { if (e.target instanceof HTMLElement) e.target.blur() }
onUnmounted(() => drag.cleanup())
/** add: 書きかけの項目も入れる（保存の直前に呼ぶ） */
defineExpose({ add, draft })
</script>

<template>
  <div class="ie">
    <div class="ie-a">
      <input v-model="draft" type="text" :maxlength="CL_ITEM_MAX" :aria-label="`${word}を書く`" :placeholder="`${word}を書く`" autocomplete="off" enterkeyhint="done" @keydown.enter="e => { if (!e.isComposing) { e.preventDefault(); add() } }" />
      <button type="button" :disabled="!draft.trim() || items.length >= CL_ITEMS_MAX" @click="add">追加</button>
    </div>
    <slot />
    <ol v-if="items.length && !hide" ref="root" @pointerdown="down" @pointermove="drag.onMove" @pointerup="drag.onUp" @pointercancel="drag.onUp" @lostpointercapture="drag.onUp" @touchmove="drag.onTouchMove">
      <li v-for="(it, i) in items" :key="it.id" :data-id="it.id" class="ie-r">
        <button v-if="items.length > 1" type="button" class="ie-h" :aria-label="`${it.text} を運ぶ。現在 ${i + 1} 番目。上下矢印キーで移動`" @keydown="drag.onKeydown($event, it.id)"><LineIcon name="grip" size="18" /></button>
        <input :value="it.text" type="text" :maxlength="CL_ITEM_MAX" :aria-label="`${word}${i + 1}`" @change="fix(it, $event)" @keydown.enter.prevent="blur" />
        <button type="button" :aria-label="`${it.text}を消す`" @click="drop(it.id)"><LineIcon name="close" size="17" /></button>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.ie { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; min-width: 0; }
ol { list-style: none; margin: 0; padding: 0; }
li { display: flex; align-items: center; min-height: 46px; border-bottom: 1px solid #bccdd4; }
li.holding { box-shadow: inset 0 0 0 1.5px var(--accent); border-radius: 10px; }
li.drag { position: relative; z-index: 2; background: #fff; border-radius: 10px; box-shadow: 0 8px 20px rgba(6,34,43,.18); }
button { flex: none; display: grid; place-items: center; width: 44px; min-height: 44px; border: 0; background: none; color: #3f5a62; font: inherit; cursor: pointer; }
.ie-h { width: 34px; cursor: grab; touch-action: none; }
input { flex: 1; min-width: 0; min-height: 44px; box-sizing: border-box; padding: 0 6px; border: 0; background: none; color: var(--text); font: inherit; font-size: 16px; font-weight: 700; }
li input:focus { outline: 2px solid var(--accent); border-radius: 8px; }
.ie-a { position: sticky; top: -10px; z-index: 1; display: flex; gap: 8px; padding: 2px 0; background: var(--bg); }
.ie-a input { min-height: 48px; padding: 0 12px; border: 1.5px solid #7f9aa3; border-radius: 12px; background: #fff; font-weight: 600; }
.ie-a button { width: 64px; border-radius: 12px; background: var(--accent); color: var(--on-accent); font-size: 15px; font-weight: 700; }
.ie-a button:disabled { background: #7c8d94; cursor: default; }
</style>
