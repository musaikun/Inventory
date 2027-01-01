import { ref, computed, watch, type Ref } from 'vue'
import { shopCode } from './useStore.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { apiFetch as _api } from '../utils/api.js'
import { readAuthGrant, readPinUpgrade, readMe, readPendingStatus } from '../utils/authShape.js'
import { can as canFor, PERMS } from '../../../shared/permissions.js'
import { setStaffIdentity, setOwnerIdentity, deviceName, actorId } from './useDeviceId.js'
import { isRecord } from './configShape.js'

/** スタッフとしてのログイン（{ id, name, role, grants }）。サーバーが決めた形をそのまま持つ */
export type StaffLogin = Record<string, unknown>
/** 担当を選ぶための名前（承認済みのスタッフ） */
export interface StaffName { id: string, name?: string, owner?: boolean }
/** 暗証番号を6桁へ上げる印 */
export type PinUpgrade = Record<string, unknown>
/** 招待から参加を申請して、承認を待っている端末の印 */
export interface PendingJoin { pendingKey?: unknown, shopCode?: unknown, storeName?: unknown, name?: unknown }
type ApiResult = Promise<unknown>

const _PERM_LABELS: Readonly<Record<string, string>> = PERMS
const _json = (raw: string | null): unknown => JSON.parse(raw || 'null')
const _rec = (v: unknown): Record<string, unknown> | null => (isRecord(v) ? v : null)

// ── モジュールスコープ シングルトン ───────────────────────────────────────────
const _token     = ref(localStorage.getItem(STORAGE_KEYS.authToken)     ?? null)
const _storeName = ref(localStorage.getItem(STORAGE_KEYS.authStoreName) ?? null)
// サーバーがトークンを入れ替えたら（SEC-006。api.js が保存済み）手元の値も合わせる
// （api.js を mock するテストでも壊れないよう、import せずイベントで受ける）
try { window.addEventListener('pantops:token-rotated', e => { if (e instanceof CustomEvent && typeof e.detail === 'string' && e.detail) _token.value = e.detail }) } catch { /* window の無い環境（テスト）では受けない */ }
// スタッフとしてログインしているとき { id, name, role }。null ならオーナー（今の店舗ログイン）
function _readStaff(): StaffLogin | null { try { return _rec(_json(localStorage.getItem(STORAGE_KEYS.authStaff))) } catch { return null } }
const _staff: Ref<StaffLogin | null> = ref(_readStaff())
// オーナーの名前（店に1つ・どの端末でも同じ。User決定 2026-10-14）。サーバーで決まるまでは ''
const _ownerName = ref(localStorage.getItem(STORAGE_KEYS.authOwnerName) ?? '')

export const authToken       = computed(() => _token.value)
export const storeName       = computed(() => _storeName.value)
export const isAuthenticated = computed(() => !!_token.value)
/** スタッフとしてのログイン（無ければ null＝オーナー） */
// 記録の「誰が」を本人の名前にする（段 2-2。オーナーは端末名のまま）
watch(_staff, s => setStaffIdentity(s), { immediate: true })
// オーナー（ログイン中・スタッフでない）は ID 'owner' の1人
watch([_token, _staff, _ownerName], ([tok, st, name]) => setOwnerIdentity(tok && !st ? { name } : null), { immediate: true })
export const ownerName = computed(() => _ownerName.value)
function _setOwnerName(n: string | null | undefined): void {
  _ownerName.value = n || ''
  try { if (n) localStorage.setItem(STORAGE_KEYS.authOwnerName, n); else localStorage.removeItem(STORAGE_KEYS.authOwnerName) } catch { /* 端末に保存できない・読めないときは諦める */ }
}
/** オーナーの名前を変える（オーナーだけ・管理画面）。過去の記録の名前もサーバーでそろえる */
function _setStoreName(n: string | null | undefined): void {
  _storeName.value = n || null
  try { localStorage.setItem(STORAGE_KEYS.authStoreName, n || '') } catch { /* 端末に保存できない・読めないときは諦める */ }
}
/** 店名を変える（オーナーと管理者・2026-10-16） */
export async function updateStoreName(name: string): Promise<unknown> {
  const r = await _api(`/store/${shopCode.value}/store-name`, { method: 'PUT', body: JSON.stringify({ name }) })
  const v = _rec(r)?.storeName
  if (typeof v === 'string' && v) _setStoreName(v)
  return r
}
export async function updateOwnerName(name: string): Promise<unknown> {
  const r = await _api(`/store/${shopCode.value}/owner-name`, { method: 'PUT', body: JSON.stringify({ name }) })
  const v = _rec(r)?.name
  if (typeof v === 'string' && v) { _setOwnerName(v); _namesAt = 0 }
  return r
}
export const currentStaff    = computed(() => _staff.value)
/** 役割: 'owner' | 'admin' | 'shain' | 'arbeit' */
export const currentRole     = computed((): string => (_staff.value ? String(_staff.value.role ?? '') : 'owner'))
/** スタッフの管理ができるか（オーナーか管理者） */
export const isAdmin         = computed(() => !_staff.value || _staff.value.role === 'admin')

// ── オーナーの暗証番号を6桁へ（D-036）──────────────────────────────────────
// サーバーが { due, overdue } を返す（4桁の店だけ）。6桁なら null。端末にも覚えて、開き直しても印を出す
const _pinUp: Ref<PinUpgrade | null> = ref((() => { try { return _rec(_json(localStorage.getItem(STORAGE_KEYS.pinUpgrade))) } catch { return null } })())
export const pinUpgrade = computed(() => (_staff.value ? null : _pinUp.value))
function _setPinUpgrade(raw: unknown): void {
  const v = _rec(raw)
  _pinUp.value = v
  try { v ? localStorage.setItem(STORAGE_KEYS.pinUpgrade, JSON.stringify(v)) : localStorage.removeItem(STORAGE_KEYS.pinUpgrade) } catch { /* 端末に保存できない・読めないときは諦める */ }
}
/** 期限を過ぎたか（端末の時計でも見る。サーバーの判定より後に過ぎることがあるので） */
export const pinUpgradeOverdue = computed(() => {
  const p = pinUpgrade.value
  return !!p && (!!p.overdue || (!!p.due && Date.parse(String(p.due)) <= Date.now()))
})
/** 6桁の暗証番号として使えるか（サーバーの pinProblem と同じ決まり）。'' なら使える */
export function pinProblem(pin: string): string {
  if (!/^\d{6}$/.test(pin)) return '暗証番号は6桁の数字で入れてください'
  if (/^(\d)\1{5}$/.test(pin)) return '同じ数字だけの暗証番号は使えません'
  if ('01234567890'.includes(pin) || '09876543210'.includes(pin)) return '連続した数字の暗証番号は使えません'
  if (/^(\d\d\d)\1$/.test(pin) || /^(\d\d)\1\1$/.test(pin)) return '同じ並びのくり返しは使えません'
  return ''
}
/** POST /auth/pin … オーナーが暗証番号を変える。成功したら印を消す */
export async function changeOwnerPin(currentPin: string, newPin: string): Promise<unknown> {
  const data = await _api('/auth/pin', { method: 'POST', body: JSON.stringify({ currentPin, newPin }) })
  _setPinUpgrade(null)
  return data
}
export const ROLE_LABELS: Record<string, string> = { owner: 'オーナー', admin: '管理者', shain: '社員', arbeit: 'アルバイト' }
/** この人がその操作をできるか（段 2-3。サーバーでも同じ表で確かめている） */
export function can(perm: string): boolean {
  return canFor(currentRole.value, _staff.value?.grants ?? [], perm)
}
/** 金額（単価・在庫金額・レポート）を見られるか。アルバイトは見ない（User決定 2026-10-07） */
export const canSeeMoney = computed(() => canFor(currentRole.value, _staff.value?.grants ?? [], 'money'))
/** レポート・過去の履歴を見られるか（「レポート・分析・証跡」のまとまり。User決定 2026-10-15。以前は金額と同じ） */
export const canSeeReport = computed(() => canFor(currentRole.value, _staff.value?.grants ?? [], 'report'))
/** 在庫の画面（品目・在庫、在庫の履歴、品目の変更のお知らせ）を出すか。在庫管理・データの更新・レポートのどれも無い人には出さない（User 2027-01-01） */
export const canSeeStock = computed(() => ['count', 'item.edit', 'report'].some(can))
/** できない操作を押されたときの一言 */
export function denyMessage(perm: string): string {
  return `この操作（${_PERM_LABELS[perm] ?? perm}）は、管理者の許可が必要です`
}
/** 役割と足し引きをサーバーから取り直す（管理者が変えたら次に開いたとき反映） */
export async function refreshMe(): Promise<void> {
  if (!_token.value) return
  try {
    const raw = await _api('/auth/me')
    const me = readMe(raw)
    const staff = _rec(me.staff)
    if (staff) { _staff.value = staff; localStorage.setItem(STORAGE_KEYS.authStaff, JSON.stringify(me.staff)) }
    if (me.ownerName !== undefined) _setOwnerName(me.ownerName)
    if (me.storeName !== undefined) _setStoreName(me.storeName)
    const upgrade = readPinUpgrade(raw)
    if (!staff && upgrade.present) _setPinUpgrade(upgrade.value)   // 古いサーバーは返さない（そのとき触らない）
  } catch { /* 失効は api.js の 401 で扱う */ }
}

// 既存インストールの移行: dataOwner 未設定でもログイン中（shopCode あり）なら、
// 現在のローカルデータはその店舗のものとみなしてマーカーを付ける。
// これにより、この修正の適用後に別アカウントへ切り替えても初回から漏洩を検出できる。
try {
  if (!localStorage.getItem(STORAGE_KEYS.dataOwner) && shopCode.value) {
    localStorage.setItem(STORAGE_KEYS.dataOwner, shopCode.value)
  }
} catch { /* 端末に保存できない・読めないときは諦める */ }

// アカウント切替時に前アカウントのローカルデータを消すハンドラ（App.vue が登録）。
// import 循環を避けるためコールバック方式にする（useSession → useAuth の依存があるため）。
let _onAccountReset: (() => void) | null = null
export function setAccountResetHandler(fn: (() => void) | null): void { _onAccountReset = fn }

// この端末の localStorage 業務データが属する店舗と code が異なれば、前アカウント分を消す。
// dataOwner マーカーは認証状態と独立（ログアウトでは消えない）＝データの実所有者を追う。
function _ensureAccountData(code: string): void {
  try {
    // owner 未設定の端末では、直前まで使っていた店舗コード（_shop_code）を実所有者とみなす
    const owner = localStorage.getItem(STORAGE_KEYS.dataOwner)
                  ?? localStorage.getItem(STORAGE_KEYS.shopCode)
    if (owner && owner !== code) {
      try { _onAccountReset?.() } catch { /* 呼び先の失敗でここを止めない */ }
    }
    localStorage.setItem(STORAGE_KEYS.dataOwner, code)
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

// ログインの応答を確かめて保存する（utils/authShape.ts）。読めない応答は保存せずに止める
function _adoptGrant(data: unknown): void {
  const g = readAuthGrant(data)
  if (!g) throw new Error('ログインの応答が読めませんでした。もう一度お試しください')
  _setAuth(g.token, g.shopCode, g.storeName, _rec(g.staff))
}

function _setAuth(token: string, code: string, name: string | null | undefined, staff: StaffLogin | null = null): void {
  _ensureAccountData(code)   // 別アカウントへ切り替わるなら先にローカルを掃除する
  _setOwnerName('')          // オーナーの名前は refreshMe で取り直す
  _staff.value     = staff
  if (staff) localStorage.setItem(STORAGE_KEYS.authStaff, JSON.stringify(staff))
  else localStorage.removeItem(STORAGE_KEYS.authStaff)
  _token.value     = token
  _storeName.value = name ?? null
  shopCode.value   = code
  localStorage.setItem(STORAGE_KEYS.authToken,     token)
  localStorage.setItem(STORAGE_KEYS.authStoreName, name ?? '')
  localStorage.setItem(STORAGE_KEYS.shopCode, code)
}

function _clearAuth(): void {
  _setOwnerName('')
  _setPinUpgrade(null)
  _staff.value     = null
  localStorage.removeItem(STORAGE_KEYS.authStaff)
  _token.value     = null
  _storeName.value = null
  shopCode.value   = ''
  localStorage.removeItem(STORAGE_KEYS.authToken)
  localStorage.removeItem(STORAGE_KEYS.authStoreName)
  localStorage.removeItem(STORAGE_KEYS.shopCode)
}

// GET /auth/register → { open }。新規登録を受け付けているか（失敗したら受け付けていない扱い）
export async function registrationOpen(): Promise<boolean> {
  try { return _rec(await _api('/auth/register'))?.open === true } catch { return false }
}

// POST /auth/register  { storeName?, pin }
export async function register(storeNameVal: string | null | undefined, pin: string): Promise<unknown> {
  const data = await _api('/auth/register', {
    method: 'POST',
    body:   JSON.stringify({ storeName: storeNameVal, pin }),
  })
  _adoptGrant(data)
  return data
}

// POST /auth/login  { shopCode, pin }
export async function login(code: string, pin: string): Promise<unknown> {
  const data = await _api('/auth/login', {
    method: 'POST',
    body:   JSON.stringify({ shopCode: code, pin }),
  })
  _adoptGrant(data)
  const upgrade = readPinUpgrade(data)
  if (upgrade.present) _setPinUpgrade(upgrade.value)
  return data
}

// ── スタッフ（段 2-1）────────────────────────────────────────────
// POST /auth/staff-login  { shopCode, name, pin, deviceId }
export async function staffLogin(code: string, name: string, pin: string, deviceId: string): Promise<unknown> {
  const data = await _api('/auth/staff-login', {
    method: 'POST',
    body:   JSON.stringify({ shopCode: code, name, pin, deviceId }),
  })
  _adoptGrant(data)
  return data
}
/** 招待の中身（店の名前・名前・役割・期限） */
export function getInvite(token: string): ApiResult { return _api(`/staff/invite?token=${encodeURIComponent(token)}`) }
/** 招待から参加を申請する。承認を待つ鍵を端末に覚える */
export async function joinAsStaff(token: string, name: string, pin: string): Promise<PendingJoin> {
  const data = _rec(await _api('/staff/join', { method: 'POST', body: JSON.stringify({ token, name, pin }) })) ?? {}
  const pending: PendingJoin = { pendingKey: data.pendingKey, shopCode: data.shopCode, storeName: data.storeName, name: data.name }
  try { localStorage.setItem(STORAGE_KEYS.staffJoin, JSON.stringify(pending)) } catch { /* 端末に保存できない・読めないときは諦める */ }
  return pending
}
export function pendingJoin(): PendingJoin | null { try { return _rec(_json(localStorage.getItem(STORAGE_KEYS.staffJoin))) } catch { return null } }
export function forgetPendingJoin(): void { try { localStorage.removeItem(STORAGE_KEYS.staffJoin) } catch { /* 端末に保存できない・読めないときは諦める */ } }
/** 承認を待つ。承認されたらそのままログインして 'active' を返す */
export async function checkPendingJoin(): Promise<unknown> {
  const p = pendingJoin()
  if (!p) return 'none'
  const data = await _api(`/staff/pending?key=${String(p.pendingKey)}`)
  const status = readPendingStatus(data)
  const grant = status === 'active' ? readAuthGrant(data) : null
  if (grant) {
    _setAuth(grant.token, grant.shopCode, grant.storeName, _rec(grant.staff))
    forgetPendingJoin()
  } else if (status !== 'pending') {
    forgetPendingJoin()
  }
  return status
}

// スタッフの管理（管理者）
export const listStaff         = (): ApiResult => _api(`/store/${shopCode.value}/staff`)
// 招待のときに権限のまとまりを選ぶ（肩書きはやめた・User 2026-12-02）。admin で「スタッフの管理」＝管理者（店に1人）
export const createStaffInvite = (name: string, { groups = ['inventory', 'tasks'], admin = false }: { groups?: string[], admin?: boolean } = {}): ApiResult =>
  _api(`/store/${shopCode.value}/staff/invites`, { method: 'POST', body: JSON.stringify({ name, groups, admin, role: admin ? 'admin' : 'arbeit' }) })
export const revokeStaffInvite = (id: string): ApiResult => _api(`/store/${shopCode.value}/staff/invites/${id}`, { method: 'DELETE' })
export const getPresence       = (days = 7): ApiResult => _api(`/store/${shopCode.value}/presence?days=${days}`)   // 管理者だけ（段 2-5）
/** その人の作業時間とやったこと（ほかのスタッフの使用履歴・2026-10-15） */
export const getStaffActivity  = (id: string, days = 30): ApiResult => _api(`/store/${shopCode.value}/staff/${encodeURIComponent(id)}/activity?days=${days}`)
export const staffAction       = (id: string, action: string, body: unknown = {}): ApiResult => _api(`/store/${shopCode.value}/staff/${id}/${action}`, { method: 'POST', body: JSON.stringify(body) })

// 担当を選ぶための名前（承認済みのスタッフ。ログインしていれば誰でも・段 2-4）
export const staffNames: Ref<StaffName[]> = ref([])
let _namesAt = 0
// 名前の一覧は id が文字のものだけ（name・owner は形が合うときだけ持つ）
function _staffNames(v: unknown): StaffName[] {
  const list: unknown[] = Array.isArray(v) ? v : []
  return list.filter(isRecord).filter(x => typeof x.id === 'string').map(x => ({
    ...x, id: String(x.id), name: typeof x.name === 'string' ? x.name : undefined, owner: typeof x.owner === 'boolean' ? x.owner : undefined,
  }))
}
export async function loadStaffNames(force = false): Promise<StaffName[]> {
  if (!_token.value || !shopCode.value) { staffNames.value = []; return [] }
  if (!force && Date.now() - _namesAt < 60_000) return staffNames.value
  try {
    const r = await _api(`/store/${shopCode.value}/staff/names`)
    staffNames.value = _staffNames(_rec(r)?.staff)
    _namesAt = Date.now()
  } catch { /* 取れなければ前のまま */ }
  return staffNames.value
}

// POST /auth/logout
export async function logout(): Promise<void> {
  await _api('/auth/logout', { method: 'POST' }).catch(() => {})
  _clearAuth()
}

// サーバー通信なしでローカル認証状態だけ破棄する（別端末ログインによる失効時など）
export function clearAuthLocal(): void {
  _clearAuth()
}

// DELETE /auth/account  { requestId, pin, confirmation }
// account-deletion-contract に従う。成功/replay は
// { ok, status:'deleted', deletedAt, alreadyDeleted, requestId } を返す。
// 失敗は err.status / err.code / err.body（retryable 等）を投げる（api.js が付与）。
// requestId は「削除画面を開いた時点で1回だけ生成」した値を再試行でも変えずに渡す。
// 成功時のローカル掃除（Push解除・業務data消去・auth破棄・分析reset）は呼び出し側で行う。
export async function deleteAccount({ requestId, pin, confirmation }: { requestId: string, pin: string, confirmation: string }): ApiResult {
  return _api('/auth/account', {
    method: 'DELETE',
    body:   JSON.stringify({ requestId, pin, confirmation }),
  })
}

// ── セッション API（認証必須）─────────────────────────────────────────────────

// GET /store/:code/sessions
export async function getSessions(): ApiResult {
  const code = shopCode.value
  if (!code || !_token.value) return []
  return _api(`/store/${code}/sessions`)
}

// POST /store/:code/sessions  body: { type }
export async function createSession(type = 'stock'): ApiResult {
  const code = shopCode.value
  if (!code || !_token.value) throw new Error('認証が必要です')
  // by/byId は始めた人（オーナーの端末名。スタッフはサーバーがトークンの本人で刻む・段 2-2）
  return _api(`/store/${code}/sessions`, { method: 'POST', body: JSON.stringify({ type, by: deviceName.value || '', byId: actorId() }) })
}

// PUT /store/:code/sessions/:id  { status, itemCount }
export async function updateSession(sessionId: string | null | undefined, status: string, itemCount: unknown = 0): ApiResult {
  const code = shopCode.value
  if (!code || !_token.value || !sessionId) return
  return _api(`/store/${code}/sessions/${sessionId}`, {
    method: 'PUT',
    body:   JSON.stringify({ status, itemCount }),
  })
}

// DELETE /store/:code/sessions/:id
// 進行中だけを破棄する（完了済みはサーバーが 409 で拒否）。破棄は24時間取り戻せるので、
// 取り戻したときに数量を戻すための下書き（端末にあれば）を一緒に送る。
export async function deleteSession(sessionId: string | null | undefined, { draft = null }: { draft?: unknown } = {}): ApiResult {
  const code = shopCode.value
  if (!code || !_token.value || !sessionId) return
  return _api(`/store/${code}/sessions/${sessionId}`, {
    method: 'DELETE',
    ...(draft ? { body: JSON.stringify({ draft }) } : {}),
  })
}

// GET /store/:code/sessions/discarded … 24時間以内に破棄した（取り戻せる）セッション
export async function getDiscardedSessions(): ApiResult {
  const code = shopCode.value
  if (!code || !_token.value) return []
  return _api(`/store/${code}/sessions/discarded`)
}

// POST /store/:code/sessions/:id/restore … 破棄を取り消す。{ ok, session, payload }
export async function restoreSession(sessionId: string | null | undefined): ApiResult {
  const code = shopCode.value
  if (!code || !_token.value || !sessionId) return null
  return _api(`/store/${code}/sessions/${sessionId}/restore`, { method: 'POST' })
}

// POST /store/:code/sessions/:id/reopen … 完了した棚卸を続きから再開（User決定 2026-11-30・migration 0039）
// 失敗はサーバーの理由（code・error）つきの例外。成功は { ok, session: { id, status:'active', reopenedAt, reopenAsOf } }
export async function reopenSession(sessionId: string | null | undefined): ApiResult {
  const code = shopCode.value
  if (!code || !_token.value || !sessionId) throw new Error('ログインが必要です')
  const who = new URLSearchParams({ by: deviceName.value || '', byId: actorId() })
  return _api(`/store/${code}/sessions/${sessionId}/reopen?${who}`, { method: 'POST' })
}

// POST /store/:code/sessions/purge-unfinished
// 品目マスタの一括削除に合わせて、完了していない棚卸・発注（中断中・取り戻せる破棄）を完全に消す。
// 失敗（未対応の古いサーバーを含む）は例外。呼び出し側は品目を消さずに止まる
export async function purgeUnfinishedSessions(): ApiResult {
  const code = shopCode.value
  if (!code || !_token.value) throw new Error('ログインが必要です')
  return _api(`/store/${code}/sessions/purge-unfinished`, { method: 'POST' })
}

// GET /store/:code/sessions/:id/lines
// 端末に snapshot が無い完了済み棚卸の明細を D1 から読む（DATA-002 Phase 1 / R-001）。
// 見つからない・他店舗のIDは 404 が返る。呼び出し側で握って従来の案内へ倒す。
export async function getSessionLines(sessionId: string | null | undefined): ApiResult {
  const code = shopCode.value
  if (!code || !_token.value || !sessionId) return null
  return _api(`/store/${code}/sessions/${sessionId}/lines`)
}

// POST /store/:code/sessions/:id/complete
//
// 契約は `sessions.type` で分かれる（DATA-002 §1 / api-design §3.1）。
//   stock … `{ inventory, prices, takenAt, snapshot }`。3テーブルを1トランザクションで書く
//   order … `{ itemCount }` だけ。snapshot も非空 inventory も 400 になる
//
// **body は呼び出し側が組み立てたものをそのまま送る。** ここで形を固定していたため、
// 発注セッションでも棚卸の形で送られていた。完了の再送は fingerprint が一致する必要が
// あるので（`409 completion_intent_conflict`）、送る内容を途中で作り替えないことも重要。
// 組み立ては services/sessionCompletion.js が一手に引き受ける。
export async function completeSession(sessionId: string | null | undefined, body: unknown): ApiResult {
  const code = shopCode.value
  if (!code || !_token.value || !sessionId) return
  // 完了した人（段 2-2）はクエリで渡す。body は再送の照合に使うので送ったものから変えない
  const who = new URLSearchParams({ by: deviceName.value || '', byId: actorId() })
  return _api(`/store/${code}/sessions/${sessionId}/complete?${who}`, {
    method: 'POST',
    body:   JSON.stringify(body ?? {}),
  })
}
