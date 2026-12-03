<script setup>
/**
 * 変更の記録（AUDIT-001・User決定 2026-12-03「変更履歴は確り残す」）。
 * 誰が・いつ・何を・前→後。サーバーの追記だけの表（change_log）から新しい順に読む。
 * - 1件の中（業務・品目）: target と ids を渡す。押して開いたときに読む（folded）
 * - 履歴の「変更」タブ: target を空にして全部（showName で何の記録かも出す）
 */
import { ref, watch } from 'vue'
import { loadChangesFromD1 } from '../composables/useStore.js'
import { changeLines, changeName, changeWhen, actionWord, targetWord } from '../services/changeWords.js'

const props = defineProps({
  target:   { type: String, default: '' },
  ids:      { type: Array, default: () => [] },
  folded:   { type: Boolean, default: true },     // 見出しを押して開く
  showName: { type: Boolean, default: false },
})
const open = ref(!props.folded)
const rows = ref([])
const loading = ref(false)
const failed = ref(false)
const more = ref(false)
const PAGE = 30

async function load(append = false) {
  loading.value = true; failed.value = false
  const before = append && rows.value.length ? rows.value[rows.value.length - 1].seq : 0
  const r = await loadChangesFromD1({ target: props.target, ids: props.ids, before, limit: PAGE })
  loading.value = false
  if (!r || !Array.isArray(r.changes)) { failed.value = true; return }
  rows.value = append ? [...rows.value, ...r.changes] : r.changes
  more.value = r.changes.length === PAGE
}
function toggle() { open.value = !open.value; if (open.value && !rows.value.length) load() }
if (open.value) load()
watch(() => [props.target, props.ids.join(',')], () => { rows.value = []; if (open.value) load() })
</script>

<template>
  <section class="cl">
    <button v-if="folded" type="button" class="cl-h" :aria-expanded="open" @click="toggle">
      変更の記録 <span aria-hidden="true">{{ open ? '▲' : '▼' }}</span>
    </button>
    <div v-if="open" class="cl-body">
      <p v-if="loading && !rows.length" class="cl-note">読んでいます…</p>
      <p v-else-if="failed" class="cl-note">読めませんでした（つながっていないかもしれません）</p>
      <p v-else-if="!rows.length" class="cl-note">まだありません</p>
      <ul v-else class="cl-list">
        <li v-for="r in rows" :key="r.seq" class="cl-row" :data-action="r.action">
          <div class="cl-top">
            <span class="cl-when">{{ changeWhen(r.at) }}</span>
            <b class="cl-by">{{ r.by || '—' }}</b>
            <span class="cl-act">{{ actionWord(r.action) }}</span>
          </div>
          <div v-if="showName" class="cl-name">{{ targetWord(r.target) }} ・ {{ changeName(r) }}</div>
          <div v-for="(l, i) in changeLines(r)" :key="i" class="cl-line">{{ l }}</div>
        </li>
      </ul>
      <button v-if="more && !loading" type="button" class="cl-more" @click="load(true)">もっと見る</button>
    </div>
  </section>
</template>

<style scoped>
.cl { margin-top: 12px; }
.cl-h { background: none; border: 0; padding: 6px 0; font: inherit; font-size: 13px; color: var(--text-muted); cursor: pointer; }
.cl-note { font-size: 13px; color: var(--text-muted); margin: 6px 0; }
.cl-list { list-style: none; margin: 0; padding: 0; }
.cl-row { padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.cl-top { display: flex; gap: 8px; align-items: baseline; }
.cl-when { color: var(--text-muted); font-variant-numeric: tabular-nums; }
.cl-name { margin-top: 2px; }
.cl-line { color: var(--text-muted); margin-top: 2px; word-break: break-all; }
.cl-more { margin-top: 8px; background: none; color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 6px 12px; font: inherit; font-size: 13px; }
</style>
