<script setup lang="ts">
/** 店の休業日（UX-001・0068）: 毎週の曜日と、臨時の休み。業務管理の「繰り返し」に1行で置き、変えるのは上に開くページ（一覧の位置を動かさない）。変えるのは管理者、ほかの人には決まっているときだけ見せる */
import { computed, ref } from 'vue'
import { isAdmin } from '../composables/useAuth.js'
import { closedDays, saveClosedDays } from '../composables/useChecklists.js'
import { routinePlan } from '../composables/taskFeatures.js'
import { closedWeek, withWeek, type ClosedDays } from '../../../shared/closedDays.js'
import { validBreaks } from '../../../shared/routineBreaks.js'
import { localDateKey } from '../utils/localDate.js'
import { errorText } from '../utils/errorText.js'
import LineIcon from './LineIcon.vue'
import WorkSheet from './WorkSheet.vue'

const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const today = localDateKey()
const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`
const span = ([a, b]: [string, string]) => (a === b ? md(a) : `${md(a)}〜${md(b)}`)
const week = computed(() => closedWeek(closedDays.value, today).split(',').filter(Boolean).map(Number))
const coming = computed(() => closedDays.value.dates.filter(([, b]) => b >= today).sort((a, b) => a[0].localeCompare(b[0])))
const line = computed(() => [week.value.length ? `毎週 ${week.value.map(n => WEEK[n]).join('・')}` : '', coming.value.length ? `臨時 ${coming.value.slice(0, 2).map(span).join('、')}${coming.value.length > 2 ? ` ほか${coming.value.length - 2}件` : ''}` : ''].filter(Boolean).join(' ・ '))
const open = ref(false)
const from = ref(today), until = ref(''), busy = ref(false), err = ref('')
async function save(next: ClosedDays) {
  if (busy.value) return
  busy.value = true; err.value = ''
  try { await saveClosedDays(next) } catch (e) { err.value = errorText(e, '保存できませんでした') } finally { busy.value = false }
}
const now = (): ClosedDays => ({ week: closedDays.value.week, dates: closedDays.value.dates })
function toggle(n: number) {
  const days = (week.value.includes(n) ? week.value.filter(x => x !== n) : [...week.value, n]).sort((a, b) => a - b)
  void save(withWeek(now(), today, days.join(',')))
}
async function add() {
  const v = now(), dates: [string, string][] = [...v.dates, [from.value, until.value || from.value]]
  if (!from.value || from.value < today || !validBreaks(dates)) { err.value = '今日以降の日を選んでください（終わりの日は始まりの日より後。100件まで）'; return }
  await save({ ...v, dates })
  if (!err.value) until.value = ''
}
const drop = (x: [string, string]) => { const v = now(); void save({ ...v, dates: v.dates.filter(d => d[0] !== x[0] || d[1] !== x[1]) }) }
</script>

<template>
  <component :is="isAdmin ? 'button' : 'div'" v-if="routinePlan && (isAdmin || line)" :type="isAdmin ? 'button' : undefined" class="sc" @click="open = isAdmin">
    <span>店の休業日<small>{{ line || '決めていません' }}</small></span><LineIcon v-if="isAdmin" name="right" />
  </component>
  <WorkSheet v-if="open && isAdmin" title="店の休業日" page @close="open = false">
    <div class="sc-in">
      <h4>毎週の休み</h4>
      <div class="sc-w" role="group" aria-label="毎週の休み">
        <button v-for="(w, i) in WEEK" :key="w" type="button" :aria-pressed="week.includes(i)" :disabled="busy" @click="toggle(i)">{{ w }}</button>
      </div>
      <div v-for="x in coming" :key="x.join()" class="sc-d"><span>{{ span(x) }}</span><button type="button" :disabled="busy" :aria-label="`${span(x)}の休みを外す`" @click="drop(x)">外す</button></div>
      <label>臨時の休み（始まりの日）<input v-model="from" type="date" :min="today" /></label>
      <label>終わりの日（1日だけなら空欄）<input v-model="until" type="date" :min="from || today" /></label>
      <button type="button" class="sc-a" :disabled="busy" @click="add">臨時の休みを追加</button>
      <p>休業日は繰り返しの業務を出しません。休みの日にも行うものは、その業務の「店の休業日にも出す」を入れてください。過ぎた日の記録は変わりません。</p>
      <p v-if="err" class="err" role="alert">{{ err }}</p>
    </div>
  </WorkSheet>
</template>

<style scoped>
.sc { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 56px; margin-top: 8px; padding: 4px 0; box-sizing: border-box; border: 0; border-bottom: 1px solid #cfdde2; background: none; color: var(--text); font: inherit; font-size: 15px; font-weight: 700; text-align: left; }
button.sc { cursor: pointer; }
.sc span { flex: 1; min-width: 0; } .sc small { display: block; font-size: 13px; font-weight: 500; color: #3f5a62; } .sc :deep(svg) { color: #6f868e; }
.sc-in { display: grid; gap: 8px; }
.sc-w { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; }
.sc-in button { min-height: 44px; border: 0; border-radius: 10px; background: #e5ecef; color: #303130; font: inherit; font-weight: 700; cursor: pointer; }
.sc-w button[aria-pressed=true] { background: var(--accent); color: var(--on-accent); }
.sc-in button:disabled { opacity: .5; }
.sc-d { display: flex; align-items: center; justify-content: space-between; min-height: 48px; font-weight: 700; }
.sc-in .sc-d button { background: none; color: #303130; padding: 0; }
.sc-in label { display: grid; gap: 4px; margin-top: 8px; font-weight: 700; }
.sc-in input { min-height: 44px; box-sizing: border-box; padding: 0 12px; border: 1px solid var(--border, #cad7db); border-radius: 10px; background: var(--surface, #fff); color: var(--text); font: inherit; font-size: 16px; }
.sc-in p { margin: 0 0 10px; font-size: 13px; color: #526570; }
.sc-in .err { color: #a43a35; }
</style>
