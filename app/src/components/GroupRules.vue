<script setup lang="ts">
/** 業務管理の「繰り返し」に出す、全員完了の繰り返し（UX-001・0069）。これまでの回・対象者の変更・終了・添付。変えられるのは作った人と管理者 */
import LineIcon from './LineIcon.vue'
import { computed, ref } from 'vue'
import { isAdmin, staffNames } from '../composables/useAuth.js'
import { askConfirm } from '../composables/askConfirm.js'
import { useGroupTasks } from '../composables/useGroupTasks.js'
import { useLayerWhile } from '../composables/useEscapeKey.js'
import { pastDays, type GroupRule } from '../services/groupRepeat.js'
import { repeatWords } from '../services/repeatWords.js'
import { localDateKey } from '../utils/localDate.js'
import TaskFiles from './TaskFiles.vue'

const props = defineProps<{ state: number, q: string }>()   // state: 0 稼働中・1 停止中（無い）・2 終了済み
const openId = ref(''), ids = ref<string[]>([])
const { items, rules, closed, tried, failed, load, busy, error, save } = useGroupTasks(() => { openId.value = '' })
const today = localDateKey()
const shown = computed(() => rules.value.filter(r => props.state === (r.end ? 2 : 0) && r.text.includes(props.q.trim())))
const running = computed(() => rules.value.filter(r => !r.end).length), finished = computed(() => rules.value.length - running.value)
defineExpose({ running, finished, shown, tried, failed, load })

const target = computed(() => rules.value.find(r => r.id === openId.value))
const past = computed(() => (target.value ? pastDays(target.value, closed.value, items.value, today) : []))
const doneCount = computed(() => past.value.filter(x => x.percent === 100).length)
useLayerWhile(() => !!target.value, () => { openId.value = '' })
// 今いる人だけを選んだ状態で開く（退職・停止した人は次の回から対象に入らない）
function open(r: GroupRule) { error.value = ''; openId.value = r.id; ids.value = (r.ids ?? []).filter(id => staffNames.value.some(p => p.id === id)) }
const changed = computed(() => [...ids.value].sort().join() !== [...(target.value?.ids ?? [])].sort().join())
async function members(r: GroupRule) { if (await save({ op: 'members', id: r.id, version: r.version, ids: ids.value })) openId.value = '' }
async function end(r: GroupRule) {
  if (await askConfirm({ title: 'この繰り返しを終える', body: `「${r.text}」は今日から出なくなります（今日の分を誰かが付けていれば、その回は残ります）。これまでの記録は残ります。元に戻すことはできません。`, ok: '終える', danger: true })
    && target.value === r && await save({ op: 'end', id: r.id, version: r.version })) openId.value = ''
}
const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`
</script>

<template>
  <div v-for="r in shown" :key="r.id" class="gr-card" :data-id="r.id">
    <button type="button" @click="open(r)"><b>{{ r.text }}</b><small>{{ repeatWords(r.start, r.repeat) }} ・ 全員完了{{ r.ids ? ` ${r.ids.length}人` : '' }}{{ r.end ? ` ・ ${md(r.end)}で終了` : '' }}</small></button>
    <span aria-hidden="true"><LineIcon name="right" /></span>
  </div>
  <Teleport to="body">
    <div v-if="target" class="gr-shade pt-fade" @click.self="openId = ''">
      <section class="gr-sheet pt-sheet" role="dialog" aria-modal="true" aria-label="全員完了の繰り返し">
        <header><b>{{ target.text }}</b><button type="button" @click="openId = ''">閉じる</button></header>
        <small>{{ repeatWords(target.start, target.repeat) }} ・ {{ target.start.replaceAll('-', '/') }}から{{ target.end ? ` ・ ${target.end.replaceAll('-', '/')}で終了` : '' }}</small>
        <p v-if="error" role="alert">{{ error }}</p>
        <section v-if="past.length" aria-label="これまでの回">
          <h3>この30日 <small>全員完了 {{ doneCount }} / {{ past.length }}回</small></h3>
          <ul><li v-for="x in past" :key="x.day" :class="{ ok: x.percent === 100 }"><span>{{ md(x.day) }}</span><b><LineIcon v-if="x.percent === 100" name="check" /><template v-else>{{ x.percent }}%</template></b></li></ul>
        </section>
        <TaskFiles :id="target.id" of="group" :editable="target.editable && !target.end" />
        <template v-if="target.editable && !target.end">
          <fieldset :disabled="busy"><legend>対象者 {{ ids.length }}人</legend>
            <label v-for="p in staffNames" :key="p.id"><input v-model="ids" type="checkbox" :value="p.id" />{{ p.name }}</label>
          </fieldset>
          <small>対象者の変更は、まだ誰も付けていない回から効きます。</small>
          <button type="button" class="primary" :disabled="busy || !changed || ids.length < 2 || ids.length > 100" @click="members(target)">対象者を保存</button>
          <button type="button" class="stop" :disabled="busy" @click="end(target)">この繰り返しを終える</button>
        </template>
        <small v-else-if="!target.end && !isAdmin">対象者の変更・終了は、作った人と管理者ができます。</small>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.gr-card { display: flex; align-items: center; padding-right: 6px; }
.gr-card button { flex: 1; min-width: 0; min-height: 56px; padding: 9px 6px; display: grid; gap: 2px; border: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.gr-card b { font-size: 16px; font-weight: 700; overflow-wrap: anywhere; }
.gr-card span { font-size: 18px; color: #7d949c; }
small { font-size: 13px; font-weight: 500; color: #526570; }
.gr-shade { position: fixed; inset: 0; z-index: 210; display: flex; align-items: flex-end; justify-content: center; background: #102c4055; }
.gr-sheet { background: var(--surface, #fff); border-radius: 22px 22px 0 0; width: min(100%, 520px); max-height: 88dvh; overflow: auto; box-sizing: border-box; padding: 16px 20px calc(18px + env(safe-area-inset-bottom)); display: grid; gap: 12px; font-size: 15px; }
.gr-sheet header { display: flex; justify-content: space-between; align-items: center; gap: 10px; overflow-wrap: anywhere; }
.gr-sheet button { font: inherit; color: #303130; border: 0; background: none; min-height: 44px; cursor: pointer; }
.gr-sheet button:disabled { opacity: .5; }
.gr-sheet .primary { background: var(--accent); color: var(--on-accent); border-radius: 12px; font-weight: 700; }
.gr-sheet .stop, [role=alert] { color: #a43a35; }
[role=alert] { margin: 0; }
h3 { margin: 0 0 6px; font-size: 14px; }
ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(52px, 1fr)); gap: 5px; }
li { display: grid; justify-items: center; padding: 5px 2px; border-radius: 10px; background: #fbeae8; color: #8f322d; font-size: 13px; }
li.ok { background: #e2f3ea; color: #146c43; }
fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
fieldset label { display: flex; align-items: center; gap: 10px; min-height: 44px; overflow-wrap: anywhere; }
input { accent-color: var(--accent); width: 20px; height: 20px; }
</style>
