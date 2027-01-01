<script setup lang="ts">
/**
 * 進行中の業務の経過（詳細の中）: 1行ずつ、時刻と人つき（サーバーが刻む・足していくだけ）。ここを見れば引き継ぎがいらない。
 * 書いたついでに「このまま／待ちにする／済みにする」をその場で選べる。書けるのは見える人なら誰でも、状態を変えられるのは canProgress の人
 */
import { computed, nextTick, onMounted, ref } from 'vue'
import LinkText from './LinkText.vue'
import { addNote, canProgress, loadNotes, updateProgress, type Task, type TaskNote } from '../composables/useTasks.js'
import { finishWork } from '../composables/taskActions.js'
import { errorText } from '../utils/errorText.js'

const props = defineProps<{ task: Task }>()
const can = computed(() => canProgress(props.task))
const at = (iso: string | null | undefined) => { const d = new Date(iso ?? NaN); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
const notes = ref<TaskNote[]>([])
onMounted(async () => { notes.value = await loadNotes(props.task.id) })

const box = ref<HTMLTextAreaElement | null>(null), draft = ref(''), busy = ref(false), err = ref('')
const after = ref<'keep' | 'waiting' | 'done'>('keep'), wait = ref('')
const AFTER = [{ k: 'keep', label: 'このまま' }, { k: 'waiting', label: '待ちにする' }, { k: 'done', label: '済みにする' }] as const
async function send() {
  if (!draft.value.trim() || busy.value) return
  busy.value = true; err.value = ''
  try {
    const n = await addNote(props.task.id, draft.value)
    if (n) notes.value = [n, ...notes.value]
    draft.value = ''; writing.value = false
    if (can.value && after.value === 'waiting') updateProgress(props.task.id, { progress: 'waiting', waitNote: wait.value || props.task.waitNote })
    if (can.value && after.value === 'done') await finishWork(props.task)
    after.value = 'keep'; wait.value = ''
  } catch (e) { err.value = errorText(e, '書き込めませんでした。電波の届くところでもう一度') } finally { busy.value = false }
}
// 書く欄は、帯の「経過を書く」か、ここの「書く」で開く
const writing = ref(false)
async function write() { writing.value = true; await nextTick(); box.value?.scrollIntoView?.({ block: 'center' }); box.value?.focus() }
defineExpose({ write })
</script>

<template>
  <section v-if="notes.length || writing" class="wp-sec" aria-label="経過">
    <h3>経過<button v-if="!writing && !task.doneAt" type="button" class="pg-o" @click="write">書く</button></h3>
    <div v-if="writing && !task.doneAt" class="pg-w">
      <textarea ref="box" v-model="draft" rows="2" maxlength="300" placeholder="経過を書く（例：業者に電話。見積もりは明後日）" aria-label="経過"></textarea>
      <div v-if="draft.trim() && can" class="pg-a" role="group" aria-label="このあと">
        <button v-for="a in AFTER" :key="a.k" type="button" :aria-pressed="after === a.k" @click="after = a.k">{{ a.label }}</button>
      </div>
      <input v-if="draft.trim() && after === 'waiting'" v-model="wait" type="text" maxlength="60" placeholder="待っているもの" aria-label="待っているもの（経過）" />
      <div class="pg-b"><button type="button" @click="writing = false">キャンセル</button><button type="button" class="send" :disabled="!draft.trim() || busy" @click="send">保存</button></div>
    </div>
    <p v-if="err" class="err" role="alert">{{ err }}</p>
    <ol>
      <li v-for="n in notes" :key="n.id"><LinkText :text="n.body" /><small>{{ at(n.at) }} {{ n.by }}</small></li>
    </ol>
  </section>
</template>

<style scoped>
.pg-w { display: grid; gap: 8px; padding-top: 8px; }
textarea, input { width: 100%; box-sizing: border-box; min-height: 44px; padding: 9px 11px; border: 1.5px solid #7f9aa3; border-radius: 12px; background: #fff; color: var(--text); font: inherit; font-size: 16px; line-height: 1.5; }
.pg-a { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
button { min-height: 44px; border: 0; border-radius: 12px; background: var(--surface); color: var(--text); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
button[aria-pressed=true], .send { background: var(--accent); color: var(--on-accent); }
.pg-b { display: flex; justify-content: flex-end; gap: 8px; }
.pg-b button { padding: 0 18px; }
.pg-o { padding: 0 8px; background: none; }
.send:disabled { opacity: .45; cursor: default; }
ol { margin: 6px 0 0; padding: 0; list-style: none; }
li { padding: 9px 0; border-bottom: 1px solid #cfdde2; font-size: 14.5px; line-height: 1.5; overflow-wrap: anywhere; }
li small { display: block; font-size: 13px; color: #3f5a62; }
.err { margin: 6px 0 0; font-size: 13.5px; color: #a11d1d; }
</style>
