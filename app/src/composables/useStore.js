import { ref, computed } from 'vue'
import { diffConfig } from '../services/configPatch.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { HTTP_BASE as BASE, apiFetch as _api } from '../utils/api.js'
import { onReconnect } from './useConnectivity.js'

// ── モジュールスコープ シングルトン ───────────────────────────────────────────
// 店舗コードは英字4〜8桁（Worker の /store/:code と同じ形）。
const _SHOP_CODE_RE = /^[A-Z]{4,8}$/i
export function isValidShopCode(code) { return typeof code === 'string' && _SHOP_CODE_RE.test(code) }

// 保存された店舗コードが壊れていたら（"undefined" など）、この端末のデータの持ち主（dataOwner）から直す。
// 2026-10-03 本番で、サーバーの返事に店舗コードが無いまま "undefined" を保存し、ホームが「Not found」になった。
function _initialShopCode() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.shopCode)
    if (saved == null || isValidShopCode(saved)) return saved ?? ''
    const owner = localStorage.getItem(STORAGE_KEYS.dataOwner)
    const fixed = isValidShopCode(owner) ? owner : ''
    if (fixed) localStorage.setItem(STORAGE_KEYS.shopCode, fixed)
    else localStorage.removeItem(STORAGE_KEYS.shopCode)
    return fixed
  } catch (_) { return '' }
}
export const shopCode  = ref(_initialShopCode())
export const activeRoom = ref(null)  // D1 に記録されている進行中ルームコード

// ── D1保存の状態と未送信の再送 ────────────────────────────────────────────────
// 'idle' = 全て保存済み / 'saving' = 送信中 / 'pending' = 送信失敗（再送待ち）
export const saveState = ref('idle')

/**
 * 未送信キュー（DATA-002 Phase 2 / CCレビュー修正）
 *
 * 保存対象を `kind + shopCode + resourceId` で識別し、同じ対象は**最新版へ集約**する
 * （latest-wins）。以前は種類ごとの配列にpayloadを積むだけだったため、
 *
 *   1. Aの保存が失敗してキューに入る
 *   2. 同じ対象の新しいBが直接保存に成功する
 *   3. 再送がAを送り、サーバー上のBがAへ巻き戻る
 *
 * という取り違えが起きていた。すべての保存に単調増加の `rev` を振り、
 *   - 成功 → その rev 以下のキュー項目を破棄（3を防ぐ）
 *   - 失敗 → 既存項目より rev が新しいときだけ入れ替え
 * とすることで、古い版が新しい版を上書きしない。
 *
 * 各項目は**自分が属する shopCode を持つ**。401 で失効したとき、認証ハンドラが
 * `shopCode` を空にした後で catch が走るため、「現在の shopCode」で鍵を作ると
 * 送信対象が別名で入り、再起動時に読み捨てられて消えていた。
 * 送信は現在の店舗の項目だけを対象にするので、別店舗へログインしても旧店舗の
 * 未送信データは送られない（アカウント境界）。
 */
const _queue = new Map()     // key -> { key, kind, shopCode, resourceId, rev, payload }
let _rev = 0                 // 保存要求ごとの単調増加リビジョン
let _retryTimer = null
let _saveGeneration = 0
let _draining = null         // 実行中のdrain（同時実行を1本に束ねる）
let _authBlocked = false     // 認証失効。再ログインまで送らない
// 同一対象への送信レーン（key -> 実行中のPromise）。
//
// **直接保存とキューの再送は同じレーンを通す。** 以前は `_drain` がレーンを通さずに
// 直接送っていたため、「Aの再送が飛んでいる最中に新しいBを直接保存」すると2本が
// 同時にサーバーへ向かい、遅れて決着したAが新しいBを最終状態として上書きできた。
// レーンは key（kind + shopCode + resourceId）単位なので、別の対象は待たされない。
const _inflight = new Map()

// 再送の連続失敗回数。ユーザーへ「保存できていない」と伝える判断に使う（1回目の失敗では出さない）。
export const saveFailures = ref(0)
// 未送信データを端末に保存できているか。false = この端末では再起動をまたげない（容量不足等）。
export const pendingPersisted = ref(true)
// 端末に保持できなかった未送信件数（0 なら全件保持できている）。
export const unpersistedCount = ref(0)
// サーバーに拒否されて捨てた保存（400/409/413 など再送しても直らないもの）。
// 黙って消すと「保存したつもり」が残るため、UIで提示するために持つ。
export const rejectedSaves = ref([])
// キューは非リアクティブな Map なので、件数をミラーして computed から読めるようにする。
// 数えるのは**現在の店舗ぶんだけ**。別店舗の残りをバナーの件数に混ぜない。
const _pendingSize = ref(0)
const _queueVersion = ref(0)   // 同じ件数のまま中身が差し替わったときも一覧を作り直すため
export const pendingCount = computed(() => _pendingSize.value)

const _ENDPOINT = {
  // 差分（_patch・SYNC-1b）は別の道へ。知らない古い Worker では 404 になり、差分を設定として保存しない
  config:    { path: (code, p) => (p?._patch ? `/store/${code}/config/patch` : `/store/${code}/config`), method: 'PUT', methodOf: p => (p?._patch ? 'POST' : 'PUT') },
  inventory: { path: (code) => `/store/${code}/inventory`,  method: 'PUT'  },
  snapshot:  { path: (code) => `/store/${code}/history`,    method: 'POST' },
  order:     { path: (code) => `/store/${code}/orders`,     method: 'POST' },
  movement:  { path: (code) => `/store/${code}/movements`,  method: 'POST' },
  task:      { path: (code) => `/store/${code}/tasks`,      method: 'POST' },
}
const _LABEL = {
  config: '品目', inventory: '棚卸データ', snapshot: '棚卸の明細',
  order: '発注', movement: '入出庫', task: 'やること',
}

function _key(kind, code, resourceId) { return `${kind}:${code ?? ''}:${resourceId ?? ''}` }

/**
 * 保存対象の識別子。
 *  - snapshot は sessionId が正本。日付にすると同じ日の2回目の棚卸が1回目を潰す
 *    （どちらもサーバーへ届かない）。sessionId を持たない legacy 行だけ日付へ落とす。
 *  - order / movement は id。
 *  - config / inventory は店舗に1つなので空。
 */
function _resourceId(kind, payload) {
  if (kind === 'snapshot') {
    return payload?.sessionId ? String(payload.sessionId) : (payload?.date ?? '')
  }
  if (kind === 'order' || kind === 'movement' || kind === 'task') return payload?.id ?? ''
  return ''
}

/** 現在の店舗に属する未送信項目 */
function _activeEntries() {
  const code = shopCode.value
  return [..._queue.values()].filter(e => e.shopCode === code)
}

/**
 * 現在の認証主体。**論理要求を作った時点で捕まえる**ための値。
 *
 * 送信直前に読み直すと、レーン待ちの間に別アカウントでログインした場合に
 * 「旧アカウントで作った保存を、新しいトークンで送る」ことができてしまう。
 * useAuth は useStore を import しているため（循環になる）、api.js と同じく
 * localStorage を直接読む。
 */
function _authIdentity() {
  // トークンそのものは入れ替わる（SEC-006）ので、店舗とスタッフで「同じアカウントか」を見る
  try {
    if (!localStorage.getItem(STORAGE_KEYS.authToken)) return ''
    const staff = JSON.parse(localStorage.getItem(STORAGE_KEYS.authStaff) || 'null')
    return `${localStorage.getItem(STORAGE_KEYS.shopCode) ?? ''}|${staff?.id ?? 'owner'}`
  } catch (_) { return '' }
}

/**
 * 同じ対象への送信を1本のレーンへ入れる。直接保存も再送もここを通る。
 * 先行が無ければ待たずに実行する（要求を1tick遅らせない）。
 * 先行の成否は問わない — 失敗はキューが引き継ぐので、ここで守るのは順序だけ。
 */
function _lane(key, task) {
  const prev = _inflight.get(key)
  const run  = prev ? prev.catch(() => {}).then(task) : task()
  _inflight.set(key, run)
  run.catch(() => {}).then(() => { if (_inflight.get(key) === run) _inflight.delete(key) })
  return run
}

/**
 * 失敗の種類を分ける。
 *  'auth'      … 認証失効。再ログインするまで送っても無駄なので drain を止める
 *  'permanent' … サーバーが内容を拒否した。何度送っても直らないので捨てて提示する
 *  'retry'     … 通信断・5xx・429。時間を置いて再送する
 */
const _FORBIDDEN_CODES = new Set(['forbidden', 'task_forbidden', 'checklist_forbidden'])
function _classify(err) {
  const s = err?.status
  // 権限が無い（スタッフの役割で断られた）403 は、送り直しても通らない。その1件だけを拒否にする。
  // 'auth' にするとキュー全体が止まり、やることなど権限のある保存まで届かなくなる（2026-11-02）
  if (s === 403 && _FORBIDDEN_CODES.has(err?.code)) return 'permanent'
  if (s === 401 || s === 403) return 'auth'
  if (s === 429) return 'retry'
  if (typeof s === 'number' && s >= 500) return 'retry'
  if (typeof s === 'number' && s >= 400) return 'permanent'
  return 'retry'   // status を持たない = ネットワーク断
}

function _syncSize() { _pendingSize.value = _activeEntries().length; _queueVersion.value++ }

// 棚卸データ（店舗に1つの丸ごと保存）を最後に送れた版の savedAt。
// これより後に入れた品目が「未送信の品目」
const _inventorySentAt = ref((() => {
  try { return Number(localStorage.getItem(STORAGE_KEYS.inventorySentAt)) || 0 } catch (_) { return 0 }
})())
function _noteSent(kind, payload) {
  if (kind !== 'inventory' || typeof payload?.savedAt !== 'number') return
  if (payload.savedAt <= _inventorySentAt.value) return
  _inventorySentAt.value = payload.savedAt
  try { localStorage.setItem(STORAGE_KEYS.inventorySentAt, String(payload.savedAt)) } catch (_) {}
}

/**
 * 未送信の中身（ヘッダーの帯をタップしたときに出す）。現在の店舗ぶん、新しい順。
 *   [{ key, kind, label, items: [{ name, qty, unit, at }] | null, note }]
 * 棚卸データは品目ごとに、最後に送れた版より後に入れたものを出す。
 */
export const pendingDetails = computed(() => {
  void _queueVersion.value
  return _activeEntries().sort((a, b) => b.rev - a.rev).map(e => {
    const base = { key: e.key, kind: e.kind, label: _LABEL[e.kind] ?? e.kind, items: null, note: '' }
    const p = e.payload ?? {}
    if (e.kind === 'inventory') {
      const sentAt = _inventorySentAt.value
      base.items = Object.entries(p.inventory ?? {})
        .filter(([, v]) => v && (v.updatedAt ?? 0) > sentAt)
        .map(([name, v]) => ({ name, qty: v.qty, unit: v.unit ?? '', at: v.updatedAt ?? null }))
        .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
      const removed = Object.entries(p.removedAt ?? {}).filter(([, at]) => at > sentAt).length
      if (removed) base.note = `未入力に戻した ${removed}品目`
    } else if (e.kind === 'snapshot') {
      base.note = p.date ? `${p.date} の棚卸` : ''
    } else if (Array.isArray(p.lines)) {   // 発注・入出庫
      base.items = p.lines.filter(l => l?.item).map(l => ({ name: l.item, qty: l.qty, unit: l.unit ?? '', at: null }))
      base.note = [p.date, p.supplier].filter(Boolean).join(' ')
    } else if (e.kind === 'task') {
      base.note = p.text || ''
    }
    return base
  })
})

// 失敗した保存をキューへ入れる（同じ対象は新しい rev だけを残す）
// 「変えたところだけ」（SYNC-1）の送信どうしを1つにまとめる。新しい方の値を使い、変えた項目は両方、
// 変える前に見ていた値（base）は古い方を残す。片方が丸ごと（changed なし）なら丸ごと
function _mergePatch(older, newer) {
  if (!Array.isArray(older?.changed) || !Array.isArray(newer?.changed)) return newer
  return { ...newer, changed: [...new Set([...older.changed, ...newer.changed])], base: { ...(newer.base || {}), ...(older.base || {}) } }
}

function _enqueue(kind, code, resourceId, rev, payload) {
  const key = _key(kind, code, resourceId)
  const cur = _queue.get(key)
  if (cur && cur.rev > rev) { cur.payload = _mergePatch(payload, cur.payload); return }   // 既により新しい版が待っている
  if (cur) payload = _mergePatch(cur.payload, payload)
  _queue.set(key, { key, kind, shopCode: code, resourceId, rev, payload })
  _syncSize()
}

// 保存が成功した対象について、その版以前の待ち項目を捨てる。
// これをしないと「新しいBが成功した後に古いAを再送して巻き戻す」が起きる。
function _ack(kind, code, resourceId, rev) {
  const key = _key(kind, code, resourceId)
  const cur = _queue.get(key)
  if (cur && cur.rev <= rev) { _queue.delete(key); _syncSize() }
}

function _persistPending() {
  _syncSize()
  if (_queue.size === 0) {
    try { localStorage.removeItem(STORAGE_KEYS.pendingSaves) } catch (_) {}
    pendingPersisted.value = true
    unpersistedCount.value = 0
    return
  }
  // 新しいものから順に、入るところまで書く。切り捨てた分は件数として必ず表に出す
  // （以前は snapshot 20件・order/movement 200件で黙って slice しており、
  //   端末に残っていない変更まで「端末に保存済み」と表示していた）。
  const items = [..._queue.values()].sort((a, b) => b.rev - a.rev)
  const mine  = (list) => list.filter(e => e.shopCode === shopCode.value).length
  for (let take = items.length; take >= 0; take--) {
    try {
      localStorage.setItem(STORAGE_KEYS.pendingSaves, JSON.stringify({
        rev:   _rev,
        items: items.slice(0, take),
      }))
      // 表に出すのは現在の店舗ぶんの未保持件数。pendingCount と母数を揃えないと
      // バナーが「3件のうち5件が保持できていません」のような数え方になる。
      unpersistedCount.value = Math.max(0, mine(items) - mine(items.slice(0, take)))
      pendingPersisted.value = unpersistedCount.value === 0
      return
    } catch (_) { /* 容量不足。1件減らして再挑戦 */ }
  }
  // 空配列すら書けない（localStorage自体が使えない）
  try { localStorage.removeItem(STORAGE_KEYS.pendingSaves) } catch (_) {}
  unpersistedCount.value = mine(items)
  pendingPersisted.value = false
}

// 拒否された保存はリロードしても消えないようにする。
// メモリだけに持つと、再読み込みで「保存できなかった」事実だけが消え、
// ユーザーは入力し直す必要があることに気づけない。
function _persistRejected() {
  try {
    if (rejectedSaves.value.length === 0) localStorage.removeItem(STORAGE_KEYS.rejectedSaves)
    else localStorage.setItem(STORAGE_KEYS.rejectedSaves, JSON.stringify(rejectedSaves.value))
  } catch (_) {}
}

function _reject(kind, code, resourceId, err) {
  rejectedSaves.value = [...rejectedSaves.value, {
    kind, label: _LABEL[kind] ?? kind, shopCode: code, resourceId,
    status: err?.status ?? null, message: err?.message ?? '保存できませんでした', at: Date.now(),
  }]
  _persistRejected()
}

/**
 * 起動時に前回の未送信分を復元する。
 *
 * 別の店舗でログイン中なら、その店舗のものだけを残す（アカウント境界・事故S-10）。
 * **ログアウト状態（shopCode が空）では捨てない。** 401 で失効した直後は shopCode が
 * 空になっており、ここで捨てると「認証が切れた瞬間の最新版」が失われる。
 * 同じ店舗へ再ログインすれば clearAuthBlock() から送り直し、別店舗へログインすれば
 * useAuth の accountReset → resetAccountData() がまとめて破棄する。
 */
function _restorePending() {
  let raw = null
  try { raw = localStorage.getItem(STORAGE_KEYS.pendingSaves) } catch (_) { return }
  if (!raw) return
  let saved = null
  try { saved = JSON.parse(raw) } catch (_) { saved = null }
  const drop = () => { try { localStorage.removeItem(STORAGE_KEYS.pendingSaves) } catch (_) {} }
  if (!saved || typeof saved !== 'object' || !Array.isArray(saved.items)) { drop(); return }

  const current = shopCode.value
  for (const it of saved.items) {
    if (!it || !_ENDPOINT[it.kind]) continue
    // 旧形式（項目に shopCode が無く、保存側が1つ持っていた）からの移行
    const code = it.shopCode ?? saved.shopCode
    if (!code) continue
    // 別店舗でログイン中なら前の店舗ぶんは持ち込まない
    if (current && code !== current) continue
    const key = _key(it.kind, code, it.resourceId)
    _queue.set(key, {
      key, kind: it.kind, shopCode: code, resourceId: it.resourceId ?? '',
      rev: Number.isFinite(it.rev) ? it.rev : 0,
      payload: it.payload,
    })
  }
  if (_queue.size === 0) { drop(); return }
  // 復元後の採番が既存 rev と衝突しないよう、保存時点の最大値から続ける
  _rev = Math.max(Number.isFinite(saved.rev) ? saved.rev : 0, ...[..._queue.values()].map(e => e.rev), 0)
  _syncSize()
  saveState.value = _pendingSize.value > 0 ? 'pending' : 'idle'
  // 落とした項目があれば、端末側の記録も現在の内容へ合わせる
  _persistPending()
}

function _restoreRejected() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.rejectedSaves)
    if (!raw) return
    const saved = JSON.parse(raw)
    if (Array.isArray(saved)) rejectedSaves.value = saved.filter(r => r && typeof r === 'object')
  } catch (_) {}
}

_restorePending()
_restoreRejected()

function _settle() {
  _syncSize()
  saveState.value = _pendingSize.value === 0 ? 'idle' : 'pending'
  if (saveState.value === 'idle') saveFailures.value = 0
  _persistPending()
}

// 失敗が続くほど間隔を空ける（8秒 → 最大2分）。復旧しない障害で毎8秒叩き続けない。
function _scheduleRetry() {
  if (_retryTimer || _authBlocked) return
  const delay = Math.min(8000 * 2 ** Math.max(0, saveFailures.value - 1), 120_000)
  _retryTimer = setTimeout(() => { _retryTimer = null; retryPendingSaves() }, delay)
}

/**
 * 未送信データをまとめて再送する（起動・接続復帰・タイマー・手動から呼ばれる）。
 * 同時に呼ばれても drain は1本に束ねる。並行に走ると同じ項目を二重送信し、
 * 片方の shift でもう片方の成功を取りこぼす。
 */
export function retryPendingSaves() {
  if (_draining) return _draining
  _draining = _drain().finally(() => { _draining = null })
  return _draining
}

/**
 * キュー1件を送る（レーンの中で実行される）。
 *
 * レーン待ちの間に状況が変わりうるので、**送る直前にキューを読み直す**。
 *   - 項目が消えている = 同じ対象の直接保存が成功した → 何も送らない
 *     （古い版を送り直して新しい版を巻き戻さない）
 *   - 新しい版へ差し替わっている → 新しい方を送る
 */
async function _sendQueued(key, code, generation) {
  if (generation !== _saveGeneration || code !== shopCode.value) return 'stale'
  const cur = _queue.get(key)
  if (!cur) return 'done'
  const ep = _ENDPOINT[cur.kind]
  if (!ep) { _queue.delete(key); return 'done' }
  try {
    await _api(ep.path(code, cur.payload), { method: ep.methodOf?.(cur.payload) ?? ep.method, body: JSON.stringify(cur.payload) })
    if (generation !== _saveGeneration || code !== shopCode.value) return 'stale'
    _noteSent(cur.kind, cur.payload)
    _ack(cur.kind, code, cur.resourceId, cur.rev)
    return 'ok'
  } catch (err) {
    const cls = _classify(err)
    // 401 の判定は stale より先に行う。api.js の失効ハンドラが同期的に shopCode を
    // 空にするため、stale で先に抜けると認証失効を検知できず再送を続けてしまう。
    if (cls === 'auth') { _authBlocked = true; return 'auth' }
    if (generation !== _saveGeneration || code !== shopCode.value) return 'stale'
    if (cls === 'permanent') {
      _queue.delete(key)
      _syncSize()
      _reject(cur.kind, code, cur.resourceId, err)
      return 'permanent'
    }
    return 'retry'
  }
}

async function _drain() {
  const generation = _saveGeneration
  const code = shopCode.value
  if (!code || !BASE || _authBlocked) return
  // 送信中にアカウントが切り替わったか。401 で shopCode が空になった場合も含む。
  const stale = () => generation !== _saveGeneration || code !== shopCode.value
  const before = _pendingSize.value

  // rev 昇順＝発生順に送る。送信中に新しい版が入っても、その項目は次のdrainで送る。
  // 対象は現在の店舗ぶんだけ（別店舗の未送信データを送らない＝アカウント境界）。
  for (const entry of _activeEntries().sort((a, b) => a.rev - b.rev)) {
    if (stale()) return
    // 直接保存と同じレーンへ入れる。同じ対象を同時にサーバーへ向かわせない。
    const outcome = await _lane(entry.key, () => _sendQueued(entry.key, code, generation))
    // saveState は現在の店舗ぶんの件数から決め直す。401 で shopCode が空になった
    // 直後に 'saving' のまま残すと、ログアウト後の画面に空のバナーが出続ける。
    if (outcome === 'auth')  { _settle(); return }
    if (outcome === 'stale') return
    if (outcome === 'retry') break   // retry可能な失敗。以降はまとめて次回へ
  }

  _syncSize()
  // 1件も減らせなければ失敗回数を進める（＝間隔を空け、UIの警告を強める）
  if (_pendingSize.value > 0 && _pendingSize.value >= before) saveFailures.value++
  else if (_pendingSize.value > 0) saveFailures.value = 0
  _settle()
  if (saveState.value === 'pending') _scheduleRetry()
}

onReconnect(() => retryPendingSaves())

// 起動直後に呼ぶ。前回のアプリ終了時に残っていた未送信分をここから再送し始める
// （接続復帰イベントは待たない＝起動時点で既にオンラインなら即座に送る）。
export function resumePendingSaves() {
  if (_pendingSize.value === 0) return false
  retryPendingSaves()
  return true
}

// 拒否された保存の通知をユーザーが読んだあと消す（内容は復元できないので確認のみ）。
export function dismissRejectedSaves() {
  rejectedSaves.value = []
  _persistRejected()
}

/**
 * 401 で認証が失効したときに、**ローカルを消す前に**呼ぶ（App.vue の失効ハンドラ）。
 *
 * 失効ハンドラは shopCode を空にしてから業務データを消す。その前にここで
 *  - 再送を止める（無駄な401を積み重ねない）
 *  - 未送信分を元の shopCode に紐付けて端末へ書く
 * を済ませておかないと、失効の原因になった最新版がそのまま失われる。
 *
 * @param {string} code 失効した時点の店舗コード
 */
export function noteAuthInvalidated(code) {
  _authBlocked = true
  if (_retryTimer) { clearTimeout(_retryTimer); _retryTimer = null }
  // 直接保存の catch がまだ走っていない場合に備え、現在分を確実に書き出す
  _persistPending()
  _persistRejected()
  return code ?? shopCode.value
}

/**
 * 再ログイン後に呼ぶ。認証失効で止めていた再送を再開する。
 * 送るのは現在の店舗ぶんだけなので、別店舗へログインした場合は旧店舗の
 * 未送信データを送らない（_drain の _activeEntries）。
 *
 * **drain の完了を await できる。** 呼び出し側（App.onAuthDone）は、未送信を送り切る前に
 * リモートを読み込んでローカルへ反映してはいけない。同じ店舗へ再ログインした直後は
 * 端末側にサーバーより新しい版が残っているため、先に pull すると古いリモートで
 * 上書きしてしまう。
 *
 * @returns {Promise<{ wasBlocked: boolean, drained: boolean, pending: number }>}
 *   drained = この店舗の未送信を送り切れた
 */
export function clearAuthBlock() {
  const wasBlocked = _authBlocked
  _authBlocked = false
  _syncSize()
  const done = () => ({ wasBlocked, drained: _pendingSize.value === 0, pending: _pendingSize.value })
  if (_pendingSize.value === 0) return Promise.resolve(done())
  saveState.value = 'pending'
  return Promise.resolve(retryPendingSaves()).then(done, done)
}

/**
 * 送信せずに未送信キューへ入れる（端末へも書く）。
 *
 * 認証失効の瞬間に「まだ送っていないデバウンス中の変更」を、無効なトークンで
 * 送りつけずに失効時点の店舗へ紐付けて残すために使う（App の失効ハンドラ）。
 * 再ログイン後の drain が改めて送る。
 *
 * @param {string} kind    _ENDPOINT のキー（config / inventory / snapshot / order / movement）
 * @param {object} payload 保存内容
 * @param {object} opts    { shopCode, resourceId }
 */
export function queuePendingSave(kind, payload, { shopCode: code = shopCode.value, resourceId } = {}) {
  if (!_ENDPOINT[kind] || !code || payload == null) return false
  _enqueue(kind, code, resourceId ?? _resourceId(kind, payload), ++_rev, payload)
  _persistPending()
  if (code === shopCode.value) saveState.value = 'pending'
  return true
}

/**
 * 保存の共通処理。直接送ってみて、失敗したらキューへ入れる。
 *
 * 同じ対象への保存は**直列化する**。A→Bの順に投げても応答がB→Aの順で返ると、
 * サーバーへ届く順まで入れ替わって古いAが最終値になりうる。Aが決着してからBを送る。
 * キューの再送も同じレーンを通るので、再送と直接保存も入れ替わらない。
 *
 * **generation / shopCode / 認証主体は、ここ（＝論理要求を作った時点）で確定させる。**
 * 実際の送信はレーン待ちのぶんだけ後になるため、送信開始時に読み直すと
 * 「旧アカウントで作った保存が、新しいトークン・新しい店舗の文脈で送られる」ことが起きる。
 *
 * @returns {Promise<{ ok: boolean, result: any }>} ok = サーバーへ保存済み
 */
function _save(kind, resourceId, payload) {
  if (!shopCode.value || !BASE) return Promise.resolve({ ok: false, result: null })
  const code = shopCode.value
  const key  = _key(kind, code, resourceId)
  // 待っている古い版があれば、変えた項目を合わせて送る（成功すると古い版は捨てられるため）
  const waiting = _queue.get(key)
  if (waiting) payload = _mergePatch(waiting.payload, payload)
  const ticket = {
    kind, code, resourceId, payload,
    rev:        ++_rev,
    generation: _saveGeneration,
    identity:   _authIdentity(),
  }
  return _lane(key, () => _sendOnce(ticket))
}

async function _sendOnce({ kind, code, resourceId, payload, rev, generation, identity }) {
  const ep = _ENDPOINT[kind]
  // アカウント切替で捨てられた要求は送らない（別アカウントへ書き込まない）。
  // resetAccountData が旧店舗ぶんを破棄済みなので、キューへも戻さない。
  if (generation !== _saveGeneration) return { ok: false, result: null }
  // 店舗または認証主体が作成時から変わっている。新しい資格情報で旧要求を送らず、
  // 作成時点の店舗の未送信キューへ確定する。同じ店舗へ戻れば drain が改めて送る。
  if (code !== shopCode.value || identity !== _authIdentity()) {
    _enqueue(kind, code, resourceId, rev, payload)
    _settle()
    return { ok: false, result: null }
  }
  saveState.value = 'saving'
  try {
    const result = await _api(ep.path(code, payload), { method: ep.methodOf?.(payload) ?? ep.method, body: JSON.stringify(payload) })
    if (generation !== _saveGeneration) return { ok: false, result: null }
    _noteSent(kind, payload)
    // 自分より古い待ち項目を捨てる（古い版で上書きされるのを防ぐ）
    _ack(kind, code, resourceId, rev)
    _settle()
    return { ok: true, result }
  } catch (err) {
    // アカウント切替（別店舗ログイン・削除）だけが「捨ててよい」。
    // shopCode が空になっただけの状態（401の失効ハンドラ）では捨てない。
    // ここで捨てると 401 を起こした最新版そのものが失われる。
    if (generation !== _saveGeneration) return { ok: false, result: null }
    const cls = _classify(err)
    if (cls === 'permanent') {
      _reject(kind, code, resourceId, err)
      _settle()
      // 呼び出し側が拒否の理由で分岐できるように返す（例: 確定済みの棚卸 snapshot_locked）
      return { ok: false, result: null, rejected: { status: err?.status ?? null, code: err?.code ?? null } }
    }
    if (cls === 'auth') _authBlocked = true
    _enqueue(kind, code, resourceId, rev, payload)
    // 現在の店舗ぶんの件数から状態を決める（401 直後は shopCode が空なので idle に戻る）
    _settle()
    _scheduleRetry()
    return { ok: false, result: null }
  }
}

// ── 店舗コード 確認・読み込み ──────────────────────────────────────────────────
export async function loadStore(code) {
  const store = await _api(`/store/${code}`)
  // 返事に店舗コードが無い（途中のエラーページなど）ときは、保存している店舗コードを書き換えない
  if (!isValidShopCode(store?.shopCode)) throw new Error('店舗の情報を読み取れませんでした')
  shopCode.value  = store.shopCode
  activeRoom.value = store.activeRoom
  localStorage.setItem(STORAGE_KEYS.shopCode, store.shopCode)
  return store
}

// ── 店舗情報の読み取り専用取得（状態を変更しない） ─────────────────────────────
export async function fetchStoreInfo(code) {
  try { return await _api(`/store/${code}`) } catch { return null }
}

// ── 品目リスト ────────────────────────────────────────────────────────────────
export async function loadConfigFromD1() {
  if (!shopCode.value) return null
  return _api(`/store/${shopCode.value}/config`).catch(() => null)
}

// ── 設定は変えたところだけ送る（SYNC-1b・D-053・User決定 2026-12-03）──
// 以前は丸ごと送り、サーバーはそのまま置き換えた。古い設定を持つ端末の保存で、他の人の変更（発注点・並べ方など）が黙って戻った。
// サーバーから受けて手元に当てた設定（端末の形）と版を覚えておき、そこからの差分だけを送る。
// サーバーが版を返さない（古い Worker）・まだ読んでいないときは、これまでどおり丸ごと。
let _cfgBase = null   // { config, version }
/** サーバーの設定を手元に当てた直後に呼ぶ（config は当てた後の手元を serialize したもの） */
export function noteConfigBase(config, version) {
  const v = Number(version)
  _cfgBase = config && typeof config === 'object' && Number.isFinite(v) ? { config: JSON.parse(JSON.stringify(config)), version: v } : null
}
export function _configBase() { return _cfgBase }
let _cfgRebaseHook = null
/** 保存の間に他の人が設定を変えていた: (サーバーの重ねた設定, 版, 送った手元) を受けて手元をそろえる（App） */
export function setConfigRebaseHook(fn) { _cfgRebaseHook = typeof fn === 'function' ? fn : null }

export async function saveConfigToD1(configData) {
  const base = _cfgBase
  if (base) {
    const patch = diffConfig(base.config, configData)
    if (!patch) return true
    const r = await _save('config', '', { _patch: patch, _base: base.version })
    if (r.ok) {
      const res = r.result
      if (res?.config) {
        const { _version, ...srv } = res.config
        noteConfigBase(configData, res.version)   // 仮。フックがサーバーの設定を当てて置き直す
        try { _cfgRebaseHook?.(srv, res.version, configData) } catch (_) { /* そろえられなくても保存はできている */ }
      } else if (Number.isFinite(Number(res?.version))) {
        noteConfigBase(configData, res.version)
      }
      return true
    }
    // 差分を受け付けない（古い Worker の 404 など）: 丸ごとで送り直す
    if (r.rejected && [404, 405].includes(r.rejected.status)) { _cfgBase = null; return saveConfigToD1(configData) }
    return false
  }
  return (await _save('config', '', configData)).ok
}

// ── 棚卸データ ────────────────────────────────────────────────────────────────
export async function loadInventoryFromD1() {
  if (!shopCode.value) return null
  return _api(`/store/${shopCode.value}/inventory`).catch(() => null)
}

export async function saveInventoryToD1(inventoryData) {
  return (await _save('inventory', '', inventoryData)).ok
}

// ── 棚卸履歴 ──────────────────────────────────────────────────────────────────
export async function loadHistoryFromD1() {
  if (!shopCode.value) return null
  return _api(`/store/${shopCode.value}/history`).catch(() => null)
}

/**
 * スナップショットを D1 へ保存する。
 *
 * 識別子は **sessionId**。日付にすると同じ日の2回目の棚卸が1回目のキュー項目を
 * 潰し、片方がサーバーへ届かないまま消えていた。sessionId を持たない legacy 行
 * （過去取込・旧データ）だけ日付へ落とす。D1 側の一意制約も同じ形（migration 0012）。
 *
 * @returns {Promise<{ ok: boolean, result: any }>}
 *   ok = D1へ保存済み。result はサーバー応答（serverRevision / serverSavedAt）。
 *   ok:false は未送信キューへ入れた（端末には残る）ことを意味する。
 */
export async function saveSnapshotToD1(snapshot) {
  return _save('snapshot', _resourceId('snapshot', snapshot), snapshot)
}

// ── 過去棚卸の取込（IMPORT-001）────────────────────────────────────────────────
//
// 未送信キュー（_save）へは載せない。取込は「サーバーに入ったことを確認してから
// 完了と表示する」契約なので、成功／失敗をそのまま呼び出し側へ返す。
// 端末にだけ入った状態を「取り込めた」と見せないため。

/** 1日ぶんを取り込む。原子的・冪等（同じ batchId + date の再送で増えない）。 */
export async function importPastSessionToD1(importBatchId, payload) {
  if (!shopCode.value || !BASE) throw new Error('店舗が未設定です')
  return _api(`/store/${shopCode.value}/imports/${encodeURIComponent(importBatchId)}/sessions`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/** 取込バッチをまとめて取り消す。戻り値の removed が実際にサーバーで消えた件数。 */
export async function cancelPastImportOnD1(importBatchId) {
  if (!shopCode.value || !BASE) throw new Error('店舗が未設定です')
  return _api(`/store/${shopCode.value}/imports/${encodeURIComponent(importBatchId)}`, { method: 'DELETE' })
}

export async function deleteSnapshotFromD1(key) {
  if (!shopCode.value || !BASE) return
  // key は sessionId（現行）または legacy の日付キー
  return _api(`/store/${shopCode.value}/history/${encodeURIComponent(key)}`, { method: 'DELETE' })
    .catch(e => console.warn('[store] snapshot削除失敗:', e.message))
}

// ── 発注 ──────────────────────────────────────────────────────────────────────
export async function loadOrdersFromD1(sinceDays = null) {
  if (!shopCode.value) return null
  const q = sinceDays ? `?sinceDays=${sinceDays}` : ''
  return _api(`/store/${shopCode.value}/orders${q}`).catch(() => null)
}

export async function saveOrderToD1(order) {
  return (await _save('order', _resourceId('order', order), order)).ok
}

export async function deleteOrderFromD1(id) {
  if (!shopCode.value || !BASE) return
  return _api(`/store/${shopCode.value}/orders/${id}`, { method: 'DELETE' })
    .catch(e => console.warn('[store] 発注削除失敗:', e.message))
}

// ── 入出庫 ────────────────────────────────────────────────────────────────────
export async function loadMovementsFromD1(sinceDays = null) {
  if (!shopCode.value) return null
  const q = sinceDays ? `?sinceDays=${sinceDays}` : ''
  return _api(`/store/${shopCode.value}/movements${q}`).catch(() => null)
}

export async function saveMovementToD1(movement) {
  return (await _save('movement', _resourceId('movement', movement), movement)).ok
}

export async function deleteMovementFromD1(id) {
  if (!shopCode.value || !BASE) return
  return _api(`/store/${shopCode.value}/movements/${id}`, { method: 'DELETE' })
    .catch(e => console.warn('[store] 入出庫削除失敗:', e.message))
}

// ── カレンダーのやること ──────────────────────────────────────────────────────
export async function loadTasksFromD1(sinceDays = null) {
  if (!shopCode.value) return null
  const q = sinceDays ? `?sinceDays=${sinceDays}` : ''
  return _api(`/store/${shopCode.value}/tasks${q}`).catch(() => null)
}

// やることの保存の返事を受け取る（SYNC-1: 重ねた結果・消されていた・同じところを先に直されていた）
let _taskResultHook = null
export function setTaskResultHook(fn) { _taskResultHook = typeof fn === 'function' ? fn : null }
export async function saveTaskToD1(task) {
  const r = await _save('task', _resourceId('task', task), task)
  if (r.ok && r.result && _taskResultHook) { try { _taskResultHook(task, r.result) } catch (_) { /* 返事の扱いで保存を失敗にしない */ } }
  return r.ok
}

/** 「全員」のやることに自分の印（段 2-4）。印はサーバーで合流させるので、保存の列を通さずその場で送る */
export async function markTaskInD1(id, done, by, byId) {
  if (!shopCode.value) return null
  return _api(`/store/${shopCode.value}/tasks/${encodeURIComponent(id)}/mark`, {
    method: 'POST', body: JSON.stringify({ done: !!done, by, byId }),
  })
}

// ── チェック表（2026-10-19）。表を作る・直すのは管理者で、その場で送る（保存の列は通さない）──────────────
export async function loadChecklistsFromD1(sinceDays = null) {
  if (!shopCode.value) return null
  const q = sinceDays ? `?sinceDays=${sinceDays}` : ''
  return _api(`/store/${shopCode.value}/checklists${q}`).catch(() => null)
}
export async function saveChecklistToD1(cl) {
  if (!shopCode.value) throw new Error('店舗にログインしていません')
  return _api(`/store/${shopCode.value}/checklists`, { method: 'POST', body: JSON.stringify(cl) })
}
/** やることのお気に入り（ひな形・migration 0035・2026-11-05） */
export async function loadTemplatesFromD1() {
  if (!shopCode.value) return null
  return _api(`/store/${shopCode.value}/templates`).catch(() => null)
}
export async function saveTemplateToD1(t) {
  if (!shopCode.value) throw new Error('店舗にログインしていません')
  return _api(`/store/${shopCode.value}/templates`, { method: 'POST', body: JSON.stringify(t) })
}
/** 項目に✓・「今日はなし」・外す（state null）。印はサーバーで合流させる */
export async function markChecklistInD1(id, date, body) {
  if (!shopCode.value) throw new Error('店舗にログインしていません')
  return _api(`/store/${shopCode.value}/checklists/${encodeURIComponent(id)}/runs/${date}/mark`, { method: 'POST', body: JSON.stringify(body) })
}

/** 変更の記録（AUDIT-001）。target: task | config | checklist | staff、ids は ID（品目は ID と名前）。新しい順 */
export async function loadChangesFromD1({ target = '', ids = [], before = 0, limit = 50 } = {}) {
  if (!shopCode.value) return null
  const q = new URLSearchParams()
  if (target) q.set('target', target)
  const list = ids.filter(Boolean)
  if (list.length) q.set('id', list.join(','))
  if (before) q.set('before', String(before))
  q.set('limit', String(limit))
  return _api(`/store/${shopCode.value}/changes?${q}`).catch(() => null)
}

/**
 * 記録を書き出すために、サーバーから期間で全部読む（RET-001・復元）。
 * kind: 'tasks' | 'checklists' | 'changes'。1回 1000行ずつ、続き（next）が無くなるまで読む。
 * 読めなければ投げる（途中までのファイルを作らない）。
 */
export async function loadExportFromD1(kind, { from = '', to = '' } = {}, maxPages = 200) {
  if (!shopCode.value) throw new Error('店舗にログインしていません')
  const rows = []
  let next = ''
  for (let i = 0; i < maxPages; i++) {
    const q = new URLSearchParams({ kind })
    if (from) q.set('from', from)
    if (to) q.set('to', to)
    if (next) q.set('next', next)
    const r = await _api(`/store/${shopCode.value}/export?${q}`)
    if (!r || !Array.isArray(r.rows)) throw new Error('記録を読めませんでした')
    rows.push(...r.rows)
    if (!r.next) return rows
    next = r.next
  }
  throw new Error('記録が多すぎます。期間を短くしてください')
}

/** 最新の記録の封（REC-001）。書き出したファイルに指紋として残す。読めなければ null */
export async function loadLatestSealFromD1() {
  if (!shopCode.value) return null
  return (await _api(`/store/${shopCode.value}/ledger`).catch(() => null))?.seals?.[0] ?? null
}

/** 進行中のやることの経過（2026-10-23）。足していくだけなので、その場で送る */
export async function loadTaskNotesFromD1(id) {
  if (!shopCode.value) return null
  return _api(`/store/${shopCode.value}/tasks/${encodeURIComponent(id)}/notes`).catch(() => null)
}
export async function addTaskNoteToD1(id, body) {
  if (!shopCode.value) throw new Error('店舗にログインしていません')
  return _api(`/store/${shopCode.value}/tasks/${encodeURIComponent(id)}/notes`, { method: 'POST', body: JSON.stringify(body) })
}

/** 申し送り（2026-10-25）。その場で送る */
export async function loadHandoffsFromD1(sinceDays = 14) {
  if (!shopCode.value) return null
  return _api(`/store/${shopCode.value}/handoffs?sinceDays=${sinceDays}`).catch(() => null)
}
export async function addHandoffToD1(body) {
  if (!shopCode.value) throw new Error('店舗にログインしていません')
  return _api(`/store/${shopCode.value}/handoffs`, { method: 'POST', body: JSON.stringify(body) })
}
export async function actHandoffInD1(id, act, body = {}) {
  if (!shopCode.value) throw new Error('店舗にログインしていません')
  return _api(`/store/${shopCode.value}/handoffs/${encodeURIComponent(id)}/${act}`, { method: 'POST', body: JSON.stringify(body) })
}

// ── アクティブルーム ──────────────────────────────────────────────────────────
export async function updateActiveRoomInD1(roomCode) {
  if (!shopCode.value || !BASE) return
  activeRoom.value = roomCode ?? null
  return _api(`/store/${shopCode.value}/room`, { method: 'PUT', body: JSON.stringify({ roomCode: roomCode ?? null }) })
    .catch(e => console.warn('[store] activeRoom更新失敗:', e.message))
}

// ── 店舗コードをローカルからクリア（ログアウト相当）────────────────────────────
export function clearShopCode() {
  shopCode.value   = ''
  activeRoom.value = null
  localStorage.removeItem(STORAGE_KEYS.shopCode)
}

// アカウント削除・切替時に、旧店舗の未送信データと再送タイマーを破棄する。
// generation更新により、既に待機中の通信が後から失敗してもqueueを復活させない。
export function resetAccountData() {
  _saveGeneration++
  _queue.clear()
  _inflight.clear()
  _rev = 0
  _authBlocked = false
  if (_retryTimer) { clearTimeout(_retryTimer); _retryTimer = null }
  activeRoom.value = null
  saveState.value = 'idle'
  saveFailures.value = 0
  pendingPersisted.value = true
  unpersistedCount.value = 0
  rejectedSaves.value = []
  _syncSize()
  try { localStorage.removeItem(STORAGE_KEYS.pendingSaves) } catch (_) {}
  try { localStorage.removeItem(STORAGE_KEYS.rejectedSaves) } catch (_) {}
}
