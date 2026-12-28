<script setup lang="ts">
/**
 * スタッフの管理（段 2-1・管理者だけ。User決定 2026-10-15 で作り直し・モック docs/mocks/staff-page-v2.html）。
 * - 一覧: スタッフと「ログイン中・作業時間」をひとつに。いま開いている人を上、名前の横に緑の点、作業時間（7日／30日）
 * - 招待（QR とリンク・10分・1回きり）、承認待ちは一覧の上でその場で承認／断る
 * - 招待のときに権限を選ぶ（肩書きはやめた・User 2026-12-02）
 * - 人を押すとその人の画面: 権限（4つのまとまりのスイッチ＋スタッフの管理＝管理者）・使った日とやったこと・ログインを止める／戻す・削除（ロック解除は暗証番号で止まっているときだけ）
 *   スタッフの管理と全品目・アカウントの削除は管理者だけ（切り替えられない）。管理者・自分の権限は変えられない
 * - オーナーの名前（User決定 2026-10-14）: オーナーの画面で、オーナー本人だけが変えられる。変えると過去の記録もそろう
 */
import LineIcon from './LineIcon.vue'
import { registerRestorer } from '../composables/nav.js'
import { useEscapeKey, useLayerWhile } from '../composables/useEscapeKey.js'
import StaffPerson from './StaffPerson.vue'
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import QRCode from 'qrcode'
import {
  listStaff, createStaffInvite, revokeStaffInvite, staffAction, currentStaff, getPresence,
  ownerName,
} from '../composables/useAuth.js'
import { GROUPS, roleLabel, summary, initial, ago as agoAt } from '../services/staffView'
import type { StaffRow } from './StaffPerson.vue'
import { isRecord } from '../composables/configShape.js'
import { routineEnd } from '../composables/taskFeatures.js'
import { errorText } from '../utils/errorText.js'

const emit = defineEmits<{ close: [] }>()
const groups = computed(() => GROUPS.filter(g => g.key !== 'taskEdit' || routineEnd.value))   // 対応する Worker のときだけ

// ── サーバーから来た値の読み方（形の合わないものは持たない）──
interface Invite { id: string, name?: string, role?: string, expiresAt?: string, token?: string }
interface Person { id?: unknown, name?: unknown, online?: unknown, onlineSince?: unknown, lastSeenAt?: unknown }
const _s = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
function _staff(v: unknown): StaffRow | null {
  if (!isRecord(v) || typeof v.id !== 'string') return null
  return { id: v.id, name: _s(v.name), role: _s(v.role), status: _s(v.status), groups: Array.isArray(v.groups) ? v.groups.filter(g => typeof g === 'string') : undefined,
    grants: v.grants, approvedAt: _s(v.approvedAt), lockedUntil: _s(v.lockedUntil) ?? null }
}
function _invite(v: unknown): Invite | null {
  if (!isRecord(v) || typeof v.id !== 'string') return null
  return { id: v.id, name: _s(v.name), role: _s(v.role), expiresAt: _s(v.expiresAt), token: _s(v.token) }
}
const _list = <T,>(v: unknown, f: (x: unknown) => T | null): T[] => (Array.isArray(v) ? v.map(f).filter(x => x !== null) : [])

// ── 読み込み（10秒ごとに承認待ち・ログイン中を拾う）──
const staff = ref<StaffRow[]>([])
const invites = ref<Invite[]>([])
const loadError = ref('')
const presence = ref<{ people: Person[] } | null>(null)
async function load() {
  try {
    const r = await listStaff()
    staff.value = _list(isRecord(r) ? r.staff : null, _staff)
    invites.value = _list(isRecord(r) ? r.invites : null, _invite)
    loadError.value = ''
    // 出していた招待が使われたら（一覧から消えたら）QR を閉じ、承認待ちへ目を向けてもらう
    const iss = issued.value
    if (iss && !invites.value.some(i => i.id === iss.id)) {
      const used = staff.value.some(st => st.status === 'pending' && st.name === iss.name)
      inviteNotice.value = used ? `${iss.name}さんが参加を申請しました。上の承認待ちで承認してください` : ''
      issued.value = null
    }
  } catch (e) { loadError.value = errorText(e, '') }
}
async function loadPresence() {
  // 一覧はいま開いているか・最後に使った日時だけ（合計時間は出さない。User決定 2026-10-15）
  try {
    const r = await getPresence(1)
    presence.value = isRecord(r) ? { people: Array.isArray(r.people) ? r.people.filter(isRecord) : [] } : null
  } catch { /* 次の読み直しで */ }
}
let poll: ReturnType<typeof setInterval> | undefined
onMounted(() => { load(); loadPresence(); poll = setInterval(() => { load(); loadPresence() }, 10000) })
onUnmounted(() => clearInterval(poll))

const now = ref(Date.now())
let clock: ReturnType<typeof setInterval> | undefined
onMounted(() => { clock = setInterval(() => { now.value = Date.now() }, 1000) })
onUnmounted(() => clearInterval(clock))

const pending = computed(() => staff.value.filter(s => s.status === 'pending'))
const members = computed(() => staff.value.filter(s => s.status === 'active' || s.status === 'stopped'))
const deleted = computed(() => staff.value.filter(s => s.status === 'deleted'))
const isMe = (s: StaffRow) => currentStaff.value?.id === s.id

// 一覧の行: オーナー＋スタッフ。ログイン中・作業時間をくっつけ、いま開いている人を上に
const presOf = (id: string) => (presence.value?.people ?? []).find(p => p.id === id) ?? null
const rows = computed(() => {
  const owner: StaffRow = { id: 'owner', name: ownerName.value || _s(presOf('owner')?.name) || 'オーナー', role: 'owner', status: 'active', owner: true }
  return [owner, ...members.value].map(s => {
    const p = presOf(s.id)
    return { ...s, online: !!p?.online, onlineSince: p?.onlineSince ?? null, lastSeenAt: _s(p?.lastSeenAt) ?? null }
  }).sort((a, b) => (Number(b.online) - Number(a.online)) || (a.owner ? -1 : b.owner ? 1 : 0) || (b.lastSeenAt || '').localeCompare(a.lastSeenAt || ''))
})
const ago = (iso: string | null | undefined) => agoAt(iso, now.value)

// ── 招待 ──
const inviteOpen = ref(false)
const invName = ref('')
const invGroups = ref(['inventory', 'tasks'])   // 招待で選ぶ権限（最初は在庫管理とタスク管理）
const invAdmin = ref(false)                       // スタッフの管理（管理者・店に1人）
const invError = ref('')
const issued = ref<Invite & { url: string, qr: string } | null>(null)
const inviteNotice = ref('')
const left = computed(() => {
  if (!issued.value) return ''
  const ms = new Date(issued.value.expiresAt ?? NaN).getTime() - now.value
  if (ms <= 0) return '期限切れ'
  const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000)
  return `あと ${m}:${String(s).padStart(2, '0')}`
})
async function issue() {
  invError.value = ''
  if (!invName.value.trim()) { invError.value = '名前を入れてください'; return }
  try {
    const r = await createStaffInvite(invName.value.trim(), { groups: invGroups.value, admin: invAdmin.value })
    const invite = _invite(isRecord(r) ? r.invite : null)
    if (!invite) throw new Error('招待を出せませんでした')
    const url = `${location.origin}${location.pathname}?join=${invite.token}`
    const qr = await QRCode.toDataURL(url, { width: 240, margin: 1 })
    issued.value = { ...invite, url, qr }
    inviteOpen.value = false
    invName.value = ''
    invGroups.value = ['inventory', 'tasks']; invAdmin.value = false
    load()
  } catch (e) { invError.value = errorText(e, '') }
}
const copied = ref('')
async function copyUrl() {
  try { await navigator.clipboard.writeText(issued.value?.url ?? ''); copied.value = 'コピーしました' }
  catch { copied.value = 'コピーできませんでした。下のリンクを長押しして選んでください' }
}
async function shareUrl() {
  try { await navigator.share({ text: `pantopsに参加してください（10分で使えなくなります）\n${issued.value?.url ?? ''}` }) } catch { /* 端末が対応しない・利用者が取り消した */ }
}
const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
async function revoke(inv: Invite) { await revokeStaffInvite(inv.id).catch(() => {}); if (issued.value?.id === inv.id) issued.value = null; load() }
// 管理者（店長）は店に1人（User決定 2026-10-14）
const adminNow = computed(() => staff.value.find(st => st.role === 'admin' && ['active', 'stopped', 'pending'].includes(st.status ?? ''))
  || invites.value.find(i => i.role === 'admin'))

// ── 操作 ──
const busy = ref('')
const msg = ref('')
async function act(s: StaffRow, action: string, body?: unknown) {
  busy.value = s.id + action
  try { await staffAction(s.id, action, body); msg.value = ''; await load() }
  catch (e) { msg.value = errorText(e, '') }
  finally { busy.value = '' }
}

// ── 人の画面（中身は StaffPerson。人ごとに作り直す）──
const selId = ref('')
const sel = computed(() => rows.value.find(r => r.id === selId.value) ?? null)
function openPerson(id: string) { selId.value = id; msg.value = '' }

// 戻る: 人の画面 → 一覧 → 閉じる
function back() { if (selId.value) selId.value = ''; else emit('close') }
useEscapeKey(() => emit('close'), { key: 'staff' })
useLayerWhile(() => selId.value, () => { selId.value = '' }, { key: () => `person:${selId.value}` })
onUnmounted(registerRestorer('person', id => { if (id) selId.value = String(id) }))
watch(selId, id => { if (id && !rows.value.some(r => r.id === id)) selId.value = '' })
</script>

<template>
  <div class="sp2 pt-page">
    <header class="sp2-head">
      <button type="button" class="sp2-back" @click="back"><LineIcon name="left" /> {{ sel ? 'スタッフ' : '戻る' }}</button>
      <span class="sp2-title">{{ sel ? sel.name : 'スタッフ' }}</span>
    </header>

    <!-- 一覧 -->
    <div v-if="!sel" class="sp2-body">
      <p v-if="loadError" class="sp2-err">{{ loadError }}</p>

      <!-- 招待 -->
      <section v-if="issued || inviteOpen" class="sp2-card">
        <div v-if="issued" class="sp2-issued">
          <b>{{ issued.name }}さん{{ issued.role === 'admin' ? '（管理者）' : '' }}への招待</b>
          <img :src="issued.qr" alt="招待のQRコード" class="sp2-qr" width="200" height="200" />
          <span :class="['sp2-left', { over: left === '期限切れ' }]">{{ left }}</span>
          <p class="sp2-note">スタッフのスマホのカメラで読み取ってもらってください。10分で使えなくなり、1回使うと使えなくなります。</p>
          <div class="sp2-row">
            <button v-if="canShare" type="button" class="sp2-btn sec" @click="shareUrl">リンクを送る</button>
            <button type="button" class="sp2-btn sec" @click="copyUrl">リンクをコピー</button>
          </div>
          <p v-if="copied" class="sp2-note">{{ copied }}</p>
          <div class="sp2-row">
            <button type="button" class="sp2-btn sec" @click="issued = null">閉じる</button>
            <button type="button" class="sp2-btn danger-sec" @click="revoke(issued)">この招待を取り消す</button>
          </div>
        </div>
        <template v-else>
          <label class="sp2-label" for="inv-name">名前（店で呼んでいる名前）</label>
          <input id="inv-name" v-model="invName" class="sp2-input" maxlength="30" placeholder="例：山田" />
          <div class="sp2-label">できること</div>
          <div class="sp2-box">
            <div v-for="g in groups" :key="g.key" class="sp2-perm">
              <span class="sp2-tx"><b>{{ g.label }}</b><small>{{ g.note }}</small></span>
              <button type="button" role="switch" :class="['sp2-sw', { on: invAdmin || invGroups.includes(g.key) }]" :aria-checked="invAdmin || invGroups.includes(g.key)"
                :aria-label="g.label" :disabled="invAdmin"
                @click="invGroups = invGroups.includes(g.key) ? invGroups.filter(x => x !== g.key) : [...invGroups, g.key]"></button>
            </div>
            <div class="sp2-perm">
              <span class="sp2-tx"><b>スタッフの管理</b><small>{{ adminNow ? `店に1人です（今は${adminNow.name}さん）` : '店に1人。スタッフの招待・権限の付与。すべての権限を持ちます' }}</small></span>
              <button type="button" role="switch" :class="['sp2-sw', { on: invAdmin }]" :aria-checked="invAdmin" aria-label="スタッフの管理"
                :disabled="!!adminNow" @click="invAdmin = !invAdmin"></button>
            </div>
          </div>
          <p v-if="invError" class="sp2-err">{{ invError }}</p>
          <div class="sp2-row">
            <button type="button" class="sp2-btn sec" @click="inviteOpen = false">やめる</button>
            <button type="button" class="sp2-btn pri" @click="issue">招待を出す</button>
          </div>
        </template>
      </section>
      <template v-else>
        <p v-if="inviteNotice" class="sp2-notice" role="status">{{ inviteNotice }}</p>
        <button type="button" class="sp2-btn pri wide" @click="inviteOpen = true; inviteNotice = ''"><LineIcon name="plus" /> スタッフを招待する</button>
      </template>

      <!-- 承認待ち（その場で） -->
      <div v-for="s in pending" :key="s.id" class="sp2-pend">
        <b>{{ s.name }}さんから参加の申請<small v-if="roleLabel(s.role)">{{ roleLabel(s.role) }}</small></b>
        <button type="button" class="sp2-mini" :disabled="!!busy" @click="act(s, 'reject')">断る</button>
        <button type="button" class="sp2-mini pri" :disabled="!!busy" @click="act(s, 'approve')">承認</button>
      </div>

      <!-- スタッフ（いま使用中・最後に使った日時をひとつに） -->
      <div class="sp2-sec"><span>スタッフ {{ rows.length }}人</span></div>
      <div class="sp2-box">
        <button v-for="s in rows" :key="s.id" type="button" class="sp2-p" @click="openPerson(s.id)">
          <span class="sp2-av">{{ initial(s.name) }}<i :class="{ on: s.online }"></i></span>
          <span class="sp2-tx">
            <b>{{ s.name }}<template v-if="isMe(s)">（自分）</template><span v-if="s.owner || roleLabel(s.role)" :class="['sp2-rl', { adm: s.role === 'admin' }]">{{ s.owner ? 'オーナー' : roleLabel(s.role) }}</span><em v-if="s.status === 'stopped'" class="sp2-stop">ログイン停止中</em><em v-else-if="s.lockedUntil && Date.parse(s.lockedUntil) > now" class="sp2-stop">ロック中</em></b>
            <small>{{ summary(s) }}</small>
          </span>
          <span class="sp2-rt">
            <b v-if="s.online" class="sp2-on"><LineIcon name="dot" size="0.7em" fill="currentColor" />&nbsp;いま使用中</b><template v-else>{{ ago(s.lastSeenAt) }}</template>
          </span>
          <span class="sp2-ar" aria-hidden="true"><LineIcon name="right" /></span>
        </button>
      </div>
      <p v-if="msg" class="sp2-err">{{ msg }}</p>

      <!-- 使われていない招待 -->
      <template v-if="invites.length">
        <div class="sp2-sec"><span>まだ使われていない招待</span></div>
        <div class="sp2-box">
          <div v-for="i in invites" :key="i.id" class="sp2-p static">
            <span class="sp2-tx"><b>{{ i.name }}</b><small v-if="roleLabel(i.role)">{{ roleLabel(i.role) }}</small></span>
            <button type="button" class="sp2-mini" @click="revoke(i)">取り消す</button>
          </div>
        </div>
      </template>
      <p class="sp2-note">アプリを開いている間を数えています（画面を消す・別のアプリにすると止まります）。スタッフには「管理者から見える」と伝えています。<template v-if="deleted.length">削除済み {{ deleted.length }}人（記録には名前が残っています）。</template></p>
    </div>

    <!-- 人の画面: 権限・作業時間・やったこと -->
    <StaffPerson
      v-else
      :key="sel.id" :people="rows.filter(r => r.status === 'active')" :sel="sel" :admin-now="adminNow" :busy="busy" :msg="msg" :now="now" :act="act"
      @deleted="selId = ''" @owner-renamed="loadPresence"
    />
  </div>
</template>

<style scoped src="./staffShared.css"></style>
<style scoped>
.sp2 { position: fixed; inset: 0; z-index: 70; background: var(--bg, #f6fafb); display: flex; flex-direction: column; }
.sp2-head { flex: none; display: flex; align-items: center; gap: 8px; padding: 10px 12px; padding-top: calc(10px + env(safe-area-inset-top)); background: var(--surface, #fff); border-bottom: 1px solid var(--border, #d6e6ea); }
.sp2-back { min-height: 40px; border: none; background: none; color: var(--primary); font-size: 14px; font-weight: 700; cursor: pointer; }
.sp2-title { font-size: 16px; font-weight: 800; color: var(--text, #12303a); }

.sp2-stop { font-style: normal; margin-left: 6px; padding: 1px 6px; border-radius: 6px; background: #fee2e2; color: #b91c1c; font-weight: 800; }

.sp2-mini { min-height: 34px; padding: 0 10px; border: 1px solid var(--border, #d6e6ea); border-radius: 8px; background: var(--surface, #fff); color: var(--text, #12303a); font-size: 12.5px; font-weight: 700; cursor: pointer; }
.sp2-mini.danger { color: #b91c1c; border-color: #fecaca; }

.sp2-notice { margin: 0 0 4px; padding: 8px 10px; border-radius: 10px; background: #fffbeb; color: #92400e; font-size: 13px; font-weight: 700; line-height: 1.5; }
.sp2-issued { display: grid; gap: 8px; justify-items: center; text-align: center; }
.sp2-qr { width: 200px; height: 200px; image-rendering: pixelated; }
.sp2-left { font-size: 15px; font-weight: 800; color: var(--primary, #2f3130); font-variant-numeric: tabular-nums; }
.sp2-left.over { color: #b91c1c; }

.sp2-on { color: #15803d; font-size: 12.5px; }

/* ── 作り直し（2026-10-15）── */
.sp2-p { width: 100%; display: flex; align-items: center; gap: 10px; padding: 11px 12px; border: none; border-top: 1px solid var(--border, #eef4f6); background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.sp2-p:first-child { border-top: none; }
.sp2-p.static { cursor: default; }
.sp2-rl { font-size: 10.5px; font-weight: 800; padding: 1px 7px; border-radius: 6px; border: 1px solid var(--border, #d6e6ea); color: var(--text-muted, #4c6a72); margin-left: 6px; vertical-align: 1px; }
.sp2-rl.adm { border-color: var(--primary, #2f3130); color: var(--primary, #2f3130); }
.sp2-rt { flex: none; text-align: right; font-size: 11.5px; color: var(--text-muted, #4c6a72); line-height: 1.45; }
.sp2-rt .sp2-on { display: block; font-size: 12px; }
.sp2-pend { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border: 1px solid #fde68a; border-radius: 12px; background: #fffbeb; }
.sp2-pend b { flex: 1; font-size: 13.5px; display: grid; } .sp2-pend b small { font-size: 11px; color: #92400e; font-weight: 700; }
.sp2-mini.pri { border: none; background: var(--accent); color: var(--on-accent); }
</style>
