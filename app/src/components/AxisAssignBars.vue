<script setup lang="ts">
// 振り分け画面の画面下の帯: 取り消し・お知らせ・導線の問い（REF-001 で AxisAssignFocus から分けた）
import LineIcon from './LineIcon.vue'
import type { UndoState, RouteAsk } from '../composables/useAxisAssignFeedback.js'

defineProps<{
  undoState: UndoState | null
  flash: string
  routeAsk: RouteAsk | null
  /** 下に別の帯（導線の順番の確定）が出ているので、お知らせを上へずらす */
  lifted: boolean
}>()
const emit = defineEmits<{ undo: [], dismiss: [], answer: [more: boolean] }>()
</script>

<template>
  <!-- 取り消し（削除・非表示は戻せることをその場に出す）-->
  <transition name="af-flash">
    <div v-if="undoState" class="af-undobar">
      <span class="af-undo-msg">
        {{ undoState.msg }}<span v-if="undoState.sub" class="af-undo-sub">{{ undoState.sub }}</span>
      </span>
      <button class="af-undo-btn" @click="emit('undo')">元に戻す</button>
      <button class="af-undo-x" aria-label="閉じる" @click="emit('dismiss')"><LineIcon name="close" /></button>
    </div>
  </transition>

  <!-- 追加フィードバック -->
  <transition name="af-flash">
    <div v-if="flash && !routeAsk" class="af-flashbar" :class="{ lifted: !!undoState || lifted }">{{ flash }}</div>
  </transition>

  <!-- 導線: 入れた直後の一言（他の場所にもあるか） -->
  <transition name="af-flash">
    <div v-if="routeAsk" class="af-askbar" :class="{ lifted: undoState }" role="status">
      <span class="af-undo-msg">{{ routeAsk.msg }}<span v-if="routeAsk.sub" class="af-undo-sub">{{ routeAsk.sub }}</span></span>
      <template v-if="routeAsk.kind === 'first'">
        <button type="button" class="af-undo-btn" @click="emit('answer', true)">他の場所にもある</button>
      </template>
      <template v-else>
        <button type="button" class="af-undo-btn" @click="emit('answer', false)">これで全部</button>
        <button type="button" class="af-ask-sub" @click="emit('answer', true)">まだある</button>
      </template>
    </div>
  </transition>
</template>

<style scoped>
/* ── 取り消しバーとトースト ──────────────────────────────────── */
.af-undobar {
  position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%);
  display: flex; align-items: center; gap: 10px;
  width: calc(100% - 28px); max-width: 520px; box-sizing: border-box;
  background: #2f3130; color: #fff; border-radius: 14px;
  padding: 10px 10px 10px 16px; z-index: 62; box-shadow: 0 6px 20px rgba(0,0,0,0.32);
}
.af-undo-msg { flex: 1; min-width: 0; font-size: 13px; font-weight: 700; line-height: 1.4; }
.af-undo-sub { display: block; font-size: 11px; font-weight: 600; color: #bfd6dc; }
.af-undo-btn { flex-shrink: 0; min-height: 40px; border: none; border-radius: 10px; background: #fff; color: #12303a; font-size: 13px; font-weight: 800; padding: 0 14px; cursor: pointer; }
.af-undo-btn:active { background: #d6e6ea; }
.af-undo-x { flex-shrink: 0; min-width: 32px; min-height: 40px; border: none; background: none; color: #587076; font-size: 14px; cursor: pointer; }
.af-flashbar {
  position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%);
  background: #2f3130; color: #fff; font-size: 13px; font-weight: 700;
  padding: 10px 18px; border-radius: 22px; z-index: 61; box-shadow: 0 6px 20px rgba(0,0,0,0.28);
}
.af-flashbar.lifted { bottom: 88px; }
.af-askbar {
  position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%);
  display: flex; align-items: center; gap: 8px;
  width: calc(100% - 28px); max-width: 520px; box-sizing: border-box;
  background: #1e1b4b; color: #fff; border-radius: 14px; padding: 10px 12px; z-index: 62; box-shadow: 0 8px 22px rgba(0,0,0,.3);
}
.af-askbar.lifted { bottom: 88px; }
.af-ask-sub { flex-shrink: 0; min-height: 40px; border: none; border-radius: 10px; background: rgba(255,255,255,.14); color: #fff; font-size: 13px; font-weight: 800; padding: 0 12px; cursor: pointer; }
.af-flash-enter-active, .af-flash-leave-active { transition: opacity 0.2s, transform 0.2s; }
.af-flash-enter-from, .af-flash-leave-to { opacity: 0; transform: translateX(-50%) translateY(8px); }
</style>
