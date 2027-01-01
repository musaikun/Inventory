<script setup lang="ts">
import {extendedTasks} from '../composables/taskFeatures.js'
import TaskFiles from './TaskFiles.vue'
/**
 * やること・イベント1件のメモ（備考）。詳細の画面で見る（User 2026-11-30・2026-12-06）。
 * - 本文は改行どおりに出す。長ければ数行で畳み、押すと全部（アコーディオン・画面を崩さない）
 * - 本文を直せるのは作った人・オーナーと許された人（D-078・canNoteTask。ほかの人に「編集」は出さない）
 * - 追記はだれでも（見える人なら）。下に「だれが・いつ」付きで足していくだけで、足したものも直せない（経過 task_notes と同じ表）
 * - 進行中のシートは経過の欄を持つので、追記の欄は出さない（appends=false）
 */
import { ref, computed, nextTick, onMounted, watch } from 'vue'
import { canNoteTask, setTaskNote, TASK_NOTE_MAX, loadNotes, addNote } from '../composables/useTasks.js'
import LineIcon from './LineIcon.vue'
import { errorText } from '../utils/errorText.js'

const props = defineProps({
  task: { type: Object, required: true },
  appends: { type: Boolean, default: true },
})
const note = computed(() => props.task.note || '')
const canWrite = computed(() => canNoteTask(props.task))
const canAppend = computed(() => props.appends && !props.task.deletedAt && !props.task.kind)
const editing = ref(false)
const draft = ref('')
const ta = ref<HTMLTextAreaElement | null>(null)
const err = ref('')
// 長いメモは畳む（4行か120文字を超えたら）
const long = computed(() => note.value.length > 120 || note.value.split('\n').length > 4)
const openBody = ref(false)

function grow(el: unknown) {
  if (!(el instanceof HTMLElement)) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight + 2, Math.round(window.innerHeight * 0.45))}px`
}
async function start() {
  draft.value = note.value
  err.value = ''
  editing.value = true
  await nextTick()
  grow(ta.value)
  ta.value?.focus()
}
function save() {
  if (draft.value.trim() === note.value.trim()) { editing.value = false; return }
  if (setTaskNote(props.task.id, draft.value)) editing.value = false
  else err.value = 'メモを保存できませんでした（直せる人が変わったかもしれません）'
}

// ── 追記 ──
const adds = ref<{ id?: string, at: string, by?: string, body: string }[]>([])
const addDraft = ref('')
const adding = ref(false)
const addEl = ref<HTMLTextAreaElement | null>(null)
async function _loadAdds() {
  if (!props.appends) return
  try { adds.value = (await loadNotes(props.task.id)).slice().reverse() } catch { adds.value = [] }
}
onMounted(_loadAdds)
watch(() => props.task.id, _loadAdds)
async function append() {
  const text = addDraft.value.trim()
  if (!text || adding.value) return
  adding.value = true; err.value = ''
  try {
    const n = await addNote(props.task.id, text)
    if (n) adds.value = [...adds.value, n]
    addDraft.value = ''
    if (addEl.value) addEl.value.style.height = ''
  } catch (e) { err.value = errorText(e, '追記できませんでした') }
  adding.value = false
}
/** 帯の「メモ」: 本文を直せる人は書き始め、ほかの人は追記の欄へ */
const writable = computed(() => canWrite.value || canAppend.value)
async function write() {
  if (canWrite.value) await start()
  else addEl.value?.focus()
  ;(ta.value ?? addEl.value)?.scrollIntoView?.({ block: 'center' })
}
defineExpose({ write, writable })
const _when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
</script>

<template>
  <section v-if="note || canWrite || canAppend || adds.length" class="tm" aria-label="メモ">
    <header class="tm-h">
      <b><LineIcon name="note" tone /> メモ</b>
      <button v-if="canWrite && !editing" type="button" class="tm-ed" @click="start"><LineIcon v-if="!note" name="plus" /> {{ note ? '編集' : '書く' }}</button>
    </header>
    <template v-if="editing">
      <textarea
        ref="ta" v-model="draft" class="tm-in" rows="4" :maxlength="TASK_NOTE_MAX" aria-label="メモ"
        placeholder="細かいこと・手順・連絡先など" @input="grow(ta)"
      ></textarea>
      <div class="tm-row">
        <small class="tm-n">{{ draft.length }} / {{ TASK_NOTE_MAX }}</small>
        <button type="button" class="tm-cancel" @click="editing = false">キャンセル</button>
        <button type="button" class="tm-save" @click="save">保存</button>
      </div>
    </template>
    <template v-else-if="note">
      <p :class="['tm-body', { clamp: long && !openBody }]">{{ note }}</p>
      <button v-if="long" type="button" class="tm-more" :aria-expanded="openBody" @click="openBody = !openBody">{{ openBody ? '閉じる' : '全部見る' }}</button>
    </template>
    <ul v-if="adds.length" class="tm-adds" aria-label="追記">
      <li v-for="a in adds" :key="a.id || a.at"><small>{{ a.by || '—' }} ・ {{ _when(a.at) }}</small><p>{{ a.body }}</p></li>
    </ul>
    <div v-if="canAppend && !editing" class="tm-add">
      <textarea ref="addEl" v-model="addDraft" rows="1" maxlength="300" aria-label="メモに追記" placeholder="追記する" @input="grow(addEl)"></textarea>
      <button type="button" class="tm-save" :disabled="!addDraft.trim() || adding" @click="append">追記</button>
    </div>
    <p v-if="err" class="tm-err" role="alert">{{ err }}</p>
  </section>
  <TaskFiles v-if="extendedTasks && !task.kind && !task.deletedAt" :id="String(task.id)" :editable="canWrite" />
</template>

<style scoped>
.tm { display: grid; gap: 6px; padding: 4px 14px 12px; border-radius: 14px; background: var(--surface, #fff); }
.tm-h { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.tm-h b { display: inline-flex; align-items: center; gap: 5px; min-height: 44px; font-size: 14px; font-weight: 700; color: var(--text); }
.tm-ed { border: 0; background: none; color: #303130; padding: 0 4px; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; min-height: 44px; }
.tm-body { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14.5px; line-height: 1.65; color: #12303a; max-height: 40vh; overflow-y: auto; }
.tm-body.clamp { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; max-height: none; }
.tm-more { justify-self: start; border: none; background: none; min-height: 44px; padding: 0; font: inherit; font-size: 13px; font-weight: 800; color: #5b6f78; cursor: pointer; }
.tm-adds { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; border-top: 1px dashed #cfdde1; padding-top: 6px; }
.tm-adds small { font-size: 12px; font-weight: 800; color: #5b6f78; }
.tm-adds p { margin: 1px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; line-height: 1.55; color: #12303a; }
.tm-add { display: flex; gap: 6px; align-items: flex-end; }
.tm-add textarea { flex: 1; min-width: 0; box-sizing: border-box; min-height: 44px; border: 1px solid #cfdde1; border-radius: 10px; padding: 8px 10px; font: inherit; font-size: 16px; line-height: 1.5; background: #fff; color: var(--text); resize: none; overflow-wrap: anywhere; }
.tm-add .tm-save:disabled { opacity: .45; cursor: default; }
.tm-in { width: 100%; box-sizing: border-box; min-height: 96px; border: 1px solid #cfdde1; border-radius: 10px; padding: 8px 10px; font: inherit; font-size: 16px; line-height: 1.6; background: #fff; color: var(--text); resize: none; }
.tm-row { display: flex; align-items: center; gap: 8px; }
.tm-n { margin-right: auto; font-size: 12px; font-weight: 700; color: #5b6f78; font-variant-numeric: tabular-nums; }
.tm-cancel { min-height: 44px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); color: var(--text); font: inherit; font-size: 13px; font-weight: 700; padding: 0 12px; cursor: pointer; }
.tm-save { min-height: 44px; border: none; border-radius: 10px; background: var(--grad-btn); color: var(--on-grad); font: inherit; font-size: 14px; font-weight: 800; padding: 0 18px; cursor: pointer; }
.tm-err { margin: 0; font-size: 12px; font-weight: 700; color: #b91c1c; }
</style>
