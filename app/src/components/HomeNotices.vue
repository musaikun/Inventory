<script setup lang="ts">
/** お知らせの中身（UX-001）: 店のお知らせと、アプリから（slot）。数・開閉・読んだ印は HomeBar */
import type { Notice } from '../composables/useNotices.js'
import { askConfirm } from '../composables/askConfirm.js'

defineProps<{ items: readonly Notice[], fresh: ReadonlySet<string>, error: string }>()
const emit = defineEmits<{ remove: [id: string] }>()
const when = (at: string) => { const d = new Date(at); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
async function remove(n: Notice) {
  if (await askConfirm({ title: `「${n.title}」を取り下げますか？`, body: '全員のホームから消えます。', ok: '取り下げる', danger: true })) emit('remove', n.id)
}
</script>

<template>
  <article v-for="n in items" :key="n.id">
    <b>{{ n.title }}<i v-if="fresh.has(n.id)">新</i></b>
    <p>{{ n.body }}</p>
    <footer><small>{{ [n.by, when(n.at)].filter(Boolean).join(' ・ ') }}</small><button v-if="n.canRemove" type="button" :aria-label="`${n.title}を取り下げる`" @click="remove(n)">取り下げる</button></footer>
  </article>
  <p v-if="error" class="err" role="alert">{{ error }}</p>
  <slot />
</template>

<style scoped>
article { padding: 10px 6px; overflow-wrap: anywhere; }
article + article { border-top: 1px solid var(--border); }
article b { font-size: 15px; }
article i { margin-left: 6px; font-style: normal; font-size: 12px; color: #b91c1c; }
article p { margin: 4px 0; font-size: 14px; line-height: 1.6; white-space: pre-wrap; }
footer { display: flex; align-items: center; justify-content: space-between; min-height: 32px; }
footer small { font-size: 12.5px; color: #465a64; }
footer button { min-height: 44px; border: 0; background: none; font: inherit; font-size: 13px; color: #a43a35; cursor: pointer; }
.err { margin: 0; padding: 8px 6px; color: #a43a35; font-size: 13px; }
</style>
