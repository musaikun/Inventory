<script setup lang="ts">
// 数量シートの品目名の行（前後送り・あとで数えるの印）と、その下のヒントのチップ
// （入数・前月・ジャンル・履歴の開閉・非表示の候補）
import { computed } from 'vue'
import LineIcon from './LineIcon.vue'
import { useConfig } from '../composables/useConfig'
import { deviceName } from '../composables/useDeviceId.js'

const props = defineProps<{
  ingredient: string
  isEdit: boolean
  isFlagged: boolean
  canPrev: boolean
  canNext: boolean
  lotSize: string
  prevMonth: string
  category: string
  historyCount: number
  dragX: number
}>()
const emit = defineEmits<{ navigate: [dir: 'prev' | 'next'] }>()
const historyOpen = defineModel<boolean>('historyOpen', { required: true })

const navigate = (dir: 'prev' | 'next') => emit('navigate', dir)

// 検索で開いた品目が非表示中なら、名前に印を付ける（表には居ない品目を数えている、と分かるように）
const { config: _config, markHideCandidate, unmarkHideCandidates } = useConfig()
const isHiddenItem = computed(() => (_config.hiddenItems ?? []).includes(props.ingredient))
// 要らない品目を見つけたら、非表示の候補に残す（D-067）。隠すのは品目整理でまとめて。数えている最中は流れを止めない
const isKnownItem = computed(() => (_config.order ?? []).includes(props.ingredient))
const isCandidate = computed(() => !!_config.hideCandidates?.[props.ingredient])
function toggleCandidate() {
  if (isCandidate.value) unmarkHideCandidates([props.ingredient])
  else markHideCandidate(props.ingredient, deviceName.value || '')
}
</script>

<template>
  <div class="name-box">
    <div class="name-row" :style="dragX ? { transform: `translateX(${dragX}px)` } : null">
      <button
        class="name-nav prev"
        :disabled="!canPrev"
        type="button"
        aria-label="前の品目"
        @click="navigate('prev')"
      ><LineIcon name="left" /></button>
      <span class="name-text">{{ ingredient }}<span v-if="isHiddenItem" class="hidden-mark">非表示</span></span>
      <!-- あとで数える：印だけ。入っているときにだけ出し、押しても何も起きない
           （入れるのは下の「後で」、外すのは数えて確定したとき・User 2026-10-01） -->
      <span
        v-if="!isEdit && isFlagged"
        class="name-flag on"
        role="img"
        aria-label="あとで数えるに入っています"
        title="あとで数えるに入っています"
      ><LineIcon name="bookmark" /></span>
      <button
        class="name-nav next"
        :disabled="!canNext"
        type="button"
        aria-label="次の品目"
        @click="navigate('next')"
      ><LineIcon name="right" /></button>
    </div>
    <!-- 参考情報はすべてこの1行に集める。1つずつ行を持つと、見る回数の少ない
         ものほど画面の上を占める。 -->
    <div class="name-hints">
      <span v-if="isFlagged && !isEdit" class="hint-chip hint-flag"><LineIcon name="bookmark" /> あとで数える</span>
      <span v-if="lotSize"   class="hint-chip hint-lot">入数: {{ lotSize }}</span>
      <span v-if="prevMonth" class="hint-chip hint-prev">前月: {{ prevMonth }}</span>
      <span v-if="category" class="hint-chip hint-genre">{{ category }} <LineIcon name="lock" /></span>
      <button
        v-if="historyCount > 0 && !isEdit"
        class="hint-chip hint-history"
        type="button"
        :aria-expanded="historyOpen ? 'true' : 'false'"
        @click="historyOpen = !historyOpen"
      >履歴 {{ historyCount }}件 <LineIcon :name="historyOpen ? 'up' : 'down'" /></button>
      <button
        v-if="!isEdit && isKnownItem && !isHiddenItem"
        :class="['hint-chip', 'hint-cand', { on: isCandidate }]"
        type="button"
        :aria-pressed="isCandidate ? 'true' : 'false'"
        @click="toggleCandidate"
      >{{ isCandidate ? '非表示の候補' : '非表示の候補にする' }} <LineIcon v-if="isCandidate" name="check" /></button>
    </div>
  </div>
</template>

<style scoped>
.name-box {
  font-size: 15px;
  font-weight: 700;
  text-align: center;
  padding: 12px 16px;
  background: var(--primary-weak);
  border-radius: 10px;
  color: var(--primary);
  margin-bottom: 12px;
  line-height: 1.5;
  position: sticky;
  top: 0;
  z-index: 2;
}

.name-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: transform 0.12s ease-out;
}

.name-text {
  flex: 1;
  min-width: 0;
}
.hidden-mark {
  margin-left: 6px; padding: 1px 6px; border-radius: 6px;
  font-size: 10px; font-weight: 700; vertical-align: 2px;
  background: #fef2f2; color: #dc2626;
}

.name-nav {
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  border: none;
  border-radius: 9px;
  background: var(--primary-soft);
  color: var(--primary);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.12s, opacity 0.12s;
}

.name-nav:active {
  background: var(--primary-border);
}

.name-nav:disabled {
  opacity: 0.28;
  cursor: default;
}

.name-hints {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.hint-chip {
  font-size: 11px;
  font-weight: 600;
  border-radius: 20px;
  padding: 2px 10px;
}

.hint-lot  { background: #ede9fe; color: #6d28d9; }  /* 紫: 入数 */
.hint-prev { background: #edf5f7; color: #4c6a72; }  /* グレー: 前月 */

/* あとで数える。全幅の行をやめ、品目名の隣の印にした */
/* 前後送り（.name-nav）と同じ 34px。並びの中で1つだけ大きさが違うと、
   同じ行の同じ役割の押し物に見えなくなる */
.name-flag {
  flex: 0 0 auto;
  width: 34px; height: 34px;
  display: flex; align-items: center; justify-content: center;
  font-size: 15px; line-height: 1;
  background: #fff7ed;
  border: 1.5px solid #fdba74;
  border-radius: 9px;
  user-select: none;
}
.name-flag.on { background: #f97316; border-color: #f97316; }

/* ヒント行のチップ。ジャンル・履歴・フラグはここに集める */
.hint-flag  { background: #fff7ed; color: #9a3412; }
.hint-genre { background: #f0fdf4; color: var(--success); }

.hint-history {
  font-family: inherit;
  padding: 6px 12px;
  background: #f6fafb; color: var(--text-muted);
  border: 1px solid var(--border); cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.hint-history:active { background: #edf5f7; }
.hint-cand { font-family: inherit; padding: 6px 12px; background: #fff; color: var(--text-muted); border: 1px dashed var(--border); cursor: pointer; -webkit-tap-highlight-color: transparent; }
.hint-cand.on { background: #fffbeb; color: #b45309; border: 1px solid #fcd34d; }
</style>
