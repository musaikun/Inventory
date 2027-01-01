// D1 へ送れなかった保存の待ち行列（未送信キュー）と、その状態の表示用の値（REF-001 で useStore から移した）。
// 送る・再送する・レーンで順序を守るのは useStore。ここは「何が待っているか」を持ち、端末へ書き・読み戻す。
// 端末の値（localStorage）は unknown で受けて、今までと同じ確かめ方で絞る。
import { ref, computed } from 'vue'
import type { Ref } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { TAB_ID } from '../utils/tabId.js'
import { shopCode } from './storeShopCode.js'
import { isMeId } from './useDeviceId.js'
import { mergeQueuedInventory } from './inventoryTabs.js'

type Rec = Record<string, unknown>
function _isRec(v: unknown): v is Rec { return typeof v === 'object' && v !== null }
function _rec(v: unknown): Rec | null { return _isRec(v) ? v : null }

// ── D1保存の状態と未送信の再送 ────────────────────────────────────────────────
// 'idle' = 全て保存済み / 'saving' = 送信中 / 'pending' = 送信失敗（再送待ち）
export const saveState: Ref<'idle' | 'saving' | 'pending'> = ref('idle')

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
export type SaveKind = 'config' | 'inventory' | 'snapshot' | 'order' | 'movement' | 'task' | 'mark'
export interface QueueEntry {
  key: string
  kind: SaveKind
  shopCode: unknown
  resourceId: unknown
  rev: number
  payload: unknown
  at?: number   // 入れた時刻（別のタブの控えと合わせるとき、どちらが新しいか）
}
export const queue = new Map<string, QueueEntry>()
let _rev = 0                 // 保存要求ごとの単調増加リビジョン
export function nextRev(): number { return ++_rev }
export function resetRev(): void { _rev = 0 }

// 再送の連続失敗回数。ユーザーへ「保存できていない」と伝える判断に使う（1回目の失敗では出さない）。
export const saveFailures = ref(0)
// 未送信データを端末に保存できているか。false = この端末では再起動をまたげない（容量不足等）。
export const pendingPersisted = ref(true)
// 端末に保持できなかった未送信件数（0 なら全件保持できている）。
export const unpersistedCount = ref(0)
// サーバーに拒否されて捨てた保存（400/409/413 など再送しても直らないもの）。
// 黙って消すと「保存したつもり」が残るため、UIで提示するために持つ。
export const rejectedSaves: Ref<Rec[]> = ref([])
// キューは非リアクティブな Map なので、件数をミラーして computed から読めるようにする。
// 数えるのは**現在の店舗ぶんだけ**。別店舗の残りをバナーの件数に混ぜない。
export const pendingSize = ref(0)
const _queueVersion = ref(0)   // 同じ件数のまま中身が差し替わったときも一覧を作り直すため
export const pendingCount = computed(() => pendingSize.value)

interface Endpoint { path: (code: unknown, p: unknown) => string; method: string; methodOf?: (p: unknown) => string }
const _isPatch = (p: unknown): boolean => Boolean(_rec(p)?._patch)
export const ENDPOINT: Record<SaveKind, Endpoint> = {
  // 差分（_patch・SYNC-1b）は別の道へ。知らない古い Worker では 404 になり、差分を設定として保存しない
  config:    { path: (code, p) => (_isPatch(p) ? `/store/${String(code)}/config/patch` : `/store/${String(code)}/config`), method: 'PUT', methodOf: p => (_isPatch(p) ? 'POST' : 'PUT') },
  inventory: { path: (code) => `/store/${String(code)}/inventory`,  method: 'PUT'  },
  snapshot:  { path: (code) => `/store/${String(code)}/history`,    method: 'POST' },
  order:     { path: (code) => `/store/${String(code)}/orders`,     method: 'POST' },
  movement:  { path: (code) => `/store/${String(code)}/movements`,  method: 'POST' },
  task:      { path: (code) => `/store/${String(code)}/tasks`,      method: 'POST' },
  mark:      { path: (code, p) => `/store/${String(code)}/checklists/${encodeURIComponent(String(_rec(p)?.id))}/runs/${String(_rec(p)?.date)}/mark`, method: 'POST' },
}
export function isSaveKind(kind: unknown): kind is SaveKind {
  return typeof kind === 'string' && Object.hasOwn(ENDPOINT, kind)
}
const _LABEL: Record<SaveKind, string> = {
  config: '品目', inventory: '棚卸データ', snapshot: '棚卸の明細',
  order: '発注', movement: '入出庫', task: 'やること', mark: 'ルーティン',
}
function _label(kind: unknown): unknown { return isSaveKind(kind) ? _LABEL[kind] : kind }

export function queueKey(kind: unknown, code: unknown, resourceId: unknown): string {
  return `${String(kind)}:${String(code ?? '')}:${String(resourceId ?? '')}`
}

/**
 * 保存対象の識別子。
 *  - snapshot は sessionId が正本。日付にすると同じ日の2回目の棚卸が1回目を潰す
 *    （どちらもサーバーへ届かない）。sessionId を持たない legacy 行だけ日付へ落とす。
 *  - order / movement は id。
 *  - mark（ルーティンの✓）は 表・日・回・項目。同じ項目を付けて外したら、最後の1つだけ送る。
 *  - config / inventory は店舗に1つなので空。
 */
export function resourceIdOf(kind: unknown, payload: unknown): unknown {
  const p = _rec(payload)
  if (kind === 'snapshot') {
    return p?.sessionId ? String(p.sessionId) : (p?.date ?? '')
  }
  if (kind === 'order' || kind === 'movement' || kind === 'task') return p?.id ?? ''
  if (kind === 'mark') return [p?.id, p?.date, p?.slot, p?.itemId].map(x => String(x ?? '')).join('|')
  return ''
}

/** 今の人が送ってよいか。✓は「誰が」をサーバーがログインから決めるので、付けた本人のときだけ送る */
export function isOwnEntry(e: QueueEntry): boolean { return e.kind !== 'mark' || isMeId(_rec(e.payload)?.byId) }
/** 現在の店舗に属する未送信項目 */
export function activeEntries(): QueueEntry[] {
  const code = shopCode.value
  return [...queue.values()].filter(e => e.shopCode === code && isOwnEntry(e))
}

export function syncSize(): void { pendingSize.value = activeEntries().length; _queueVersion.value++ }

// 棚卸データ（店舗に1つの丸ごと保存）を最後に送れた版の savedAt。
// これより後に入れた品目が「未送信の品目」
const _inventorySentAt = ref((() => {
  try { return Number(localStorage.getItem(STORAGE_KEYS.inventorySentAt)) || 0 } catch { return 0 }
})())
export function noteSent(kind: unknown, payload: unknown): void {
  const savedAt = _rec(payload)?.savedAt
  if (kind !== 'inventory' || typeof savedAt !== 'number') return
  if (savedAt <= _inventorySentAt.value) return
  _inventorySentAt.value = savedAt
  try { localStorage.setItem(STORAGE_KEYS.inventorySentAt, String(savedAt)) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

export interface PendingItem { name: unknown; qty: unknown; unit: unknown; at: unknown }
export interface PendingDetail { key: string; kind: SaveKind; label: string; items: PendingItem[] | null; note: string }

/**
 * 未送信の中身（ヘッダーの帯をタップしたときに出す）。現在の店舗ぶん、新しい順。
 *   [{ key, kind, label, items: [{ name, qty, unit, at }] | null, note }]
 * 棚卸データは品目ごとに、最後に送れた版より後に入れたものを出す。
 */
export const pendingDetails = computed((): PendingDetail[] => {
  void _queueVersion.value
  return activeEntries().sort((a, b) => b.rev - a.rev).map(e => {
    const base: PendingDetail = { key: e.key, kind: e.kind, label: _LABEL[e.kind], items: null, note: '' }
    const p = _rec(e.payload) ?? {}
    if (e.kind === 'inventory') {
      const sentAt = _inventorySentAt.value
      base.items = Object.entries(p.inventory ?? {})
        .filter(([, v]) => v && Number(_rec(v)?.updatedAt ?? 0) > sentAt)
        .map(([name, v]) => {
          const r = _rec(v)
          return { name, qty: r?.qty, unit: r?.unit ?? '', at: r?.updatedAt ?? null }
        })
        .sort((a, b) => Number(b.at ?? 0) - Number(a.at ?? 0))
      const removed = Object.entries(p.removedAt ?? {}).filter(([, at]) => Number(at) > sentAt).length
      if (removed) base.note = `未入力に戻した ${removed}品目`
    } else if (e.kind === 'snapshot') {
      base.note = p.date ? `${String(p.date)} の棚卸` : ''
    } else if (Array.isArray(p.lines)) {   // 発注・入出庫
      base.items = p.lines.map(_rec).filter((l): l is Rec => Boolean(l?.item))
        .map(l => ({ name: l.item, qty: l.qty, unit: l.unit ?? '', at: null }))
      base.note = [p.date, p.supplier].filter(Boolean).join(' ')
    } else if (e.kind === 'task') {
      base.note = p.text ? String(p.text) : ''
    } else if (e.kind === 'mark') {
      base.note = [p.label, p.state ? '' : '（外した）'].filter(Boolean).join('')
    }
    return base
  })
})

// 未送信だった✓を送り直した結果を受け取る（useChecklists）
type MarkResultHook = (payload: unknown, result: unknown, rejected: boolean) => void
let _markHook: MarkResultHook | null = null
export function setMarkResultHook(fn: MarkResultHook): void { _markHook = fn }
export function markResult(payload: unknown, result: unknown, rejected: boolean): void { try { _markHook?.(payload, result, rejected) } catch { /* 返事の扱いで保存を失敗にしない */ } }

// 失敗した保存をキューへ入れる（同じ対象は新しい rev だけを残す）
// 「変えたところだけ」（SYNC-1）の送信どうしを1つにまとめる。新しい方の値を使い、変えた項目は両方、
// 変える前に見ていた値（base）は古い方を残す。片方が丸ごと（changed なし）なら丸ごと
export function mergePatch(older: unknown, newer: unknown): unknown {
  const o = _rec(older), n = _rec(newer)
  if (!o || !n || !Array.isArray(o.changed) || !Array.isArray(n.changed)) return newer
  return { ...n, changed: [...new Set([...o.changed, ...n.changed])], base: { ...(_rec(n.base) ?? {}), ...(_rec(o.base) ?? {}) } }
}

function _mergeQueued(kind: SaveKind, older: unknown, newer: unknown): unknown {
  return kind === 'inventory' ? mergeQueuedInventory(older, newer) : mergePatch(older, newer)
}

export function enqueue(kind: SaveKind, code: unknown, resourceId: unknown, rev: number, payload: unknown): void {
  const key = queueKey(kind, code, resourceId)
  const cur = queue.get(key)
  if (cur && cur.rev > rev) { cur.payload = mergePatch(payload, cur.payload); return }   // 既により新しい版が待っている
  if (cur) payload = mergePatch(cur.payload, payload)
  queue.set(key, { key, kind, shopCode: code, resourceId, rev, payload, at: Date.now() })
  syncSize()
}

// 保存が成功した対象について、その版以前の待ち項目を捨てる。
// これをしないと「新しいBが成功した後に古いAを再送して巻き戻す」が起きる。
export function ack(kind: unknown, code: unknown, resourceId: unknown, rev: number): void {
  const key = queueKey(kind, code, resourceId)
  const cur = queue.get(key)
  if (cur && cur.rev <= rev) { queue.delete(key); syncSize() }
}

// 同じブラウザの別のタブも同じ場所へ控えを書く。別のタブの分は消さずに残す（以前は後から書いたタブが丸ごと消していた）。
// 起動時に引き取った分は、ここから先はこのタブの物なので残さない
const _adopted = new Set<string>()
const _ident = (it: Rec): string => `${String(it.tab)}|${queueKey(it.kind, it.shopCode, it.resourceId)}|${String(it.rev)}`
function _otherTabs(): Rec[] {
  try {
    const saved = _rec(JSON.parse(localStorage.getItem(STORAGE_KEYS.pendingSaves) || 'null'))
    if (!Array.isArray(saved?.items)) return []
    return saved.items.filter(_isRec).filter(it => it.tab !== TAB_ID && !_adopted.has(_ident(it)))
  } catch { return [] }
}

export function persistPending(): void {
  syncSize()
  const others = _otherTabs()
  if (queue.size === 0 && others.length === 0) {
    try { localStorage.removeItem(STORAGE_KEYS.pendingSaves) } catch { /* 端末に保存できない・読めないときは諦める */ }
    pendingPersisted.value = true
    unpersistedCount.value = 0
    return
  }
  // 新しいものから順に、入るところまで書く。切り捨てた分は件数として必ず表に出す
  // （以前は snapshot 20件・order/movement 200件で黙って slice しており、
  //   端末に残っていない変更まで「端末に保存済み」と表示していた）。
  const items = [...queue.values()].sort((a, b) => b.rev - a.rev)
  const mine  = (list: QueueEntry[]): number => list.filter(e => e.shopCode === shopCode.value && isOwnEntry(e)).length
  for (let take = items.length; take >= 0; take--) {
    try {
      localStorage.setItem(STORAGE_KEYS.pendingSaves, JSON.stringify({
        rev:   _rev,
        items: [...items.slice(0, take).map(e => ({ ...e, tab: TAB_ID })), ...others],
      }))
      // 表に出すのは現在の店舗ぶんの未保持件数。pendingCount と母数を揃えないと
      // バナーが「3件のうち5件が保持できていません」のような数え方になる。
      unpersistedCount.value = Math.max(0, mine(items) - mine(items.slice(0, take)))
      pendingPersisted.value = unpersistedCount.value === 0
      return
    } catch { /* 容量不足。1件減らして再挑戦 */ }
  }
  // 空配列すら書けない（localStorage自体が使えない）
  try { localStorage.removeItem(STORAGE_KEYS.pendingSaves) } catch { /* 端末に保存できない・読めないときは諦める */ }
  unpersistedCount.value = mine(items)
  pendingPersisted.value = false
}

// 拒否された保存はリロードしても消えないようにする。
// メモリだけに持つと、再読み込みで「保存できなかった」事実だけが消え、
// ユーザーは入力し直す必要があることに気づけない。
export function persistRejected(): void {
  try {
    if (rejectedSaves.value.length === 0) localStorage.removeItem(STORAGE_KEYS.rejectedSaves)
    else localStorage.setItem(STORAGE_KEYS.rejectedSaves, JSON.stringify(rejectedSaves.value))
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

export function reject(kind: unknown, code: unknown, resourceId: unknown, err: unknown): void {
  const e = _rec(err)
  rejectedSaves.value = [...rejectedSaves.value, {
    kind, label: _label(kind), shopCode: code, resourceId,
    status: e?.status ?? null, message: e?.message ?? '保存できませんでした', at: Date.now(),
  }]
  persistRejected()
}

/** 端末に残っていた控えを1件引き取る。current = いまログインしている店舗（空なら絞らない） */
function _adopt(it: Rec, savedShop: unknown, current: string): void {
  _adopted.add(_ident(it))
  if (!isSaveKind(it.kind)) return
  // 旧形式（項目に shopCode が無く、保存側が1つ持っていた）からの移行
  const code = it.shopCode ?? savedShop
  if (!code) return
  // 別店舗でログイン中なら前の店舗ぶんは持ち込まない
  if (current && code !== current) return
  const key = queueKey(it.kind, code, it.resourceId)
  const older = queue.get(key)
  const rev = typeof it.rev === 'number' && Number.isFinite(it.rev) ? it.rev : 0
  queue.set(key, {
    key, kind: it.kind, shopCode: code, resourceId: it.resourceId ?? '',
    rev: Math.max(rev, older?.rev ?? 0),
    payload: older ? _mergeQueued(it.kind, older.payload, it.payload) : it.payload,
    ...(typeof it.at === 'number' ? { at: it.at } : {}),
  })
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
function _restorePending(): void {
  let raw: string | null
  try { raw = localStorage.getItem(STORAGE_KEYS.pendingSaves) } catch { return }
  if (!raw) return
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { parsed = null }
  const drop = (): void => { try { localStorage.removeItem(STORAGE_KEYS.pendingSaves) } catch { /* 端末に保存できない・読めないときは諦める */ } }
  const saved = _rec(parsed)
  if (!saved || !Array.isArray(saved.items)) { drop(); return }

  const current = shopCode.value
  // 入れた順に見る（2つのタブの控えが同じ対象なら、後の方を新しいとして1つにする）
  const items = saved.items.map(_rec).sort((a, b) => Number(a?.at ?? 0) - Number(b?.at ?? 0))
  for (const it of items) if (it) _adopt(it, saved.shopCode, current)
  if (queue.size === 0) { drop(); return }
  // 復元後の採番が既存 rev と衝突しないよう、保存時点の最大値から続ける
  const savedRev = typeof saved.rev === 'number' && Number.isFinite(saved.rev) ? saved.rev : 0
  _rev = Math.max(savedRev, ...[...queue.values()].map(e => e.rev), 0)
  syncSize()
  saveState.value = pendingSize.value > 0 ? 'pending' : 'idle'
  // 落とした項目があれば、端末側の記録も現在の内容へ合わせる
  persistPending()
}

function _restoreRejected(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.rejectedSaves)
    if (!raw) return
    const saved: unknown = JSON.parse(raw)
    if (Array.isArray(saved)) rejectedSaves.value = saved.filter(_isRec)
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

_restorePending()
_restoreRejected()
