<script setup lang="ts">
import LineIcon from './LineIcon.vue'
/**
 * ホームの上に重なる画面（業務・品目・在庫）の枠。上に「‹ ホーム」と題、中は差し込み（SessionListPage から分けた）。
 * 右から出て、閉じるときは右へ消える（leaving）。右へ引いて戻る操作はやめた（User決定 2026-12-04）
 */
defineProps<{ title: string, leaving: boolean, bare?: boolean }>()   // bare: 見出しと戻るは中の画面が持つ（カレンダー）
const emit = defineEmits<{ back: [] }>()
</script>

<template>
  <section :class="['sub', { leaving }]" :aria-label="title">
    <header v-if="!bare" class="sub-h"><button type="button" class="sub-back" @click="emit('back')"><LineIcon name="left" /> ホーム</button><b>{{ title }}</b><span class="sub-sp" aria-hidden="true"></span></header>
    <div class="sub-body">
      <slot />
    </div>
  </section>
</template>

<style scoped>
/* 業務・在庫。右から出て、右へ消える。transform は動いている間だけ（終われば付けない＝中の＋のボタンがずれない・2026-11-08）。
   この面は画面と同じ大きさなので、動いている間も＋のボタンの位置は変わらない */
.sub { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; background: var(--bg, #edf5f7);
  animation: pt-right var(--pt-dur) var(--pt-ease); }   /* 開閉の基準（style.css の動きの決まり・D-066） */
.sub.leaving { animation: pt-right-out var(--pt-out-dur) var(--pt-out-ease) forwards; }
@media (prefers-reduced-motion: reduce) { .sub, .sub.leaving { animation: none; } }
.sub-h { flex: none; display: flex; align-items: center; gap: 8px; padding: calc(10px + env(safe-area-inset-top, 0px)) 12px 10px;
  background: #fff; border-bottom: 1px solid #d6e6ea; }
.sub-back { width: 76px; text-align: left; border: none; background: none; font: inherit; font-size: 14px; font-weight: 800; color: var(--primary, #2f3130); cursor: pointer; padding: 4px 2px; }
.sub-h b { flex: 1; text-align: center; font-size: 16px; font-weight: 900; color: #12303a; }
.sub-sp { width: 76px; }
.sub-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; }
.sub-body > :slotted(*) { flex: 1 1 auto; min-height: 0; }
</style>
