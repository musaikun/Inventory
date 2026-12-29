<script setup lang="ts">
// スタッフの人の画面: 権限（まとまり＋スタッフの管理）・使った日とやったこと・ログインを止める／戻す・削除・オーナーの名前。
// 開くたびに作り直す（親が人ごとに key を変える）ので、タブ・開いた日・確認はその人の分だけ持つ。
import { ref, computed, onMounted } from 'vue'
import LineIcon from './LineIcon.vue'
import { askConfirm } from '../composables/askConfirm.js'
import { currentStaff, ownerName, updateOwnerName, getStaffActivity } from '../composables/useAuth.js'
import { isRecord } from '../composables/configShape'
import { routineEnd } from '../composables/taskFeatures.js'
import StaffHandoff from './StaffHandoff.vue'
import { groupsOf } from '../../../shared/permissions.js'
import { GROUPS, ACT_ICON, roleLabel, initial, fmtMin, hm, md, ago, groupActions, groupWorkDays, type Action, type WorkRun } from '../services/staffView'

export interface StaffRow {
  id: string; name?: string; role?: string; status?: string; groups?: string[]; grants?: unknown
  owner?: boolean; online?: boolean; lastSeenAt?: string | null; approvedAt?: string; lockedUntil?: string | null
}
const props = defineProps<{
  sel: StaffRow
  people?: readonly StaffRow[]   // 引き継ぐ相手にできる人
  adminNow?: { id?: string; name?: string } | null
  busy: string
  msg: string
  now: number
  act: (s: StaffRow, action: string, body?: unknown) => Promise<void>
}>()
const emit = defineEmits<{ deleted: []; 'owner-renamed': [] }>()

const groups = computed(() => GROUPS.filter(g => g.key !== 'taskEdit' || routineEnd.value))
const handoff = ref<InstanceType<typeof StaffHandoff> | null>(null)
const handing = ref(false)
// 担当の業務を先に引き継ぐ。1件でも残ったら止めない
async function handed() {
  if (handing.value) return false
  handing.value = true
  try { return handoff.value ? await handoff.value.run() : true } finally { handing.value = false }
}
async function stop() {
  if (!await handed()) return
  confirmStop.value = false
  await props.act(props.sel, 'stop')
}
const isMe = (s: StaffRow) => currentStaff.value?.id === s.id
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

const tab = ref('work')       // work（使った日） | actions
const activity = ref<{ work: WorkRun[]; actions: Action[] } | null>(null)
const actDays = ref(30)      // 直近30日。「もっと見る」で残している90日まで
const openDay = ref('')
const actError = ref('')
const confirmDel = ref(false)
const confirmStop = ref(false)
const str = (v: unknown) => (typeof v === 'string' ? v : '')
function asActivity(v: unknown) {
  const r = isRecord(v) ? v : {}
  const work = (Array.isArray(r.work) ? r.work : []).filter(isRecord)
    .map(w => ({ startedAt: str(w.startedAt), lastSeenAt: str(w.lastSeenAt), minutes: Number(w.minutes) || 0 }))
  const actions = (Array.isArray(r.actions) ? r.actions : []).filter(isRecord)
    .map(a => ({ at: str(a.at), kind: str(a.kind), text: str(a.text), sub: str(a.sub) }))
  return { work, actions }
}
// 暗証番号を5回まちがえて止まっている（残りの分。0 以下なら解けている）
const lockLeft = computed(() => {
  const u = props.sel.lockedUntil
  return u ? Math.ceil((Date.parse(u) - props.now) / 60000) : 0
})
onMounted(async () => {
  try { activity.value = asActivity(await getStaffActivity(props.sel.id, 30)) } catch (e) { actError.value = errText(e) }
})
async function moreDays() {
  const id = props.sel.id
  try {
    const r = asActivity(await getStaffActivity(id, 90))
    if (props.sel.id === id) { activity.value = r; actDays.value = 90 }
  } catch (e) { actError.value = errText(e) }
}
const canEditPerms = computed(() => !props.sel.owner && props.sel.role !== 'admin' && !isMe(props.sel))
const groupsSel = computed<string[]>(() => (props.sel.owner ? [] : (props.sel.groups ?? groupsOf(props.sel.role ?? '', props.sel.grants))))
const hasGroup = (k: string) => props.sel.owner || props.sel.role === 'admin' || groupsSel.value.includes(k)
function toggleGroup(k: string) {
  if (!canEditPerms.value) return
  const cur = groupsSel.value
  void props.act(props.sel, 'grants', { groups: cur.includes(k) ? cur.filter(x => x !== k) : [...cur, k] })
}
const actionGroups = computed(() => groupActions(activity.value?.actions ?? [], props.now))
const workDays = computed(() => groupWorkDays(activity.value?.work ?? [], props.now))
const toggleDay = (k: string) => { openDay.value = openDay.value === k ? '' : k }
const otherAdmin = computed(() => !!props.adminNow && props.adminNow.id !== props.sel.id)
const subline = computed(() => {
  const s = props.sel
  const head = [s.owner ? 'オーナー・店を登録した人' : roleLabel(s.role), s.approvedAt ? `${md(s.approvedAt)} から` : ''].filter(Boolean).join(' ・ ')
  return `${head}${s.owner || roleLabel(s.role) || s.approvedAt ? ' ・ ' : ''}${s.online ? 'いま使用中' : `最後に使ったのは${ago(s.lastSeenAt, props.now)}`}`
})
const iconOf = (k: string | undefined) => (k ? ACT_ICON[k] : undefined)
async function remove() {
  if (!await handed()) return
  confirmDel.value = false
  await props.act(props.sel, 'delete')
  emit('deleted')
}

// オーナーの名前（オーナー本人だけが変えられる）
const ownerEditing = ref(false)
const ownerInput = ref('')
const ownerError = ref('')
function editOwner() { ownerInput.value = ownerName.value; ownerError.value = ''; ownerEditing.value = true }
async function saveOwner() {
  const n = ownerInput.value.trim()
  if (!n) { ownerError.value = '名前を入れてください'; return }
  if (!await askConfirm({ title: `オーナーの名前を「${n}」にしますか？`, body: '過去の記録（作った人・完了した人など）の名前も変わります。', ok: '変える' })) return
  try { await updateOwnerName(n); ownerEditing.value = false; emit('owner-renamed') } catch (e) { ownerError.value = (e instanceof Error && e.message) || '変えられませんでした' }
}
</script>

<template>
  <div class="sp2-body">
    <div class="sp2-whocard">
      <span class="sp2-av big">{{ initial(sel.name) }}<i :class="{ on: sel.online }"></i></span>
      <span class="sp2-tx">
        <b>{{ sel.name }}</b>
        <small>{{ subline }}</small>
      </span>
    </div>

    <!-- 暗証番号の失敗で止まっているときだけ -->
    <div v-if="lockLeft > 0" class="sp2-lockwarn">
      <span><LineIcon name="alert" /> 暗証番号を5回まちがえて止まっています（あと{{ lockLeft }}分で自動で解けます）</span>
      <button type="button" class="sp2-btn sec" :disabled="!!busy" @click="act(sel, 'unlock')">解除する</button>
    </div>

    <!-- オーナーの名前（オーナー本人だけ） -->
    <template v-if="sel.owner && !currentStaff">
      <div v-if="ownerEditing" class="sp2-card">
        <input v-model="ownerInput" class="sp2-input" maxlength="40" aria-label="オーナーの名前" />
        <p class="sp2-note">どの端末から開いても、この名前で記録されます。変えると過去の記録の名前も変わります。</p>
        <p v-if="ownerError" class="sp2-err">{{ ownerError }}</p>
        <div class="sp2-row">
          <button type="button" class="sp2-btn sec" @click="ownerEditing = false">やめる</button>
          <button type="button" class="sp2-btn pri" @click="saveOwner">名前を変える</button>
        </div>
      </div>
      <button v-else type="button" class="sp2-btn sec wide" @click="editOwner">オーナーの名前を変える</button>
    </template>

    <!-- 権限 -->
    <div class="sp2-sec">
      <span>権限</span>

    </div>
    <div class="sp2-box">
      <div v-for="g in groups" :key="g.key" class="sp2-perm">
        <span class="sp2-tx"><b>{{ g.label }}</b><small>{{ g.note }}</small></span>
        <button
          type="button" role="switch" :class="['sp2-sw', { on: hasGroup(g.key) }]" :aria-checked="hasGroup(g.key)"
          :aria-label="`${g.label}`" :disabled="!canEditPerms || !!busy" @click="toggleGroup(g.key)"
        ></button>
      </div>
      <!-- スタッフの管理＝管理者（店に1人）。肩書きの代わり（User 2026-12-02） -->
      <div v-if="!sel.owner" class="sp2-perm">
        <span class="sp2-tx"><b>スタッフの管理</b><small>{{ otherAdmin ? `店に1人です（今は${adminNow?.name}さん）` : '店に1人。スタッフの招待・権限の付与。すべての権限を持ちます' }}</small></span>
        <button type="button" role="switch" :class="['sp2-sw', { on: sel.role === 'admin' }]" :aria-checked="sel.role === 'admin'" aria-label="スタッフの管理"
          :disabled="isMe(sel) || !!busy || otherAdmin"
          @click="act(sel, 'role', { role: sel.role === 'admin' ? 'arbeit' : 'admin' })"></button>
      </div>
      <div class="sp2-lock"><LineIcon name="lock" tone /> スタッフの招待・権限の付与、全品目・アカウントの削除は管理者だけ（切り替えられません）<template v-if="sel.owner || sel.role === 'admin'">。オーナーと管理者はすべての権限を持っています</template><template v-else-if="isMe(sel)">。自分の権限は変えられません</template></div>
    </div>
    <p v-if="msg" class="sp2-err">{{ msg }}</p>

    <!-- 作業時間 / やったこと -->
    <div class="sp2-tabs" role="tablist">
      <button type="button" role="tab" :aria-selected="tab === 'work'" :class="{ on: tab === 'work' }" @click="tab = 'work'">使った日</button>
      <button type="button" role="tab" :aria-selected="tab === 'actions'" :class="{ on: tab === 'actions' }" @click="tab = 'actions'">やったこと</button>
    </div>
    <p v-if="actError" class="sp2-err">{{ actError }}</p>
    <div v-else-if="!activity" class="sp2-note">読み込み中…</div>
    <div v-else-if="tab === 'work'" class="sp2-box">
      <template v-for="d in workDays" :key="d.key">
        <button type="button" class="sp2-day" :aria-expanded="openDay === d.key" @click="toggleDay(d.key)">
          <span class="sp2-tx"><b>{{ d.head }}</b><small>{{ hm(d.first) }}〜{{ hm(d.last) }} ・ 計{{ fmtMin(d.minutes) }} ・ {{ d.runs.length }}回</small></span>
          <span class="sp2-ar" aria-hidden="true"><LineIcon :name="openDay === d.key ? 'up' : 'down'" /></span>
        </button>
        <div v-if="openDay === d.key" class="sp2-runs">
          <div v-for="w in d.runs" :key="w.startedAt" class="sp2-run">{{ hm(w.startedAt) }}〜{{ hm(w.lastSeenAt) }}<span>{{ fmtMin(w.minutes) }}</span></div>
        </div>
      </template>
      <p v-if="!workDays.length" class="sp2-note pad">この{{ actDays }}日は使っていません</p>
      <p class="sp2-note pad">アプリを開いていた時間です（5分操作がないと区切ります）。勤務時間とは一致しません</p>
      <button v-if="actDays < 90" type="button" class="sp2-more" @click="moreDays">もっと見る（90日まで）</button>
    </div>
    <div v-else class="sp2-box">
      <template v-for="g in actionGroups" :key="g.head">
        <div class="sp2-dh">{{ g.head }}</div>
        <div v-for="(a, i) in g.items" :key="g.head + i" class="sp2-act">
          <time>{{ hm(a.at) }}</time><span class="sp2-k" aria-hidden="true"><LineIcon v-if="iconOf(a.kind)" :name="iconOf(a.kind) ?? ''" tone /><template v-else>・</template></span>
          <span class="sp2-tx">{{ a.text }}<small v-if="a.sub">{{ a.sub }}</small></span>
        </div>
      </template>
      <p v-if="!actionGroups.length" class="sp2-note pad">この{{ actDays }}日の記録はありません</p>
      <button v-if="actDays < 90" type="button" class="sp2-more" @click="moreDays">もっと見る（90日まで）</button>
    </div>

    <!-- ログインを止める／戻す・削除 -->
    <div v-if="!sel.owner && !isMe(sel)" class="sp2-foot">
      <button v-if="sel.status === 'active'" type="button" class="sp2-btn sec" :disabled="!!busy" @click="confirmDel = false; confirmStop = true">ログインを止める</button>
      <button v-else type="button" class="sp2-btn sec" :disabled="!!busy" @click="act(sel, 'resume')">ログインを戻す</button>
      <button v-if="!confirmDel" type="button" class="sp2-btn danger-sec" :disabled="!!busy" @click="confirmStop = false; confirmDel = true">削除</button>
    </div>
    <p v-if="!sel.owner && sel.status === 'stopped'" class="sp2-note">ログインを止めています。記録と権限はそのままで、「ログインを戻す」でいつでも使えます</p>
    <div v-if="confirmStop" class="sp2-card">
      <p class="sp2-note">{{ sel.name }}さんのログインを止めます。いま開いている端末からも出されます。記録と権限は残り、いつでも戻せます（辞めた人は「削除」）。</p>
      <StaffHandoff v-if="routineEnd" ref="handoff" :from="sel" :people="people ?? []" />
      <div class="sp2-foot">
        <button type="button" class="sp2-btn sec" @click="confirmStop = false">やめる</button>
        <button type="button" class="sp2-btn" :disabled="!!busy || handing" @click="stop">止める</button>
      </div>
    </div>
    <div v-if="confirmDel" class="sp2-card danger">
      <p class="sp2-note">{{ sel.name }}さんを削除します。ログインできなくなり、記録は「{{ sel.name }}（削除済み）」で残ります。</p>
      <StaffHandoff v-if="routineEnd" ref="handoff" :from="sel" :people="people ?? []" />
      <div class="sp2-row">
        <button type="button" class="sp2-btn sec" @click="confirmDel = false">やめる</button>
        <button type="button" class="sp2-btn danger-sec" :disabled="handing" @click="remove">削除する</button>
      </div>
    </div>
  </div>
</template>

<style scoped src="./staffShared.css"></style>
<style scoped>
.sp2-lockwarn { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 12px; background: #fff7ed; border: 1px solid #fdba74; color: #9a3412; font-size: 13px; font-weight: 700; }
.sp2-lockwarn span { flex: 1; }
.sp2-whocard { display: flex; align-items: center; gap: 12px; padding: 14px; background: var(--surface, #fff); border: 1px solid var(--border, #d6e6ea); border-radius: 14px; }
.sp2-whocard .sp2-tx b { font-size: 17px; }
.sp2-lock { font-size: 11.5px; color: var(--text-muted, #4c6a72); padding: 9px 12px 11px; border-top: 1px solid var(--border, #eef4f6); background: #f8fafc; line-height: 1.55; }
.sp2-tabs { display: flex; background: #e2eef1; border-radius: 10px; padding: 3px; }
.sp2-tabs button { flex: 1; min-height: 36px; border: none; background: none; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 800; color: var(--text-muted, #4c6a72); cursor: pointer; }
.sp2-tabs button.on { background: var(--surface, #fff); color: var(--primary-deep, #1f2120); box-shadow: 0 1px 3px rgba(0,0,0,.1); }
.sp2-dh { font-size: 11px; font-weight: 800; color: var(--text-muted, #4c6a72); padding: 8px 12px 4px; background: #f8fafc; border-top: 1px solid var(--border, #eef4f6); }
.sp2-dh:first-child { border-top: none; }
.sp2-act { display: flex; gap: 10px; align-items: flex-start; padding: 9px 12px; border-top: 1px solid var(--border, #eef4f6); font-size: 13px; }
.sp2-dh + .sp2-act { border-top: none; }
.sp2-act time { flex: none; width: 42px; font-size: 12px; font-weight: 800; color: var(--text-muted, #4c6a72); font-variant-numeric: tabular-nums; padding-top: 1px; }
.sp2-k { flex: none; width: 20px; text-align: center; }
.sp2-day { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; border: none; border-top: 1px solid var(--border, #eef4f6); background: none; text-align: left; font: inherit; color: inherit; cursor: pointer; }
.sp2-day:first-child { border-top: none; }
.sp2-day .sp2-tx b { font-size: 13.5px; }
.sp2-runs { background: #f8fafc; padding: 4px 12px 8px 24px; }
.sp2-run { display: flex; justify-content: space-between; font-size: 12.5px; padding: 3px 0; font-variant-numeric: tabular-nums; color: var(--text-muted, #4c6a72); }
.sp2-more { display: block; width: 100%; min-height: 40px; border: none; border-top: 1px solid var(--border, #eef4f6); background: none; color: var(--primary, #2f3130); font-weight: 800; font-size: 13px; cursor: pointer; }
.sp2-note.pad { padding: 12px; }
.sp2-foot { display: flex; gap: 8px; }
.sp2-foot .sp2-btn { flex: 1; }
.sp2-card.danger { border-color: #fecaca; background: #fff7f7; }
</style>
