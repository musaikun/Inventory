<script setup lang="ts">
/** 定期の終了（今回を最後に・今回から・日を指定）と、出し方（スキップを許すか・店の休業日。part で置く場所を分ける）。UX-001・モックの end・allowSkip。過去の記録は残る */
import { computed, ref } from 'vue'
import { routinePlan } from '../composables/taskFeatures.js'
import { setRoutineOption, type Checklist } from '../composables/useChecklists.js'
import { askConfirm } from '../composables/askConfirm.js'
import { localDateKey } from '../utils/localDate.js'
import { errorText } from '../utils/errorText.js'

const props = defineProps<{ cl: Checklist, part: 'end' | 'options' }>()
const today = localDateKey()
const day = (n: number) => { const d = new Date(`${today}T00:00:00`); d.setDate(d.getDate() + n); return localDateKey(d) }
const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`
const end = computed(() => (typeof props.cl.endDate === 'string' ? props.cl.endDate : ''))
const last = ref(today), busy = ref(false), err = ref('')
async function save(fields: { endDate?: string, allowSkip?: boolean, onClosed?: boolean }, title = '', body = '') {
  if (busy.value || (title && !await askConfirm({ title, body, ok: '終了する' }))) return
  busy.value = true; err.value = ''
  try { await setRoutineOption(props.cl.id, fields) } catch (e) { err.value = errorText(e, '保存できませんでした') } finally { busy.value = false }
}
function until() {
  if (!last.value || last.value < today) { err.value = '今日以降を選んでください'; return }
  void save({ endDate: last.value })
}
</script>

<template>
  <div class="re">
    <template v-if="part === 'options'">
    <label class="re-ck"><input type="checkbox" :checked="cl.allowSkip !== false" :disabled="busy" @change="save({ allowSkip: cl.allowSkip === false })" />担当者のスキップを許可</label>
    <label v-if="routinePlan" class="re-ck"><input type="checkbox" :checked="cl.onClosed === true" :disabled="busy" @change="save({ onClosed: cl.onClosed !== true })" />店の休業日にも出す</label>
    </template>
    <template v-else-if="end">
      <p>{{ md(end) }}{{ end < today ? 'で終了しました' : 'の分まで出します' }}</p>
      <button type="button" :disabled="busy" @click="save({ endDate: '' })">終了を取り消す</button>
    </template>
    <details v-else>
      <summary><span>繰り返しを終了<small>この先は出しません。「終了済み」に移ります</small></span></summary>
      <button type="button" :disabled="busy" @click="save({ endDate: today }, '今日を最後に終了しますか？', '過去の記録は残ります。')">今日を最後に終了</button>
      <button type="button" :disabled="busy" @click="save({ endDate: day(-1) }, '今日から終了しますか？', 'まだ手を付けていない今日の分も出なくなります。過去の記録は残ります。')">今日から終了</button>
      <label>終了日を指定<input v-model="last" type="date" :min="today" /></label>
      <button type="button" :disabled="busy" @click="until">この日までで終了</button>
    </details>
    <p v-if="err" class="err" role="alert">{{ err }}</p>
  </div>
</template>

<style scoped src="./routineStop.css"></style>
<style scoped>
.re { font-size: 14px; }
.re-ck { display: flex; align-items: center; gap: 10px; min-height: 44px; font-weight: 700; }
.re-ck input { width: 20px; height: 20px; }
.re p { margin: 4px 0; }
.re details label { display: grid; gap: 4px; margin: 4px 0; }
.re input[type=date] { min-height: 44px; box-sizing: border-box; padding: 0 12px; border: 1px solid var(--border, #cad7db); border-radius: 10px; background: var(--surface, #fff); color: var(--text); font: inherit; font-size: 16px; }
.re button { min-height: 44px; line-height: 44px; border: 0; padding: 0; background: none; color: #096778; font: inherit; font-weight: 700; line-height: 44px; text-align: left; cursor: pointer; }
.re details button { display: block; }
.re .err { color: #a43a35; }
.re button:disabled { opacity: .5; }
</style>
