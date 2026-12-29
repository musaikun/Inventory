<script setup lang="ts">
/** 定期のこの回をスキップ（理由つき・率に数えない）と、その取り消し（UX-001・モックの skip）。対応する Worker のときだけ出す */
import { computed, ref } from 'vue'
import { EVERY, canSkipRun, canUnmark, markChecklistItem } from '../composables/useChecklists.js'
import { routineEnd } from '../composables/taskFeatures.js'
import { isRecord } from '../composables/configShape.js'
import { errorText } from '../utils/errorText.js'
import type { SlotRun } from '../services/checklistSchedule.js'

const props = defineProps<{ run: SlotRun }>()
const REASONS = ['実施不要', '他の業務で対応済み', '休業・臨時休業', '管理者の指示']
const open = ref(false), other = ref(''), busy = ref(false), err = ref('')
const first = computed(() => { const m = Object.values(props.run.marks).filter(isRecord).find(x => x.s === 'skip'); return m ?? null })
const canUndo = computed(() => routineEnd.value && props.run.skipped && canSkipRun(props.run.cl) && Object.values(props.run.marks).every(canUnmark))
async function send(state: 'skip' | null, reason = '') {
  if (busy.value) return
  if (state && !reason) { err.value = '理由を入力してください'; return }
  busy.value = true; err.value = ''
  try { await markChecklistItem(props.run.cl, { date: props.run.date, slot: props.run.slot }, EVERY, state, reason); open.value = false; other.value = '' }
  catch (e) { err.value = errorText(e, '保存できませんでした。電波の届くところでもう一度押してください') } finally { busy.value = false }
}
</script>

<template>
  <div v-if="run.skipped" class="rs">
    <p>スキップ{{ first?.reason ? `：${first.reason}` : '' }}</p>
    <button v-if="canUndo" type="button" :disabled="busy" @click="send(null)">スキップを取り消す</button>
    <p v-if="err" class="err" role="alert">{{ err }}</p>
  </div>
  <div v-else-if="canSkipRun(run.cl) && !run.complete" class="rs">
    <button type="button" :aria-expanded="open" @click="open = !open">この回をスキップ</button>
    <form v-if="open" @submit.prevent="send('skip', other.trim())">
      <p>まだの項目を見送ります。すべて見送った日は、やった率に数えません。</p>
      <button v-for="r in REASONS" :key="r" type="button" class="why" :disabled="busy" @click="send('skip', r)">{{ r }}</button>
      <label>その他<input v-model="other" type="text" maxlength="100" placeholder="理由" /></label>
      <button type="submit" class="why" :disabled="busy">入力した理由でスキップ</button>
      <p v-if="err" class="err" role="alert">{{ err }}</p>
    </form>
  </div>
</template>

<style scoped>
.rs { display: grid; gap: 6px; font-size: 14px; }
.rs p { margin: 0; color: #526570; }
.rs form { display: grid; gap: 6px; max-height: 46dvh; overflow-y: auto; }
.rs button { min-height: 44px; border: 0; background: none; color: #303130; font: inherit; font-weight: 700; text-align: left; padding: 0 4px; cursor: pointer; }
.rs .why { border: 1px solid var(--border, #d6e6ea); border-radius: 10px; background: var(--surface, #fff); padding: 0 12px; }
.rs label { display: grid; gap: 4px; font-weight: 700; }
.rs input { min-height: 44px; box-sizing: border-box; padding: 0 12px; border: 1px solid var(--border, #cad7db); border-radius: 10px; background: var(--surface, #fff); color: var(--text); font: inherit; font-size: 16px; }
.rs .err { color: #a43a35; }
.rs button:disabled { opacity: .5; }
</style>
