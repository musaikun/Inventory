<script setup>
/**
 * やること1件のメモ（備考）を、詳細のシートで見る・直す（User 2026-11-30）。
 * 以前は一覧の行に小さく出るだけで、長いと読みにくく、進行中のシートには出ていなかった。
 * - 全文を改行どおりに出す。直せる人（作った人・管理者・担当など＝canNoteTask）は「編集」でその場で直す
 * - 済んだものは見るだけ（記録として固める・サーバーも同じ規則）
 * - 直せない人で、メモが無ければ欄ごと出さない
 */
import { ref, computed, nextTick } from 'vue'
import { canNoteTask, setTaskNote, TASK_NOTE_MAX } from '../composables/useTasks.js'
import LineIcon from './LineIcon.vue'

const props = defineProps({ task: { type: Object, required: true } })
const note = computed(() => props.task.note || '')
const canWrite = computed(() => canNoteTask(props.task))
const editing = ref(false)
const draft = ref('')
const ta = ref(null)
const err = ref('')

function grow() {
  const el = ta.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight + 2, Math.round(window.innerHeight * 0.45))}px`
}
async function start() {
  draft.value = note.value
  err.value = ''
  editing.value = true
  await nextTick()
  grow()
  ta.value?.focus()
}
function save() {
  if (draft.value.trim() === note.value.trim()) { editing.value = false; return }
  if (setTaskNote(props.task.id, draft.value)) editing.value = false
  else err.value = 'メモを保存できませんでした（直せる人が変わったかもしれません）'
}
</script>

<template>
  <section v-if="note || canWrite" class="tm" aria-label="メモ">
    <header class="tm-h">
      <b><LineIcon name="note" /> メモ</b>
      <button v-if="canWrite && !editing" type="button" class="tm-ed" @click="start">{{ note ? '編集' : '＋ 書く' }}</button>
    </header>
    <template v-if="editing">
      <textarea
        ref="ta" v-model="draft" class="tm-in" rows="4" :maxlength="TASK_NOTE_MAX" aria-label="メモ"
        placeholder="細かいこと・手順・連絡先など" @input="grow"
      ></textarea>
      <div class="tm-row">
        <small class="tm-n">{{ draft.length }} / {{ TASK_NOTE_MAX }}</small>
        <button type="button" class="tm-cancel" @click="editing = false">やめる</button>
        <button type="button" class="tm-save" @click="save">保存</button>
      </div>
      <p v-if="err" class="tm-err" role="alert">{{ err }}</p>
    </template>
    <p v-else-if="note" class="tm-body">{{ note }}</p>
    <button v-else type="button" class="tm-empty" @click="start">メモはまだありません。押して書く</button>
  </section>
</template>

<style scoped>
.tm { display: grid; gap: 6px; padding: 10px 12px; border-radius: 14px; background: #fffbeb; border: 1px solid #fde68a; }
.tm-h { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.tm-h b { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 900; color: #92400e; letter-spacing: .04em; }
.tm-ed { border: 1px solid #fcd34d; background: #fff; color: #92400e; border-radius: 9px; padding: 4px 12px; font: inherit; font-size: 12.5px; font-weight: 800; cursor: pointer; min-height: 32px; }
.tm-body { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14.5px; line-height: 1.65; color: #3f3215; max-height: 40vh; overflow-y: auto; }
.tm-empty { justify-self: start; border: none; background: none; padding: 2px 0; font: inherit; font-size: 13px; color: #a16207; cursor: pointer; }
.tm-in { width: 100%; box-sizing: border-box; min-height: 96px; border: 1px solid #fcd34d; border-radius: 10px; padding: 8px 10px; font: inherit; font-size: 15px; line-height: 1.6; background: #fff; color: var(--text); resize: none; }
.tm-row { display: flex; align-items: center; gap: 8px; }
.tm-n { margin-right: auto; font-size: 11px; font-weight: 700; color: #a16207; font-variant-numeric: tabular-nums; }
.tm-cancel { min-height: 38px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); color: var(--text); font: inherit; font-size: 13px; font-weight: 700; padding: 0 12px; cursor: pointer; }
.tm-save { min-height: 38px; border: none; border-radius: 10px; background: var(--grad-btn); color: var(--on-grad); font: inherit; font-size: 14px; font-weight: 800; padding: 0 18px; cursor: pointer; }
.tm-err { margin: 0; font-size: 12px; font-weight: 700; color: #b91c1c; }
</style>
