<script setup lang="ts">
/** 全員完了の繰り返しの詳細（UX-001・0069）。業務管理の「繰り返し」の行から開く（行は WorkHub が並べる）。これまでの回・対象者の変更・終了・添付。変えられるのは作った人と管理者 */
import LineIcon from './LineIcon.vue'
import { computed, ref } from 'vue'
import { isAdmin, staffNames } from '../composables/useAuth.js'
import { askConfirm } from '../composables/askConfirm.js'
import { useGroupTasks } from '../composables/useGroupTasks.js'
import { workDock } from '../composables/workDock.js'
import { pastDays, type GroupRule } from '../services/groupRepeat.js'
import { groupEnded } from '../../../shared/groupRepeat.js'
import { repeatWords } from '../services/repeatWords.js'
import { localDateKey } from '../utils/localDate.js'
import { clock } from '../services/ownDetails.js'
import LinkText from './LinkText.vue'
import WorkItems from './WorkItems.vue'
import TaskFiles from './TaskFiles.vue'
import WorkPage from './WorkPage.vue'
import WorkSheet from './WorkSheet.vue'
import FormPage from './FormPage.vue'

const openId = ref(''), ids = ref<string[]>([])
const { items, rules, closed, tried, failed, load, busy, error, save } = useGroupTasks(() => { openId.value = '' })
const today = localDateKey()

const target = computed(() => rules.value.find(r => r.id === openId.value))
const ended = computed(() => !!target.value && groupEnded(target.value, today))
const past = computed(() => (target.value ? pastDays(target.value, closed.value, items.value, today) : []))
const doneCount = computed(() => past.value.filter(x => x.percent === 100).length)
const sheet = ref<'' | 'members' | 'end'>('')
// 今いる人だけを選んだ状態で開く（退職・停止した人は次の回から対象に入らない）
function open(r: GroupRule) { error.value = ''; openId.value = r.id; ids.value = (r.ids ?? []).filter(id => staffNames.value.some(p => p.id === id)) }
defineExpose({ rules, open, tried, failed, load })
const changed = computed(() => [...ids.value].sort().join() !== [...(target.value?.ids ?? [])].sort().join())
async function members(r: GroupRule) { if (await save({ op: 'members', id: r.id, version: r.version, ids: ids.value })) sheet.value = '' }
async function end(r: GroupRule) {
  if (await askConfirm({ title: 'この繰り返しを終了しますか？', body: `「${r.text}」は今日から出なくなります（今日の分を誰かが付けていれば、その回は残ります）。これまでの記録は残ります。元に戻すことはできません。`, ok: '終了する', danger: true })
    && target.value?.id === r.id && await save({ op: 'end', id: r.id, version: r.version })) sheet.value = ''
}
const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`
const dock = computed(() => {
  const r = target.value, on = !!r && r.editable && !ended.value
  return workDock({
    edit: { sub: '対象者', run: on ? () => { sheet.value = 'members' } : undefined },
    repeat: { sub: r ? repeatWords(r.start, r.repeat) : '', on: true },
    end: { run: on ? () => { sheet.value = 'end' } : undefined },
  })
})
const rows = computed(() => { const r = target.value; return r ? [{ k: '繰り返し', v: repeatWords(r.start, r.repeat) }, { k: '期間', v: `${r.start.replaceAll('-', '/')}から${r.end ? ` ${r.end.replaceAll('-', '/')}${ended.value ? 'で終了' : 'まで'}` : ''}` }, ...(r.time ? [{ k: '時刻', v: clock(r) }] : []), ...(r.ids ? [{ k: '対象者', v: `${r.ids.length}人` }] : [])] : [] })
</script>

<template>
  <WorkPage v-if="target" icon="repeat" kind="繰り返し（全員完了）" :title="target.text" :rows="rows" :tiles="dock.tiles" :groups="dock.groups" @close="openId = ''">
    <p v-if="error" role="alert">{{ error }}</p>
    <section v-if="past.length" class="wp-sec" aria-label="これまでの回">
      <h3>この30日 <small>全員完了 {{ doneCount }} / {{ past.length }}回</small></h3>
      <ul><li v-for="x in past" :key="x.day" :class="{ ok: x.percent === 100 }"><span>{{ md(x.day) }}</span><b><LineIcon v-if="x.percent === 100" name="check" /><template v-else>{{ x.percent }}%</template></b></li></ul>
    </section>
    <WorkItems v-if="target.steps?.length" title="サブタスク" :items="target.steps" />
    <section v-if="target.note" class="wp-sec" aria-label="メモ"><h3>メモ</h3><p class="wp-note"><LinkText :text="target.note" /></p></section>
    <TaskFiles :id="target.id" of="group" :editable="target.editable && !ended" />
    <p v-if="!target.editable && !ended && !isAdmin" class="hint">対象者の変更・終了は、作った人と管理者ができます。</p>
    <FormPage v-if="sheet === 'members'" icon="users" title="対象者を編集" ok="保存" :busy="busy" :disabled="!changed || ids.length < 2 || ids.length > 100" :err="error" @close="sheet = ''" @submit="members(target)">
      <p>{{ ids.length }}人を選んでいます。まだ誰も付けていない回から効きます。</p>
      <div class="wf-sg n2" role="group" aria-label="対象者"><button v-for="p in staffNames" :key="p.id" type="button" :aria-pressed="ids.includes(p.id)" :disabled="busy" @click="ids = ids.includes(p.id) ? ids.filter(x => x !== p.id) : [...ids, p.id]">{{ p.name }}</button></div>
    </FormPage>
    <WorkSheet v-if="sheet === 'end'" title="終わらせる" @close="sheet = ''">
      <button type="button" class="l del" :disabled="busy" @click="end(target)">この繰り返しを終了する<small>今日から出なくなります。これまでの記録は残ります</small></button>
    </WorkSheet>
  </WorkPage>
</template>

<style scoped>
[role=alert] { margin: 8px 0 0; color: #a43a35; }
.hint { font-size: 13.5px; color: #3f5a62; }
ul { list-style: none; margin: 10px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(52px, 1fr)); gap: 5px; }
li { display: grid; justify-items: center; padding: 5px 2px; border-radius: 10px; background: #fbeae8; color: #8f322d; font-size: 13px; }
li.ok { background: #e2f3ea; color: #146c43; }
</style>
