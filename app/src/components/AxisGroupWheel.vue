<script setup lang="ts">
// 分類先ホイール（縦回転）と、右の ⚙（まとめて編集）・🗑（中央の分類先を消す）。
// 触った方へ面積を寄せる（回す＝広い／入れる＝帯）。REF-001 で AxisAssignFocus から分けた。
// 動きは composables/useGroupWheel.ts、編集は useAxisGroupEdit.ts。
import LineIcon from './LineIcon.vue'
import type { GroupWheel } from '../composables/useGroupWheel.js'
import type { useAxisGroupEdit } from '../composables/useAxisGroupEdit.js'

const props = defineProps<{
  wheel: GroupWheel
  edit: ReturnType<typeof useAxisGroupEdit>
  groups: string[]
  /** 画面の言葉（分類先／場所） */
  word: string
  reduceMotion: boolean
}>()
const {
  PANEL_MS, RADIUS, target, wheelAriaLabel, wheelCards, banded, wheelH,
  onWheelDown, onWheelMove, onWheelUp, onWheelCancel, onWheelClick, onWheelKeydown,
} = props.wheel
const { editTriggerEl, openEdit, askDelete } = props.edit
</script>

<template>
  <div
    class="af-wheel"
    :class="{ band: banded, reduced: reduceMotion }"
    :style="{
      height: wheelH + 'px',
      transitionDuration: reduceMotion ? '0ms' : PANEL_MS + 'ms',
      '--af-panel-ms': PANEL_MS + 'ms',
    }"
  >
    <div
      class="af-stage"
      role="group"
      :tabindex="groups.length > 1 ? 0 : -1"
      :aria-label="wheelAriaLabel"
      @pointerdown="onWheelDown"
      @pointermove="onWheelMove"
      @pointerup="onWheelUp"
      @pointercancel="onWheelCancel"
      @lostpointercapture="onWheelCancel"
      @click="onWheelClick"
      @keydown="onWheelKeydown"
      @selectstart.prevent
      @dragstart.prevent
    >
      <div class="af-stage-inner" :style="{ transform: `translateZ(${-RADIUS}px)` }">
        <!-- 円筒ごと半径ぶん奥へ下げる。下げないと中央のカードが手前に出て、
             遠近法で拡大され左右が見切れる -->
        <div
          v-for="c in wheelCards" :key="c.slot" :data-gidx="c.idx" :data-slot="c.slot" :data-group="c.name"
          class="af-gcard" :class="{ on: c.centre, add: c.add }" :style="c.style"
          :aria-hidden="c.centre ? undefined : 'true'"
        >
          <!-- 末尾の1枠。回した先に「次はここに足せる」が見えている -->
          <template v-if="c.add">
            <span class="af-gadd"><LineIcon name="plus" /> {{ word }}を追加</span>
          </template>
          <template v-else>
            <span class="af-gname">{{ c.name }}</span>
            <button
              class="af-gcount"
              :aria-label="c.centre ? `${c.name} の分けた品目を見る` : undefined"
              :tabindex="c.centre ? 0 : -1"
            >{{ c.count }}</button>
          </template>
        </div>
      </div>
      <div class="af-marker"></div>
      <div class="af-fade t"></div>
      <div class="af-fade b"></div>
    </div>
    <div
      class="af-rail"
      :aria-hidden="banded ? 'true' : 'false'" :inert="banded || undefined"
    >
      <button ref="editTriggerEl" class="af-rail-btn gear" :aria-label="`${word}をまとめて編集`" @click="openEdit"><LineIcon name="settings" tone /></button>
      <button class="af-rail-btn del" :aria-label="`この${word}を消す`" :disabled="!target" @click="askDelete(target)"><LineIcon name="trash" /></button>
    </div>
  </div>
</template>

<style scoped>
/* 末尾の「＋ 分類先を追加」の枠。破線にして「まだ空いている枠」と分かるようにする。
   0件のときはこの1枚だけが座る（空の円筒を見せない） */
.af-gcard.add { border-style: dashed; background: #f6fafb; justify-content: center; }
.af-gadd { font-size: 15px; font-weight: 800; color: var(--primary, #2f3130); }
/* ── 分類先ホイール ─────────────────────────────────────────────
   横スワイプの取り合いを避けるため、指のジェスチャは touch-action で最初から
   この要素が引き取る。宣言しないと Android Chrome が同じ指の動きを
   「進む・戻る」のエッジ操作としても処理し、履歴を横取りする。 */
.af-wheel {
  flex-shrink: 0; position: relative; background: #fff;
  border-bottom: 1px solid #d6e6ea; overflow: hidden;
  transition-property: height;
  transition-timing-function: cubic-bezier(0.4,0,0.2,1);
}
.af-wheel.reduced { transition-duration: 0ms !important; }
.af-stage {
  position: absolute; inset: 0 64px 0 0;
  perspective: 460px; overflow: hidden;
  touch-action: none; -webkit-tap-highlight-color: transparent;
  transition: right var(--af-panel-ms, 350ms) cubic-bezier(0.4,0,0.2,1);
}
.af-stage, .af-stage * {
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
}
.af-stage:focus-visible { outline: 3px solid var(--primary-border, #c5c9c7); outline-offset: -3px; }
.af-wheel.band .af-stage { right: 0; }
/* 円筒ごと半径ぶん奥へ下げる。下げないと中央のカードが translateZ で手前に来て、
   遠近法で拡大され左右が見切れる。下げると中央が z=0 ＝原寸になる。 */
.af-stage-inner { position: absolute; inset: 0; transform-style: preserve-3d; }
.af-gcard {
  position: absolute; left: 16px; right: 16px; top: 50%;
  height: 56px; margin-top: -28px;
  display: flex; align-items: center; gap: 10px; padding: 0 14px;
  background: #fff; border: 1.5px solid #d6e6ea; border-radius: 12px;
  will-change: transform, opacity; backface-visibility: hidden;
}
.af-gcard.on { border-color: var(--primary, #2f3130); background: var(--primary-weak, #f3f4f3); box-shadow: 0 6px 18px rgba(47,49,48,0.18); }
.af-gname { flex: 1; min-width: 0; font-size: 15px; font-weight: 800; color: #12303a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.af-gcount {
  position: relative;
  flex-shrink: 0; min-width: 48px; min-height: 32px; border: none;
  background: #edf5f7; color: #4c6a72; border-radius: 14px; padding: 2px 12px;
  font-size: 14px; font-weight: 800; -webkit-tap-highlight-color: transparent;
}
/* 見た目は丸い数字のまま、指が触れる範囲だけカードの高さいっぱいに広げる。
   回っている最中に狙うと数ピクセル外してカード本体を踏み、「回る」だけになる。 */
.af-gcount::before { content: ''; position: absolute; inset: -9px -6px; }
/* 中央カードのカウントは押せる。ここから振り分け済みを開く */
.af-gcard.on .af-gcount { background: var(--accent); color: var(--on-accent); cursor: pointer; box-shadow: 0 0 0 3px rgba(47,49,48,0.18); }
.af-gcard.on .af-gcount:active { filter: brightness(0.9); }
/* 畳んでいる間、これが「振り分け済みを開く」唯一の入口になる。56pxの帯の中で
   カードのタップ（＝ホイールを開く）と押し分けられるよう、指の当たりを広げる。 */
.af-wheel.band .af-gcard.on .af-gcount { min-height: 44px; padding: 2px 14px; }
.af-marker { position: absolute; left: 0; right: 0; top: 50%; height: 58px; margin-top: -29px; pointer-events: none; border-top: 1px solid var(--primary-border, #c5c9c7); border-bottom: 1px solid var(--primary-border, #c5c9c7); opacity: 0.5; transition: opacity var(--af-panel-ms, 350ms) cubic-bezier(0.4,0,0.2,1), visibility 0s; }
.af-fade { position: absolute; left: 0; right: 0; height: 34px; pointer-events: none; z-index: 2; opacity: 1; transition: opacity var(--af-panel-ms, 350ms) cubic-bezier(0.4,0,0.2,1), visibility 0s; }
.af-fade.t { top: 0; background: linear-gradient(#fff, rgba(255,255,255,0)); }
.af-fade.b { bottom: 0; background: linear-gradient(rgba(255,255,255,0), #fff); }
.af-wheel.band .af-marker,
.af-wheel.band .af-fade {
  opacity: 0; visibility: hidden;
  transition: opacity var(--af-panel-ms, 350ms) cubic-bezier(0.4,0,0.2,1),
              visibility 0s linear var(--af-panel-ms, 350ms);
}
/* 操作は「今まん中にある1枚」に効く。足すと消すが隣り合わないよう間に ⚙ を置く */
.af-rail {
  position: absolute; top: 0; right: 0; bottom: 0; width: 64px;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  border-left: 1px solid #edf5f7; background: linear-gradient(90deg, rgba(248,250,252,0), #f6fafb);
  transition: opacity var(--af-panel-ms, 350ms) cubic-bezier(0.4,0,0.2,1);
}
.af-wheel.band .af-rail { opacity: 0; pointer-events: none; }
.af-rail-btn {
  width: 46px; height: 44px; display: flex; align-items: center; justify-content: center;
  border: 1px solid #d6e6ea; background: #fff; border-radius: 10px;
  font-size: 16px; color: #4c6a72; cursor: pointer; -webkit-tap-highlight-color: transparent;
}
.af-rail-btn:active { background: #edf5f7; }
.af-rail-btn.gear { font-size: 18px; }
.af-rail-btn.del { border-color: #fecaca; color: #dc2626; }
.af-rail-btn.del:active { background: #fef2f2; }
.af-rail-btn:disabled { opacity: 0.4; }

@media (prefers-reduced-motion: reduce) {
  .af-wheel { transition: none; }
  .af-stage, .af-rail, .af-marker, .af-fade { transition: none; }
}
</style>
