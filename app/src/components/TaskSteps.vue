<script setup lang="ts">
/**
 * 子タスク（やることの中の項目・User決定 2026-11-07・キャンバス「業務の追加」③）。
 * ✓ を付ける・足す・消す。直せるのは、そのやることを直せる人か済みにできる人
 * 「チェック表から」まとめて足すボタンはやめた（User決定 2026-11-11）
 */
import LineIcon from './LineIcon.vue'
import { ref, computed, nextTick } from 'vue'
import { updateProgress, canProgress, newStepId } from '../composables/useTasks.js'
import { useStepsToChecklist, saveStepsAsChecklist } from '../composables/stepsToChecklist.js'

const props = defineProps({ task: { type: Object, required: true } })
interface Step { id: string, text: string, done: boolean }
const steps = computed<Step[]>(() => props.task.steps ?? [])
const can = computed(() => canProgress(props.task))
const done = computed(() => steps.value.filter(s => s.done).length)
const draft = ref('')
// 1つも無いうちは見出しと「＋ 追加」だけ
const adding = ref(false), input = ref<HTMLInputElement | null>(null)
async function begin() { adding.value = true; await nextTick(); input.value?.focus() }

function _save(list: Step[]) { updateProgress(props.task.id, { steps: list }) }
function toggle(s: Step) { if (can.value) _save(steps.value.map(x => (x.id === s.id ? { ...x, done: !x.done } : x))) }
function add() {
  const text = draft.value.trim()
  if (!text || !can.value) return
  _save([...steps.value, { id: newStepId(), text, done: false }])
  draft.value = ''
}
function remove(s: Step) { if (can.value) _save(steps.value.filter(x => x.id !== s.id)) }
// 手で入れた子タスクをチェック表として残す（チェック表から付けたものには出さない・User 2026-11-19）
const canKeep = useStepsToChecklist(steps)
const kept = ref('')
async function keepAsChecklist() {
  const name = await saveStepsAsChecklist(steps.value, props.task.text)
  if (name) kept.value = `チェック表「${name}」に入れました`
}
</script>

<template>
  <div class="tst">
    <div class="tst-h"><b>子タスク</b><span v-if="steps.length">{{ done }} / {{ steps.length }}</span><button v-else-if="can && !adding" type="button" aria-label="子タスクを追加" @click="begin"><LineIcon name="plus" /> 追加</button></div>
    <div v-for="s in steps" :key="s.id" class="tst-r">
      <button type="button" :class="['tst-s', { ok: s.done }]" :disabled="!can" :aria-pressed="s.done" @click="toggle(s)">
        <i aria-hidden="true"><LineIcon v-if="s.done" name="check" /></i><span>{{ s.text }}</span>
      </button>
      <button v-if="can" type="button" class="tst-x" :aria-label="`${s.text}を消す`" @click="remove(s)"><LineIcon name="close" /></button>
    </div>
    <form v-if="can && (steps.length || adding)" class="tst-add" @submit.prevent="add">
      <input ref="input" v-model="draft" type="text" maxlength="100" aria-label="子タスク" placeholder="子タスク" />
      <button type="submit" :disabled="!draft.trim()" aria-label="子タスクを足す"><LineIcon name="plus" /></button>
    </form>
    <button v-if="canKeep" type="button" class="tst-keep" @click="keepAsChecklist">この子タスクをチェック表に入れる</button>
    <p v-if="kept" class="tst-kept" role="status">{{ kept }}</p>
  </div>
</template>

<style scoped>
.tst { display: grid; gap: 6px; padding: 4px 14px; border-radius: 14px; background: var(--surface, #fff); }
.tst > :last-child:not(.tst-h) { margin-bottom: 10px; }
.tst-h { display: flex; align-items: center; justify-content: space-between; min-height: 44px; font-size: 14px; font-weight: 700; }
.tst-h button { min-height: 44px; padding: 0 4px; border: 0; background: none; color: #303130; font: inherit; cursor: pointer; }
.tst-r { display: flex; gap: 4px; align-items: center; border-bottom: 1px solid #e6edf0; }
.tst-x { flex: none; width: 44px; min-height: 44px; border: none; border-radius: 12px; background: none; color: #8aa0a8; font-size: 14px; cursor: pointer; }
.tst-s { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0; border: none; background: none; font: inherit; text-align: left; color: var(--text); cursor: pointer; }
.tst-s:disabled { cursor: default; }
.tst-s i { flex: none; width: 22px; height: 22px; border-radius: 7px; display: grid; place-items: center; font-style: normal; font-size: 13px; font-weight: 900; color: #fff; background: #fff; box-shadow: inset 0 0 0 2px #cecfce; }
.tst-s.ok i { background: var(--accent); box-shadow: none; color: var(--on-accent); }
.tst-s span { flex: 1; font-size: 14px; font-weight: 700; }
.tst-s.ok span { color: #8aa0a8; text-decoration: line-through; }
.tst-add { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.tst-add input { flex: 1; min-width: 120px; min-height: 44px; border: 1.5px solid #d6e6ea; border-radius: 12px; padding: 0 12px; font: inherit; font-size: 16px; background: var(--surface); color: var(--text); }
.tst-add button { min-width: 44px; min-height: 44px; border: none; border-radius: 12px; background: #f3f4f3; color: #2f302f; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 4px; font: inherit; font-size: 13px; font-weight: 800; }
.tst-add button:disabled { opacity: .4; }
.tst-keep { justify-self: start; min-height: 44px; padding: 0 12px; border: 1px dashed #d6e6ea; border-radius: 10px; background: var(--surface); font: inherit; font-size: 13px; font-weight: 800; color: var(--primary, #2f3130); cursor: pointer; }
.tst-kept { margin: 0; font-size: 12.5px; font-weight: 700; color: #047857; }
</style>
