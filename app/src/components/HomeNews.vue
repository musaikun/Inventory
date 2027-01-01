<script setup lang="ts">
/**
 * お知らせの画面（UX-001・User 2027-01-01「お知らせはベル」）。ホームの右上のベルで開く。
 * 開いたら読んだことにする。ベルの数（count）は、まだ開いていない分だけ
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useNotices } from '../composables/useNotices.js'
import { useNewsSeen } from '../composables/useNewsSeen.js'
import { useLayerWhile } from '../composables/useEscapeKey.js'
import HomeNotices from './HomeNotices.vue'
import LineIcon from './LineIcon.vue'

const props = defineProps<{ app: readonly string[] }>()     // 「アプリから」に出ているものの印（中身は slot）
const { items, ready, error, save } = useNotices()
const { seen, see } = useNewsSeen()
const open = ref(false), back = ref<HTMLElement | null>(null)
const unread = computed(() => items.value.filter(n => !n.read))
const count = computed(() => unread.value.length + props.app.filter(k => !seen.value.has(k)).length)
const fresh = ref(new Set<string>())     // 今回開いて読んだもの（閉じるまで「新」を残す）
/** 出ているものを読んだことにする。開いている間に届いた分も */
function read() {
  see(props.app)
  const ids = unread.value.map(n => n.id).filter(id => !fresh.value.has(id))
  if (!ids.length) return
  fresh.value = new Set([...fresh.value, ...ids])
  void save({ op: 'read', ids })
}
async function show() { fresh.value = new Set(); open.value = true; read(); await nextTick(); back.value?.focus({ preventScroll: true }) }
function close() { open.value = false }
watch([unread, () => props.app], () => { if (open.value) read() })
useLayerWhile(() => open.value, close)
defineExpose({ ready, save, count, show, close })
</script>

<template>
  <section v-if="open" class="nw pt-page" role="dialog" aria-label="お知らせ">
    <header class="nw-h"><button ref="back" type="button" @click="close"><LineIcon name="left" /> 戻る</button><h2>お知らせ</h2></header>
    <div class="nw-in">
      <p v-if="!items.length && !app.length" class="none">お知らせはありません</p>
      <HomeNotices :items="items" :app="app.length > 0" :fresh="fresh" :error="error" @remove="id => save({ op: 'remove', id })"><slot /></HomeNotices>
    </div>
  </section>
</template>

<style scoped>
/* 「元に戻す」（.ht-undo）の下。ほかの詳細の画面より下 */
.nw { position: fixed; inset: 0; z-index: 50; display: flex; flex-direction: column; background: var(--surface); color: var(--text); --text-muted: #3f5a62; }
.nw-h { flex: none; display: grid; grid-template-columns: 72px 1fr 72px; align-items: center; min-height: 48px; padding: env(safe-area-inset-top, 0px) 12px 0; border-bottom: 1px solid var(--border); }
.nw-h button { display: flex; align-items: center; gap: 2px; min-height: 44px; padding: 0; border: 0; background: none; font: inherit; font-size: 14px; font-weight: 700; color: var(--primary); cursor: pointer; }
.nw-h h2 { margin: 0; font-size: 16px; font-weight: 800; text-align: center; }
.nw-in { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; width: 100%; max-width: 720px; margin: 0 auto; box-sizing: border-box; padding: 6px 14px calc(80px + env(safe-area-inset-bottom, 0px)); }
.none { margin: 0; padding: 24px 6px; font-size: 15px; font-weight: 700; }
</style>
