<script setup lang="ts">
// 振り分け画面の品目プール: 検索・絞り込み・一覧（ジャンルの見出しと品目の行）。
// 行はタップで入れる・外す、左スワイプで非表示、長押しで分類先を選ぶ。REF-001 で AxisAssignFocus から分けた。
// 絞り込みは composables/useAxisPoolFilter.ts、行の操作は useAxisRowActions.ts。
import LineIcon from './LineIcon.vue'
import { ref } from 'vue'
import { REVEAL_AT } from '../composables/useRowHideSwipe.js'
import type { useAxisPoolFilter } from '../composables/useAxisPoolFilter.js'
import type { AxisRowActions } from '../composables/useAxisRowActions.js'

const props = defineProps<{
  pool: ReturnType<typeof useAxisPoolFilter>
  rows: AxisRowActions
  hiddenSet: Set<string>
  itemGroups: (item: string) => string[]
  isMore: (item: string) => boolean
  /** ホイールの中央の分類先 */
  target: string
  isRoute: boolean
  /** 導線: 場所の中の順番（1から） */
  placeNo: Map<string, number>
  movedMarks: Record<string, 'up' | 'down'>
  /** 入れた直後に弾ませる品目 */
  flashItem: string
  /** シートの「確認」で光らせる品目 */
  locateName: string
}>()
const emit = defineEmits<{ 'toggle-more': [item: string], 'list-down': [], 'list-commit': [] }>()
const {
  search, searchEl, clearSearch,
  unassignedOnly, usedOnly, neverUsedOnly, newOnly, hiddenOnly,
  toggleUsedOnly, toggleNeverUsedOnly, toggleNewOnly, toggleHiddenOnly,
  hasUsage, lastSnapItems, isNew, isUnmeasured, filterNote, poolItems, openCat, toggleCat, listRows,
} = props.pool
const { toggle, onRowDown, onRowMove, onRowUp, onRowCancel, onRowContextMenu, onRowKeydown, onListScroll } = props.rows
const { swipeItem, swipeDx, swipeDragging, swipeFull, swipeActionW, swipeActionColor, openHideDialog } = props.rows.swipe
const { pressing } = props.rows.pick

// シートの「確認」: 一覧のどこにあるかへ寄せる
const listEl = ref<HTMLElement | null>(null)
function scrollToItem(item: string): void {
  const sc = listEl.value
  if (!sc) return
  for (const el of sc.querySelectorAll('[data-item]')) {
    if (el.getAttribute('data-item') === item) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); break }
  }
}
defineExpose({ scrollToItem })
</script>

<template>
<!-- 品目プール -->
<div class="af-tools">
  <div class="af-search-wrap">
    <input ref="searchEl" v-model="search" class="af-search" type="text" placeholder="品目を検索" />
    <button v-if="search" class="af-search-x" aria-label="検索文字を消す" @click="clearSearch"><LineIcon name="close" /></button>
  </div>
  <button :class="['af-chip-btn', { on: unassignedOnly }]" @click="unassignedOnly = !unassignedOnly">まだ分けていない品目だけ</button>
</div>
<!-- 互いに排他の「〜のみ」は1段に並べる（折り返すと段の高さが変わり、一覧が上下に動く） -->
<div v-if="hasUsage || lastSnapItems || hiddenSet.size || hiddenOnly" class="af-only-row">
  <button v-if="hasUsage" :class="['af-chip-btn', { on: usedOnly }]" @click="toggleUsedOnly">前回入力のみ</button>
  <button v-if="hasUsage" :class="['af-chip-btn', { on: neverUsedOnly }]" @click="toggleNeverUsedOnly">未計測のみ</button>
  <button v-if="lastSnapItems" :class="['af-chip-btn', { on: newOnly }]" @click="toggleNewOnly">新規のみ</button>
  <button v-if="hiddenSet.size || hiddenOnly" :class="['af-chip-btn', { on: hiddenOnly }]" @click="toggleHiddenOnly">非表示のみ</button>
</div>

<!-- 絞り込みの意味は、押したときにその場で言う。チップの短い言葉だけでは
     「何が未計測なのか」「いつと比べた新規なのか」が読めない -->
<p v-if="filterNote" class="af-filter-note">{{ filterNote }}</p>

<!-- 長押し・左スワイプの導線。どちらも見えない操作なので、一度使うまでは出しておく -->

<div
  ref="listEl" class="af-list"
  @pointerdown="emit('list-down')" @click="emit('list-commit')" @scroll.passive="onListScroll"
  @selectstart.prevent
  @dragstart.prevent
>
  <!-- ジャンルがあればアコーディオン（見出しと開いたジャンルの行を1列に）、無ければフラット -->
  <template v-for="{ head, count, item } in listRows" :key="head !== undefined ? `h:${head}` : `i:${item}`">
    <button v-if="head !== undefined" class="af-cat-head" @click="toggleCat(head)">
      <span class="af-cat-arrow"><LineIcon :name="openCat[head] ? 'down' : 'right'" /></span>
      <span class="af-cat-name">{{ head }}</span>
      <span class="af-cat-count">{{ count }}</span>
    </button>
    <div
      v-else :data-item="item"
      :class="['af-item', { in: itemGroups(item).includes(target), pop: flashItem === item, locate: locateName === item, 'swipe-dragging': swipeDragging && swipeItem === item, pressing: pressing === item }]"
      :style="swipeItem === item ? { transform: `translateX(${swipeDx}px)` } : null"
      role="button" tabindex="0"
      @click="toggle(item)" @keydown="onRowKeydown($event, item)"
      @contextmenu="onRowContextMenu($event, item)"
      @touchstart.passive="onRowDown($event, item)"
      @touchmove.passive="onRowMove"
      @touchend="onRowUp($event)"
      @touchcancel="onRowCancel()"
    >
      <span :class="['af-check', { no: isRoute && itemGroups(item).includes(target) }]"><template v-if="isRoute && itemGroups(item).includes(target)">{{ placeNo.get(item) }}</template><LineIcon v-else :name="itemGroups(item).includes(target) ? 'check' : 'plus'" /></span>
      <span class="af-item-name">{{ item }}</span>
      <span v-if="movedMarks[item]" :class="['af-item-moved', movedMarks[item]]"><LineIcon :name="movedMarks[item] === 'up' ? 'arrow-up' : 'arrow-down'" /> {{ movedMarks[item] === 'up' ? '前へ' : '後へ' }}</span>
      <span v-if="isNew(item)" class="af-item-new">新規</span>
      <span v-else-if="isUnmeasured(item)" class="af-item-unused"><i>直近3回</i>未計測</span>
      <span v-if="itemGroups(item).length" class="af-item-tags">
        <span v-for="g in itemGroups(item)" :key="g" class="af-item-tag" :class="{ cur: g === target }">{{ g }}</span>
      </span>
      <button
        v-if="isRoute && itemGroups(item).length" type="button" :class="['af-more-pill', { more: isMore(item) }]"
        :aria-pressed="isMore(item)" :aria-label="isMore(item) ? `${item}：まだ他の場所にもある。押すと済み` : `${item}：済み。押すと、まだ他の場所にもある`"
        @click.stop="emit('toggle-more', item)" @pointerdown.stop @touchstart.stop
      ><LineIcon v-if="!isMore(item)" name="check" /> {{ isMore(item) ? 'まだ' : '済み' }}</button>
      <button
        v-if="swipeItem === item && -swipeDx >= REVEAL_AT"
        :class="['af-row-action', { full: swipeFull }]"
        :style="{ transform: `translateX(${-swipeDx}px)`, width: swipeActionW + 'px', background: swipeActionColor }"
        @click.stop="openHideDialog(item)"
      >{{ hiddenOnly ? (swipeFull ? '離すと表示' : '表示に戻す') : (swipeFull ? '離すと非表示' : '非表示') }}</button>
    </div>
  </template>
  <div v-if="poolItems.length === 0" class="af-empty">
    {{ unassignedOnly ? 'まだ分けていない品目はありません'
     : neverUsedOnly ? '直近3回とも数えていない品目はありません'
     : newOnly ? '前回の棚卸のあとに増えた品目はありません'
     : hiddenOnly ? '非表示の品目はありません'
     : '該当する品目がありません。' }}
  </div>
</div>
</template>

<style scoped>
.af.route .af-item.in { background: #eff3fa; }
.af-search { user-select: text; -webkit-user-select: text; -webkit-touch-callout: default; }
.af-empty { padding: 24px 16px; color: #587076; font-size: 13px; text-align: center; line-height: 1.6; }
.af-item-moved { flex-shrink: 0; margin-left: 6px; font-size: 10.5px; font-weight: 900; padding: 1px 6px; border-radius: 999px; background: #fef3c7; color: #b45309; }
/* ── 品目プール ─────────────────────────────────────────────── */
.af-tools { display: flex; gap: 8px; padding: 8px 14px; flex-shrink: 0; }
.af-only-row { display: flex; gap: 6px; padding: 0 14px 8px; flex-shrink: 0; }
.af-only-row .af-chip-btn { flex: 1 1 0; min-width: 0; min-height: 36px; padding: 0 2px; font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; letter-spacing: -0.02em; }
.af-search-wrap { position: relative; flex: 1; min-width: 120px; display: flex; }
.af-search { flex: 1; min-width: 0; border: 1px solid #d6e6ea; border-radius: 10px; padding: 10px 38px 10px 12px; font-size: 15px; }
/* 文字が入っているときだけ ✕ を出す（入力中に幅が動かないよう場所は常に取る）*/
.af-search-x {
  position: absolute; right: 4px; top: 50%; transform: translateY(-50%);
  width: 30px; height: 30px; display: flex; align-items: center; justify-content: center;
  border: none; background: #edf5f7; color: #4c6a72; border-radius: 50%;
  font-size: 11px; cursor: pointer; -webkit-tap-highlight-color: transparent;
}
.af-search-x:active { background: #d6e6ea; }
.af-chip-btn { border: 1px solid #d6e6ea; background: #fff; color: #4c6a72; border-radius: 10px; font-size: 12px; font-weight: 700; padding: 0 12px; cursor: pointer; }
.af-chip-btn.on { background: #fffbeb; color: #b45309; border-color: #fde68a; }
/* 行を左へ引くので overflow-x は塞ぐ（引いた分だけ横スクロールが生えるのを防ぐ）。
   横ジェスチャは touch-action で最初からこちらが引き取る。宣言しないと Android Chrome が
   同じ指の動きを「進む・戻る」のエッジ操作としても処理し、履歴を横取りする。
   このアプリは戻るを履歴の受け皿で捕まえているので、横取りされると受け皿が消える。 */
/* 行だけに user-select: none を置いても、Android Chrome は長押しで「近くの選べる文字」
   （ジャンルの見出しなど）を探して選択を始める。面ごと選ばせない。
   検索欄は .af-tools 側にあるのでここには含まれない。 */
.af-list { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 6px 14px 24px; -webkit-overflow-scrolling: touch; touch-action: pan-y; overscroll-behavior-x: contain; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.af-cat-head { width: 100%; display: flex; align-items: center; gap: 8px; background: #edf5f7; border: none; border-radius: 8px; padding: 9px 12px; margin: 6px 0 4px; cursor: pointer; }
.af-cat-arrow { color: #587076; font-size: 11px; }
.af-cat-name { font-size: 13px; font-weight: 800; color: #3d5a62; }
.af-cat-count { margin-left: auto; font-size: 12px; font-weight: 700; color: #587076; }
.af-item {
  width: 100%; box-sizing: border-box; display: flex; align-items: center; gap: 10px;
  background: #fff; border: 1px solid #edf5f7; border-radius: 12px;
  padding: 9px 8px 9px 14px; margin-bottom: 8px; cursor: pointer; text-align: left;
  position: relative;
  transition: transform 0.22s cubic-bezier(0.22,0.61,0.36,1), background 0.12s, box-shadow 0.12s;
  -webkit-tap-highlight-color: transparent;
  /* 長押しで iOS の選択・コールアウトが割り込むと、そのままジェスチャを持って行かれる */
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
}
/* 長押しの判定中。待ち時間そのものは消せないので、掴めていることを先に見せる。
   transform は横スワイプの追従が使っているので触らない。 */
.af-item.pressing { background: #f3f4f3; box-shadow: inset 0 0 0 2px #c7d2fe; }
.af-item.swipe-dragging { transition: none; }
.af-item:focus-visible { outline: 2px solid var(--primary, #2f3130); outline-offset: 2px; }
.af-item.in { background: #f3f4f3; border-color: var(--primary-border, #c5c9c7); }
.af-item.pop { animation: af-pop 0.35s ease; }
@keyframes af-pop { 0% { transform: scale(1); } 40% { transform: scale(1.03); background: #e3e5e4; } 100% { transform: scale(1); } }
.af-item.locate { animation: af-locate 1.6s ease-out; }
@keyframes af-locate {
  0%   { box-shadow: 0 0 0 0 rgba(47,49,48, 0); }
  18%  { box-shadow: 0 0 16px 4px rgba(47,49,48, 0.55); border-color: var(--primary, #2f3130); }
  100% { box-shadow: 0 0 0 0 rgba(47,49,48, 0); }
}
.af-check { width: 28px; height: 28px; flex-shrink: 0; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 16px; font-weight: 800; color: #bfd6dc; border: 1.5px solid #d6e6ea; }
.af-item.in .af-check { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
.af-item-name { flex: 1; min-width: 0; font-size: 15px; font-weight: 600; color: #12303a; }
/* 数えていない理由は2つ。色で役割を分ける（新規＝これから／未計測＝ずっと無い）。
   窓（直近3回）を添えるのは、何と比べた話なのかがバッジだけでは読めないため */
.af-item-unused { flex-shrink: 0; font-size: 10px; font-weight: 800; color: #b45309; background: #fffbeb; border: 1px solid #fde68a; border-radius: 6px; padding: 2px 6px; }
.af-item-unused i { font-style: normal; font-weight: 700; opacity: .72; margin-right: 3px; }
.af-item-new { flex-shrink: 0; font-size: 10px; font-weight: 800; color: #1f2120; background: #f3f4f3; border: 1px solid #c5c9c7; border-radius: 6px; padding: 2px 6px; }
.af-filter-note { margin: -2px 14px 6px; font-size: 11px; line-height: 1.5; color: #4c6a72; }
.af-item-tags { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; max-width: 34%; }
.af-item-tag { font-size: 10px; font-weight: 700; color: #4c6a72; background: #edf5f7; border-radius: 6px; padding: 2px 7px; }
.af-item-tag.cur { color: var(--on-accent); background: var(--accent); }
/* 左スワイプで現れる非表示アクション。色は引いた量に応じて灰→赤へ寄る */
.af-row-action {
  position: absolute; top: 0; bottom: 0; right: 0; width: 96px;
  border: none; background: #4c6a72; color: #fff;
  font-size: 13px; font-weight: 800; letter-spacing: 0.04em;
  border-radius: 12px; cursor: pointer; z-index: 3;
  -webkit-tap-highlight-color: transparent; transition: background-color 0.18s linear;
}
.af-item.swipe-dragging .af-row-action { transition: none; }
.af-row-action:active { filter: brightness(0.85); }
.af-row-action.full { box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.4); }
.af-check.no { font-size: 12px; font-weight: 900; }
.af-more-pill { flex-shrink: 0; margin-left: 6px; min-width: 64px; min-height: 34px; border-radius: 999px; border: 1.5px solid #86efac; background: #f0fdf4; color: #15803d; font-size: 12px; font-weight: 900; cursor: pointer; padding: 0 10px; }
.af-more-pill.more { border-color: #fcd34d; background: #fffbeb; color: #b45309; }

@media (prefers-reduced-motion: reduce) {
  .af-item { transition: none; }
  .af-item.pop, .af-item.locate { animation: none; }
}
</style>
