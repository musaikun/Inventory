<script setup lang="ts">
// 振り分け画面の見出し: 閉じる・題・使い方・分け方の名前・⋯（前回の数えた順に並べ直す）。
// REF-001 で AxisAssignFocus から分けた。
import LineIcon from './LineIcon.vue'
import HelpTip from './HelpTip.vue'

defineProps<{
  isRoute: boolean
  axisName: string
  /** 画面の言葉（分類先／場所） */
  word: string
  hasGroups: boolean
  /** ⋯ を出すか（数えた順の元があり、もう振り分けてある） */
  canMore: boolean
}>()
const emit = defineEmits<{ close: [], 'edit-axis': [], 'count-order': [] }>()
const moreOpen = defineModel<boolean>('moreOpen', { required: true })
</script>

<template>
  <header class="af-head">
    <button class="af-back" @click="emit('close')"><LineIcon name="left" /> 閉じる</button>
    <span class="af-title"><LineIcon v-if="isRoute" name="route" tone /> {{ isRoute ? '導線' : axisName ? `${axisName}で分ける` : '分ける' }}</span>
    <!-- 説明は「?」で開く（以前は ✕ で消せる説明を最初から出していた・UI-006 User 2026-12-03） -->
    <HelpTip :label="isRoute ? '導線の作り方' : '操作のしかた'">
      <template v-if="isRoute">
        <p><b>導線</b>は、棚卸で歩く順番です。</p>
        <p>1. 下の「＋ 場所を追加」で、冷蔵庫・冷凍庫などを<b>歩く順</b>に作ります<br>
        2. 場所を選んで、そこにある品目を押して入れます<br>
        3. 「順番」に切り替えて、棚の上から押すと番号が付きます<br>
        4. 2か所以上にある品目は「まだ」にすると、全部入れるまで「まだ」に残ります</p>
      </template>
      <p v-if="hasGroups">品目を<b>長押し</b>すると、{{ word }}をその場で選べます。</p>
      <p>品目を<b>左にスワイプ</b>すると、非表示にします。</p>
    </HelpTip>
    <button v-if="axisName && !isRoute" class="af-title-edit" aria-label="分け方の名前を変える・消す" @click="emit('edit-axis')"><LineIcon name="pencil" tone /></button>
    <button
      v-if="canMore" class="af-more" aria-label="その他の操作"
      :aria-expanded="moreOpen ? 'true' : 'false'" @click="moreOpen = !moreOpen"
    ><LineIcon name="more" /></button>
    <div v-if="moreOpen" class="af-more-back" @click="moreOpen = false"></div>
    <div v-if="moreOpen" class="af-more-menu" role="menu">
      <button type="button" role="menuitem" @click="emit('count-order')"><LineIcon name="timer" tone /> 前回の数えた順に並べ直す…</button>
    </div>
  </header>
</template>

<style scoped>
.af-head { display: flex; align-items: center; gap: 10px; padding: 12px 14px; background: #fff; border-bottom: 1px solid #d6e6ea; flex-shrink: 0; }
.af-back { border: none; background: none; color: var(--primary, #2f3130); font-size: 14px; font-weight: 700; cursor: pointer; }
.af-title { font-size: 16px; font-weight: 800; color: #12303a; }
.af-head { position: relative; }
.af-title-edit { flex-shrink: 0; width: 30px; height: 30px; border: 1px solid #bfd6dc; background: #fff; color: var(--primary, #2f3130); border-radius: 8px; font-size: 13px; cursor: pointer; }
.af-more { margin-left: auto; flex-shrink: 0; width: 34px; height: 30px; border: 1px solid #bfd6dc; background: #fff; color: #3d5a62; border-radius: 8px; font-size: 16px; font-weight: 900; cursor: pointer; }
.af-more-back { position: fixed; inset: 0; z-index: 4; }
.af-more-menu { position: absolute; right: 12px; top: calc(100% + 4px); z-index: 5; background: #fff; border: 1px solid #d6e6ea; border-radius: 12px; box-shadow: 0 8px 24px rgba(0, 0, 0, .14); padding: 4px; }
.af-more-menu button { display: block; width: 100%; text-align: left; border: none; background: none; padding: 10px 12px; font-size: 13.5px; font-weight: 700; color: #12303a; border-radius: 8px; cursor: pointer; white-space: nowrap; }
.af-more-menu button:active { background: #edf5f7; }
</style>
