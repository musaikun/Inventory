<script setup lang="ts">
/**
 * 繰り返し（と1回だけのチェック表）の詳細（UX-001・User 2027-01-01）。ホーム・カレンダー・業務管理・記録のどこから押しても、この1つの画面が開く。
 * - その回の項目に✓を付ける。誰がいつ付けたかを項目ごとに出す（時刻はサーバーが刻む）。「スキップ」は理由つきで今日はなし（済みに数える）
 * - 外せるのは付けた人がその日のうち（管理者はいつでも）。先の日は見るだけ
 * - 日を渡されなければ今日。今日が予定の日でなければ、項目を見るだけ
 */
import { computed, onUnmounted, ref, watch } from 'vue'
import WorkPage from './WorkPage.vue'
import WorkItems, { type WorkItem } from './WorkItems.vue'
import RoutineDetailSheets, { type RoutineSheet } from './RoutineDetailSheets.vue'
import TaskFiles from './TaskFiles.vue'
import CopyDatesSheet from './CopyDatesSheet.vue'
import { type Checklist, canEditChecklist, canMarkChecklist, canReviseChecklist, canSkipRun, canUnmark, checklistRuns, checklists, dayOf, markChecklistItem, runOf, CL_ITEM_MAX } from '../composables/useChecklists.js'
import { canReopenRun, copyRoutine, finishRun, reopenRun, whoOfRoutine } from '../composables/routineActions.js'
import { canAddTemplate } from '../composables/useTemplates.js'
import { favOfRoutine, sheetOf } from '../composables/workLinks.js'
import { workDock, type WorkOpen, type WorkUses } from '../composables/workDock.js'
import { askText } from '../composables/askConfirm.js'
import { can } from '../composables/useAuth.js'
import { isRecord } from '../composables/configShape.js'
import { checklistHistory, isSimple, repeatKind, whenLabel, WHOLE } from '../services/checklistSchedule.js'
import { routineState } from '../services/routineList.js'
import { localDateKey } from '../utils/localDate.js'
import { errorText } from '../utils/errorText.js'

const props = withDefaults(defineProps<{ id: string, date?: string, runSlot?: string }>(), { date: '', runSlot: undefined })
const emit = defineEmits<{ close: [], open: [x: WorkOpen], add: [req: Record<string, unknown>] }>()
const cl = computed(() => checklists.value.find(c => c.id === props.id))
watch(cl, v => { if (!v) emit('close') })

// ── 見ている回 ──
const today = localDateKey(), date = computed(() => props.date || today)
const slots = computed(() => (cl.value ? dayOf(cl.value, date.value)?.slots ?? [] : []))
// 開いたときの回: 渡された回、無ければまだの回。済みにしても次の回へは動かない
const picked = ref(props.runSlot ?? (slots.value.find(s => !s.complete) ?? slots.value[0])?.slot)
const slot = computed(() => picked.value ?? slots.value[0]?.slot ?? '')
const run = computed(() => (cl.value ? runOf(cl.value, date.value, slot.value) : null))
const simple = computed(() => isSimple(cl.value)), repeats = computed(() => repeatKind(cl.value) !== 'none')
const future = computed(() => date.value > today), canMark = computed(() => !!run.value && !future.value && canMarkChecklist(cl.value))
const mark = (id: string): Record<string, unknown> | null => { const m = run.value?.marks[id]; return isRecord(m) ? m : null }
const hm = (iso: unknown) => { if (typeof iso !== 'string') return ''; const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
const said = (id: string) => { const m = mark(id); return m ? [m.s === 'skip' ? `スキップ${m.reason ? `（${String(m.reason)}）` : ''}` : '', m.by, hm(m.at)].filter(Boolean).join(' ') : '' }
const own = computed(() => (Array.isArray(cl.value?.items) ? cl.value.items.filter(isRecord) : []))
const items = computed((): WorkItem[] => (run.value?.items ?? own.value).map(it => {
  const id = String(it.id), m = mark(id)
  return { id, text: String(it.text ?? ''), sub: said(id), state: m ? (m.s === 'skip' ? 'skip' : 'done') : '', tick: canMark.value }
}))

// ── 行 ──
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const md = (k: string) => { const d = new Date(`${k}T00:00:00`); return `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）` }
const ended = computed(() => routineState(cl.value, today) === 2)
const rows = computed(() => {
  const c = cl.value, out: { k: string, v: string }[] = []
  if (!c) return out
  out.push({ k: repeats.value ? '繰り返し' : '日付', v: whenLabel(c) })
  if (repeats.value && typeof c.endDate === 'string' && c.endDate && !ended.value) out.push({ k: '終わる日', v: md(c.endDate) })
  if (run.value && (date.value !== today || slots.value.length > 1)) out.push({ k: 'この回', v: [md(date.value), slot.value].filter(Boolean).join(' ') })
  out.push({ k: '担当', v: c.assign === 'person' ? String(c.assigneeName || '（名前なし）') : '誰でも' })
  if (simple.value && run.value?.filled) out.push({ k: '済み', v: said(WHOLE) })
  return out
})
const notice = computed(() => {
  if (cl.value?.paused) return '一時停止中です。再開するまで出しません'
  if (ended.value) return repeats.value ? 'この繰り返しは終了しました' : ''
  if (!run.value) return '今日は予定の日ではありません'
  if (run.value.skipped) return 'この回はスキップしました'
  return future.value ? 'その日になったら✓を付けられます' : canMark.value ? '' : '✓を付けられるのは、担当の人と管理者だけです'
})

// ── 操作 ──
const err = ref(''), busy = ref(false)
async function act(fn: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true; err.value = ''
  try { await fn() } catch (e) { err.value = errorText(e, '保存できませんでした。電波の届くところでもう一度押してください') } finally { busy.value = false }
}
const put = (id: string, state: string | null, why = '') => act(async () => { if (cl.value) await markChecklistItem(cl.value, { date: date.value, slot: slot.value }, id, state, why) })
function tick(id: string) {
  const m = mark(id)
  if (m && !canUnmark(m)) { err.value = '外せるのは、付けた人がその日のうちだけです（それ以降は管理者）'; return }
  void put(id, m ? null : 'done')
}
async function none(id: string) {
  const why = await askText({ title: 'この項目をスキップ', body: `「${items.value.find(x => x.id === id)?.text ?? ''}」を、この回はやらないことにします。済みに数えます。`, placeholder: '理由（書かなくてもかまいません）', maxLength: CL_ITEM_MAX, allowEmpty: true, ok: 'スキップする' })
  if (why !== null) await put(id, 'skip', why.trim())
}

const sheet = ref<RoutineSheet | ''>(''), copying = ref(false)
const open = (k: RoutineSheet) => () => { sheet.value = k }
const times = computed(() => (cl.value ? checklistHistory(cl.value, checklistRuns.value, { days: 60 }).filter(h => h.status === 'done').length : 0))
const finish = computed(() => {
  const r = run.value
  if (!r || !canMark.value || r.skipped) return undefined
  if (r.complete) return canReopenRun(r) ? () => act(() => reopenRun(r)) : undefined
  return () => act(() => finishRun(r))
})
const skippable = computed(() => !!run.value && repeats.value && !future.value && canSkipRun(cl.value) && (run.value.skipped || !run.value.complete))
const editable = computed(() => canReviseChecklist(cl.value) && !ended.value)
function links(c: Checklist): WorkUses {
  const fav = favOfRoutine(c), on = sheetOf(own.value), n = own.value.length
  return {
    fav: { sub: fav ? '登録済み' : '入れる', on: !!fav, run: fav || canAddTemplate.value ? open('fav') : undefined },
    repeat: { sub: repeats.value ? whenLabel(c) : '1回だけ', on: repeats.value, run: open('repeat') },
    sheet: { sub: on?.name ?? (n ? `${n}項目` : '付ける'), on: !!on, run: on || editable.value ? open('sheet') : undefined },
  }
}
const dock = computed(() => {
  const c = cl.value, done = !!run.value?.complete && !run.value.skipped, mine = canEditChecklist(c)
  if (!c) return workDock({})
  return workDock({
    done: { label: !done ? '済みにする' : finish.value ? '済みを戻す' : '済み', pressed: done, run: finish.value },
    later: { label: 'スキップ', icon: 'arrow', pressed: !!run.value?.skipped, run: skippable.value ? open('skip') : undefined },
    log: { sub: times.value ? `${times.value}回` : '', run: open('log') },
    edit: { run: editable.value ? () => emit('add', { editOf: c }) : undefined },
    ...links(c),
    set: { sub: c.paused ? '停止中' : '', run: mine && !ended.value && repeats.value ? open('set') : undefined },
    copy: { run: can('task.create') ? () => { copying.value = true } : undefined },
    end: { run: mine ? open('end') : undefined },
  })
})

const msg = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
function say(m: string) { msg.value = m; clearTimeout(timer); timer = setTimeout(() => { msg.value = '' }, 2600) }
onUnmounted(() => clearTimeout(timer))
function doCopy(x: { dates: string[], who: string }) { copying.value = false; const c = cl.value; if (c) void act(async () => say(`${await copyRoutine(c, slot.value, x)}日にコピーしました`)) }
function go(x: WorkOpen) { sheet.value = ''; emit('open', x) }
</script>

<template>
  <WorkPage
    v-if="cl" :icon="repeats ? 'repeat' : 'list-checks'" :kind="repeats ? '繰り返し' : 'チェック表'" :title="String(cl.name ?? '')" :done="!!run?.complete && !run.skipped" :rows="rows"
    :tiles="dock.tiles" :groups="dock.groups" @close="emit('close')"
  >
    <p v-if="notice" class="note">{{ notice }}</p>
    <div v-if="slots.length > 1" class="slots" role="group" aria-label="回">
      <button v-for="s in slots" :key="s.slot" type="button" :aria-pressed="s.slot === slot" @click="picked = s.slot">{{ s.slot }}{{ s.complete ? ' 済み' : '' }}</button>
    </div>
    <p v-if="err" class="err" role="alert">{{ err }}</p>
    <WorkItems v-if="!simple" title="項目" :count="run ? `${run.filled} / ${run.total}` : String(items.length)" :items="items" :skippable="canMark" @pick="tick" @skip="none" />
    <TaskFiles :id="cl.id" of="routine" :editable="canReviseChecklist(cl) && !ended" />
    <RoutineDetailSheets v-if="sheet" :cl="cl" :run="run" :open="sheet" @close="sheet = ''" @go="go" @say="say" @edit="emit('add', { editOf: cl, kind: 'repeat' })" />
    <CopyDatesSheet v-if="copying" :title="String(cl.name ?? '')" :sub="whenLabel(cl)" :source="date" :who="whoOfRoutine(cl)" :everyone="false" @close="copying = false" @copy="doCopy" />
    <Teleport to="body"><Transition name="toast"><div v-if="msg" class="toast" data-type="success" role="status">{{ msg }}</div></Transition></Teleport>
  </WorkPage>
</template>

<style scoped>
.note { margin: 10px 0 0; padding: 9px 12px; border-radius: 12px; background: #dfe8f8; font-size: 14px; font-weight: 700; }
.slots { display: flex; gap: 6px; margin-top: 10px; overflow-x: auto; }
.slots button { flex: none; min-height: 44px; padding: 0 16px; border: 0; border-radius: 12px; background: var(--surface); color: var(--text); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
.slots button[aria-pressed=true] { background: #24458c; color: #fff; }
.err { margin: 8px 0 0; font-size: 13.5px; color: #a11d1d; }
</style>
