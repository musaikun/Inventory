<script setup lang="ts">
/**
 * ルーティンの1回分を✓する画面（全画面・User決定 2026-10-19・モック docs/mocks/journal-checklist-v2.html ③）。
 * - 上から順に✓。次に押す項目を枠で示し、下に「あと N つで済みます」。全部そろうと「済みました」
 * - 誰がいつ付けたかを項目ごとに出す（時刻はサーバーが刻む）
 * - 「今日はなし」: 理由は任意（その場の小窓）。済みに数える
 * - 外せるのは付けた人がその日のうち（管理者はいつでも）。先の日は見るだけ
 */
import { useEscapeKey, useLayerWhile } from '../composables/useEscapeKey.js'
import LineIcon from './LineIcon.vue'
import RoutineSkip from './RoutineSkip.vue'
import TaskFiles from './TaskFiles.vue'
import { ref, computed } from 'vue'
import { runOf, markChecklistItem, canMarkChecklist, canUnmark, canReviseChecklist, CL_ITEM_MAX } from '../composables/useChecklists.js'
import { localDateKey } from '../utils/localDate.js'
import { isRecord } from '../composables/configShape.js'
import { errorText } from '../utils/errorText.js'
import type { ChecklistItem } from '../services/checklistSchedule.js'

const props = withDefaults(defineProps<{
  cl:       Record<string, unknown>
  date:     string
  runSlot?: string
  canCopy?: boolean   // 別の日にコピー・お気に入りに入れる（やることを作れる人・2026-11-05）
}>(), { runSlot: '', canCopy: false })
const emit = defineEmits(['close', 'history', 'copy', 'fav', 'edit'])

const run = computed(() => runOf(props.cl, props.date, props.runSlot))
const _isItem = (x: unknown): x is ChecklistItem => isRecord(x) && typeof x.id === 'string'
const items = computed((): ChecklistItem[] => run.value?.items ?? (Array.isArray(props.cl.items) ? props.cl.items.filter(_isItem) : []))
const marks = computed((): Record<string, unknown> => run.value?.marks ?? {})
// 項目の印（端末から来た値）。無ければ null
const mk = (id: string): Record<string, unknown> | null => { const m = marks.value[id]; return isRecord(m) ? m : null }
const filled = computed(() => items.value.filter(it => marks.value[it.id]).length)
const left = computed(() => items.value.length - filled.value)
const nextId = computed(() => items.value.find(it => !marks.value[it.id])?.id ?? null)
const future = computed(() => props.date > localDateKey())
const canMark = computed(() => canMarkChecklist(props.cl) && !future.value)
const pct = computed(() => (items.value.length ? Math.round(filled.value / items.value.length * 100) : 0))
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const dateLabel = computed(() => {
  const d = new Date(props.date + 'T00:00:00')
  return `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）${props.date === localDateKey() ? ' 今日' : ''}`
})
const who = computed(() => (props.cl.assign === 'person' ? `担当 ${props.cl.assigneeName || ''}` : '誰でも'))
const hm = (iso: unknown) => { const d = new Date(typeof iso === 'string' || typeof iso === 'number' ? iso : NaN); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }

const err = ref('')
const skipping = ref('')
const reason = ref('')
async function _do(itemId: string, state: string | null, why = '') {
  err.value = ''
  try { await markChecklistItem(props.cl, { date: props.date, slot: props.runSlot }, itemId, state, why) } catch (e) { err.value = errorText(e, '保存できませんでした。電波の届くところでもう一度押してください') }
}
function toggle(it: ChecklistItem) {
  if (!canMark.value) return
  const m = marks.value[it.id]
  if (!m) return _do(it.id, 'done')
  if (!canUnmark(m)) { err.value = '外せるのは、付けた人がその日のうちだけです（それ以降は管理者）'; return }
  _do(it.id, null)
}
function openSkip(it: ChecklistItem) { skipping.value = it.id; reason.value = '' }
function confirmSkip() { const id = skipping.value; skipping.value = ''; _do(id, 'skip', reason.value.trim()) }
useEscapeKey(() => emit('close'))
useLayerWhile(() => skipping.value, () => { skipping.value = '' })
</script>

<template>
  <Teleport to="body">
    <div class="cr pt-page" role="dialog" :aria-label="typeof cl.name === 'string' ? cl.name : undefined">
      <div :class="['cr-top', { ok: !left }]">
        <div class="cr-nav">
          <button type="button" class="cr-back" @click="emit('close')"><LineIcon name="left" /> 戻る</button>
          <span>{{ dateLabel }}{{ runSlot ? ` ・ ${runSlot}の回` : '' }} ・ {{ who }}</span>
        </div>
        <b>{{ cl.name }}</b>
        <div class="cr-bar" role="progressbar" aria-label="済んだ割合" :aria-valuenow="pct" aria-valuemin="0" aria-valuemax="100"><i :style="{ width: pct + '%' }"></i></div>
        <small>{{ filled }} / {{ items.length }}{{ left ? ` ・ あと${left}つ` : run?.skipped ? ' ・ スキップ' : ' ・ 済み' }}</small>
      </div>
      <p v-if="future" class="cr-note">その日になったら✓を付けられます</p>
      <p v-else-if="!canMark" class="cr-note">✓を付けられるのは、担当の人と管理者だけです</p>
      <ul class="cr-list">
        <li v-for="it in items" :key="it.id" :class="['cr-li', mk(it.id)?.s, { next: canMark && it.id === nextId }]">
          <button type="button" class="cr-box" :disabled="!canMark" :aria-pressed="!!mk(it.id)" :aria-label="`${it.text}に✓`" @click="toggle(it)">
            <span class="cr-ck" aria-hidden="true"><LineIcon v-if="mk(it.id)?.s" :name="mk(it.id)?.s === 'done' ? 'check' : 'minus'" /></span>
            <span class="cr-t">{{ it.text }}</span>
          </button>
          <small v-if="mk(it.id)" class="cr-who">
            <template v-if="mk(it.id)?.s === 'skip'">今日はなし<template v-if="mk(it.id)?.reason">（{{ mk(it.id)?.reason }}）</template><br></template>
            {{ mk(it.id)?.by }} {{ hm(mk(it.id)?.at) }}
          </small>
          <button v-else-if="canMark" type="button" class="cr-skip" @click="openSkip(it)">今日はなし</button>
          <div v-if="skipping === it.id" class="cr-pop">
            <b>「{{ it.text }}」を今日はなしに</b>
            <input v-model="reason" type="text" :maxlength="CL_ITEM_MAX" class="cr-in" placeholder="理由（なくてもよい）例：漂白剤切れ" aria-label="理由" @keydown.enter.prevent="confirmSkip" />
            <div class="cr-row">
              <button type="button" class="cr-mini" @click="skipping = ''">キャンセル</button>
              <button type="button" class="cr-go" @click="confirmSkip">今日はなしにする</button>
            </div>
          </div>
        </li>
      </ul>
      <!-- 繰り返すものへ足すのは業務管理の1件の画面から（ここは✓を付ける場所を広く取る） -->
      <TaskFiles v-if="typeof cl.id === 'string'" :id="cl.id" class="cr-files" of="routine" :editable="cl.repeat === 'none' && canReviseChecklist(cl)" />
      <p v-if="err" class="cr-err" role="alert">{{ err }}</p>
      <div class="cr-foot">
        <div :class="['cr-msg', { ok: !left }]">{{ left ? `あと${left}つで${cl.name}が済みます` : run?.skipped ? 'この回はスキップしました' : `✓ ${cl.name}が済みました` }}</div>
        <RoutineSkip v-if="run && !future && cl.repeat !== 'none'" :run="run" />
        <div class="cr-row">
          <button type="button" class="cr-mini" @click="emit('history', cl)">記録を見る</button>
          <button v-if="canReviseChecklist(cl)" type="button" class="cr-mini" @click="emit('edit', cl)">タスク編集</button>
          <button type="button" class="cr-mini grow" @click="emit('close')">{{ left ? 'あとで続ける' : '閉じる' }}</button>
        </div>
        <div v-if="canCopy" class="cr-row">
          <button type="button" class="cr-mini" @click="emit('copy', cl)"><LineIcon name="file" tone /> 別の日にコピー</button>
          <button type="button" class="cr-mini" @click="emit('fav', cl)"><LineIcon name="star" tone /> お気に入りに入れる</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.cr-files { flex: none; margin: 0 12px 8px; max-height: 30dvh; overflow-y: auto; }
.cr { position: fixed; inset: 0; z-index: 125; background: var(--bg); display: flex; flex-direction: column; }
.cr-top { flex: none; background: var(--surface); color: var(--text); border-bottom: 1px solid var(--border); padding: calc(12px + env(safe-area-inset-top)) 16px 14px; display: grid; gap: 7px; }
.cr-top.ok .cr-bar i { background: #15803d; }
.cr-top.ok small { color: #166534; }
.cr-nav { display: flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 700; }
.cr-nav span { margin-left: auto; color: var(--text-muted); text-align: right; }
.cr-back { border: none; background: none; color: var(--primary, #2f3130); font: inherit; font-size: 14px; font-weight: 800; padding: 4px 0; min-height: 44px; cursor: pointer; }
.cr-top b { font-size: 21px; }
.cr-top small { font-size: 12.5px; color: var(--text-muted); font-weight: 700; }
.cr-bar { height: 7px; border-radius: 4px; background: #dbe8ec; overflow: hidden; }
.cr-bar i { display: block; height: 100%; background: var(--accent-ink); transition: width .2s; }
.cr-note { margin: 10px 14px 0; font-size: 12.5px; color: var(--text-muted); }
.cr-list { flex: 1; overflow-y: auto; list-style: none; margin: 0; padding: 10px 12px; display: grid; gap: 8px; align-content: start; max-width: 600px; width: 100%; box-sizing: border-box; align-self: center; }
.cr-li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; background: var(--surface); border: 2px solid transparent; border-radius: 14px; padding: 6px 12px; box-shadow: 0 1px 4px rgba(0,0,0,.05); }
.cr-li.next { border-color: #303130; box-shadow: 0 4px 12px rgba(7,103,121,.14); }
.cr-box { flex: 1; min-width: 0; min-height: 52px; display: flex; align-items: center; gap: 12px; border: none; background: none; font: inherit; font-size: 16px; font-weight: 800; color: var(--text); text-align: left; cursor: pointer; padding: 0; }
.cr-box:disabled { cursor: default; }
.cr-ck { flex: none; width: 30px; height: 30px; border-radius: 9px; border: 2px solid #8fb3bd; display: grid; place-items: center; color: #fff; font-size: 17px; font-weight: 900; box-sizing: border-box; }
.cr-li.done .cr-ck { background: #15803d; border-color: #15803d; }
.cr-li.done .cr-t { color: #526570; text-decoration: line-through; }
.cr-li.skip .cr-ck { background: #e2e8f0; border-color: #cbd5e1; color: #64748b; }
.cr-li.skip .cr-t { color: #526570; }
.cr-who { flex: none; max-width: 45%; text-align: right; font-size: 11px; color: var(--text-muted); line-height: 1.35; }
.cr-skip { flex: none; white-space: nowrap; border: 1px solid #cbd5e1; background: var(--surface); border-radius: 9px; padding: 5px 9px; font: inherit; font-size: 11.5px; font-weight: 800; color: #64748b; cursor: pointer; }
.cr-pop { flex-basis: 100%; display: grid; gap: 6px; background: #f8fafc; border: 1px solid var(--border); border-radius: 12px; padding: 10px; margin-bottom: 6px; }
.cr-pop b { font-size: 13px; }
.cr-in { min-height: 40px; border: 1px solid var(--border); border-radius: 10px; padding: 0 10px; font: inherit; font-size: 14px; background: var(--surface); color: var(--text); }
.cr-foot { flex: none; padding: 8px 12px calc(12px + env(safe-area-inset-bottom)); display: grid; gap: 8px; max-width: 600px; width: 100%; box-sizing: border-box; align-self: center; }
.cr-msg { background: #eff0ef; color: #303130; border-radius: 12px; padding: 11px; text-align: center; font-weight: 900; font-size: 14px; }
.cr-msg.ok { background: #dcfce7; color: #166534; }
.cr-row { display: flex; gap: 8px; justify-content: flex-end; }
.cr-mini { min-height: 44px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); color: var(--text); font: inherit; font-weight: 700; padding: 0 14px; cursor: pointer; }
.cr-mini.grow { flex: 1; }
.cr-go { min-height: 42px; border: none; border-radius: 10px; background: var(--accent); color: var(--on-accent); font: inherit; font-weight: 800; padding: 0 14px; cursor: pointer; }
.cr-err { margin: 0 14px; font-size: 12.5px; color: #b91c1c; font-weight: 700; }
</style>
