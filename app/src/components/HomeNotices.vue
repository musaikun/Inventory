<script setup lang="ts">
/** ホームの「お知らせ」（UX-001）: 店のお知らせと、アプリから（slot）。開いたら読んだことにする。数は読んでいないもの */
import { computed, ref } from 'vue'
import { useNotices, type Notice } from '../composables/useNotices.js'
import { askConfirm } from '../composables/askConfirm.js'

const props = defineProps<{ extra: number }>()
const { items, ready, error, save } = useNotices()
defineExpose({ ready, save })
const unread = computed(() => items.value.filter(n => !n.read))
const count = computed(() => unread.value.length + props.extra)
const fresh = ref(new Set<string>())   // 今回開いて読んだもの（閉じるまで「新」を残す）
function onToggle(e: Event) {
  const open = e.target instanceof HTMLDetailsElement && e.target.open
  fresh.value = new Set(open ? unread.value.map(n => n.id) : [])
  if (open && unread.value.length) void save({ op: 'read', ids: unread.value.map(n => n.id) })
}
const when = (at: string) => { const d = new Date(at); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
async function remove(n: Notice) {
  if (await askConfirm({ title: `「${n.title}」を取り下げますか？`, body: '全員のホームから消えます。', ok: '取り下げる', danger: true })) await save({ op: 'remove', id: n.id })
}
</script>

<template>
  <details v-if="items.length || extra" class="ht-box ap notices" aria-label="お知らせ" @toggle="onToggle">
    <summary class="ht-bxh"><b>お知らせ</b><span>{{ count || '' }}</span></summary>
    <article v-for="n in items" :key="n.id">
      <b>{{ n.title }}<i v-if="fresh.has(n.id)">新</i></b>
      <p>{{ n.body }}</p>
      <footer><small>{{ [n.by, when(n.at)].filter(Boolean).join(' ・ ') }}</small><button v-if="n.canRemove" type="button" :aria-label="`${n.title}を取り下げる`" @click="remove(n)">取り下げる</button></footer>
    </article>
    <p v-if="error" class="err" role="alert">{{ error }}</p>
    <slot />
  </details>
</template>

<style scoped src="./HomeTop.css"></style>
<style scoped>
article { padding: 10px 14px; border-top: 1px solid var(--border); overflow-wrap: anywhere; }
article b { font-size: 15px; }
article i { margin-left: 6px; font-style: normal; font-size: 12px; color: #b91c1c; }
article p { margin: 4px 0; font-size: 14px; line-height: 1.6; white-space: pre-wrap; }
footer { display: flex; align-items: center; justify-content: space-between; min-height: 32px; }
footer small { font-size: 12.5px; color: #526570; }
footer button { min-height: 44px; border: 0; background: none; font: inherit; font-size: 13px; color: #a43a35; cursor: pointer; }
.err { margin: 0; padding: 8px 14px; color: #a43a35; font-size: 13px; }
</style>
