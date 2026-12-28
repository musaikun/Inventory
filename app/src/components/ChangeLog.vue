<script lang="ts">
import LineIcon from './LineIcon.vue'
import type { ChangeRow } from '../services/changeWords.js'
/** 変更の記録の1件（seq はサーバーの通し番号） */
export type ChangeLogRow = ChangeRow & { seq: number, by?: unknown, [k: string]: unknown }
// 前に読んだ変更の記録（店ごと・端末には保存しない）
const _cache = new Map<string, { rows: ChangeLogRow[], more: boolean, last: number }>()
</script>

<script setup lang="ts">
/**
 * 変更の記録（AUDIT-001・User決定 2026-12-03「変更履歴は確り残す」）。
 * 誰が・いつ・何を・前→後。サーバーの追記だけの表（change_log）から新しい順に読む。
 * - 1件の中（業務・品目）: target と ids を渡す。押して開いたときに読む（folded）
 * - チェック表は、チェック1つごとの記録を初めは隠す（編集の記録が埋もれるため・User 2026-12-26）
 * - 履歴の「変更」タブ: target を空にして全部（showName で何の記録かも出す）
 */
import { computed, ref, watch } from 'vue'
import { loadChangesFromD1, shopCode } from '../composables/useStore.js'
import { changeLines, changeName, changeWhen, actionWord, targetWord } from '../services/changeWords.js'
import { undoPlan } from '../services/changeUndo.js'
import { useConfig } from '../composables/useConfig.js'
import { can } from '../composables/useAuth.js'
import { askConfirm } from '../composables/askConfirm.js'
import { isRecord } from '../composables/configShape.js'
import { taskById, editTask, setTaskNote, restoreTask, canEditTask, canNoteTask, canRestoreTask } from '../composables/useTasks.js'

const props = withDefaults(defineProps<{
  target?: string
  ids?: unknown[]
  folded?: boolean     // 見出しを押して開く
  showName?: boolean
}>(), { target: '', ids: () => [], folded: true, showName: false })
const open = ref(!props.folded)
const rows = ref<ChangeLogRow[]>([])
/** 届いた1件。記録の形でないものは出さない */
const _row = (x: unknown): ChangeLogRow | null => (isRecord(x) ? { ...x, seq: typeof x.seq === 'number' ? x.seq : 0 } : null)
const loading = ref(false)
const failed = ref(false)
const more = ref(false)
const PAGE = 30
// チェックの記録も出すか。隠している間、除くのはサーバー（marks=0）。まだ知らない古いサーバーでは手元で除き、30件たまるまで先を読む
const marks = ref(false)
const quiet = computed(() => props.target === 'checklist' && !marks.value)
const QUIET_PAGE = 200, QUIET_READS = 5
let last = 0   // 読んだいちばん古い seq（除いた分も含む）
let turn = 0   // 切り替えたあとに届いた、前の読み込みは捨てる

// 前に読んだ分（画面を開き直したときにすぐ出し、裏で読み直す・User 2026-12-07「ワンテンポ遅い」）
const _key = () => `${shopCode.value}|${props.target}|${props.ids.join(',')}|${quiet.value}`
async function load(append = false) {
  const c = _cache.get(_key())
  if (!append && !rows.value.length && c) { rows.value = c.rows; more.value = c.more; last = c.last }
  loading.value = true; failed.value = false
  const mine = ++turn, limit = quiet.value ? QUIET_PAGE : PAGE
  const got: ChangeLogRow[] = []
  let before = append ? last : 0, full = true
  for (let i = 0; full && got.length < PAGE && i < (quiet.value ? QUIET_READS : 1); i++) {
    const r = await loadChangesFromD1({ target: props.target, ids: props.ids, before, limit, marks: !quiet.value })
    if (mine !== turn) return
    if (!isRecord(r) || !Array.isArray(r.changes)) { loading.value = false; failed.value = true; return }
    const page = r.changes.map(_row).filter((x): x is ChangeLogRow => !!x)
    got.push(...page.filter(x => !quiet.value || x.action !== 'mark'))
    before = page[page.length - 1]?.seq ?? before
    full = r.changes.length === limit
  }
  last = before
  loading.value = false
  rows.value = append ? [...rows.value, ...got] : got
  more.value = full
  if (!append) _cache.set(_key(), { rows: rows.value, more: more.value, last })
}
// 「この変更を戻す」（復元）。今の値が記録の「後」と同じ項目だけ前へ戻す（services/changeUndo.js）
const { config, revertItemFields } = useConfig()
const undoMsg = ref<Record<number, string>>({})   // seq → 結果の一言
function planOf(r: ChangeLogRow) {
  const plan = undoPlan(r, { config, task: r.target === 'task' ? taskById(r.id) : null })
  if (!plan) return null
  if (plan.kind === 'config') return can('item.edit') ? plan : null
  const t = taskById(plan.id)
  if (plan.kind === 'taskRestore') return canRestoreTask(t) ? plan : null
  const { note, ...rest } = plan.fields
  if (Object.keys(rest).length && !canEditTask(t)) return null
  if (note !== undefined && !canNoteTask(t)) return null
  return plan
}
async function undo(r: ChangeLogRow) {
  const plan = planOf(r)
  if (!plan) return
  const skip = plan.kind !== 'taskRestore' && plan.skipped.length ? '\nあとで変わった項目はそのままにします。' : ''
  if (!await askConfirm({ title: 'この変更を戻しますか？', body: `${changeLines(r).join('\n')}${skip}`, ok: '戻す' })) return
  let ok: boolean
  if (plan.kind === 'config') ok = revertItemFields(plan.name, plan.fields, plan.hidden)
  else if (plan.kind === 'taskRestore') ok = !!restoreTask(plan.id)
  else {
    const { note, ...rest } = plan.fields
    ok = true
    if (Object.keys(rest).length) ok = !!editTask(plan.id, rest)
    if (ok && note !== undefined) ok = !!setTaskNote(plan.id, note)
  }
  undoMsg.value = { ...undoMsg.value, [r.seq]: ok ? '戻しました' : '戻せませんでした' }
  if (ok) setTimeout(() => load(), 800)   // 戻したことも記録に残る
}

function toggle() { open.value = !open.value; if (open.value && !rows.value.length) load() }
if (open.value) load()
watch(() => [props.target, props.ids.join(','), marks.value], () => { rows.value = []; if (open.value) load() })
</script>

<template>
  <section class="cl">
    <button v-if="folded" type="button" class="cl-h" :aria-expanded="open ? 'true' : 'false'" @click="toggle">
      変更の記録 <span aria-hidden="true"><LineIcon :name="open ? 'up' : 'down'" /></span>
    </button>
    <div v-if="open" class="cl-body">
      <label v-if="target === 'checklist'" class="cl-marks"><input v-model="marks" type="checkbox" />チェックした記録も出す</label>
      <p v-if="loading && !rows.length" class="cl-note">読んでいます…</p>
      <p v-else-if="failed && !rows.length" class="cl-note">読めませんでした（つながっていないかもしれません）</p>
      <p v-else-if="!rows.length" class="cl-note">{{ quiet ? (more ? '近い記録に編集はありません' : '編集の記録はまだありません') : 'まだありません' }}</p>
      <ul v-else class="cl-list">
        <li v-for="r in rows" :key="r.seq" class="cl-row" :data-action="r.action">
          <div class="cl-top">
            <span class="cl-when">{{ changeWhen(r.at) }}</span>
            <b class="cl-by">{{ r.by || '—' }}</b>
            <span class="cl-act">{{ actionWord(r.action) }}</span>
          </div>
          <div v-if="showName" class="cl-name">{{ targetWord(r.target) }} ・ {{ changeName(r) }}</div>
          <div v-for="(l, i) in changeLines(r)" :key="i" class="cl-line">{{ l }}</div>
          <p v-if="undoMsg[r.seq]" class="cl-done" role="status">{{ undoMsg[r.seq] }}</p>
          <button v-else-if="planOf(r)" type="button" class="cl-undo" @click="undo(r)">この変更を戻す</button>
        </li>
      </ul>
      <button v-if="more && !loading" type="button" class="cl-more" @click="load(true)">もっと見る</button>
    </div>
  </section>
</template>

<style scoped>
.cl { margin-top: 12px; }
.cl-h { min-height: 44px; background: none; border: 0; padding: 0; font: inherit; font-size: 14px; color: var(--text-muted); cursor: pointer; }
.cl-marks { display: flex; align-items: center; gap: 10px; min-height: 44px; font-size: 14px; font-weight: 700; cursor: pointer; }
.cl-marks input { width: 20px; height: 20px; accent-color: var(--accent); }
.cl-note { font-size: 13px; color: var(--text-muted); margin: 6px 0; }
.cl-list { list-style: none; margin: 0; padding: 0; }
.cl-row { padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.cl-top { display: flex; gap: 8px; align-items: baseline; }
.cl-when { color: var(--text-muted); font-variant-numeric: tabular-nums; }
.cl-name { margin-top: 2px; }
.cl-line { color: var(--text-muted); margin-top: 2px; word-break: break-all; }
.cl-undo { min-height: 44px; margin-top: 4px; background: none; border: 1px solid var(--border); border-radius: 8px; padding: 3px 12px; font: inherit; font-size: 13px; color: var(--primary, #2f3130); cursor: pointer; }
.cl-done { margin: 4px 0 0; font-size: 12px; color: #166534; }
.cl-more { min-height: 44px; margin-top: 8px; background: none; color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 6px 12px; font: inherit; font-size: 13px; }
</style>
