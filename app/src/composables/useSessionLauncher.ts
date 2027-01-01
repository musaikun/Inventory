// 棚卸・発注セッションの一覧と、開始・再開・破棄・ルーム状態の取得。
//
// もとはホーム（SessionListPage）の中にあり、発注の開始だけは仕入れ（MovementPage）にも
// 別に書かれていた。画面の再設計（proposals.md 2026-09-30「表がホーム」）で開始の入口が
// ホーム以外（表の上の操作ボタン）へ移るため、画面から切り離して共通にする。
//
// 画面ごとに呼ぶ（呼ぶたびに独立した状態を持つ）。画面遷移（emit）は呼ぶ側の仕事で、
// ここは「何が起きたか」を返すだけにする。
import { askConfirm, splitMessage } from './askConfirm.js'
import { ref, computed, watch, type Ref } from 'vue'
import { stocktakeState } from './stocktakeLock.js'
import { getSessions, createSession, deleteSession, logout, getDiscardedSessions, restoreSession, purgeUnfinishedSessions } from './useAuth.js'
import { useConfig } from './useConfig.js'
import { useHistory } from './useHistory.js'
import { shopCode } from './useStore.js'
import { fetchRoomStatus } from './useSync.js'
import { feedLive, onFeed } from './useStoreFeed.js'

// 常時接続がつながっている間は取りに行かない。残り時間の表示のため、時計だけ端末の中で進める
const CLOCK_MS = 60_000
// 始める直前の確かめに、この間に読んだ一覧は使い回す（開始シートを開いたときに読んでいる）
const FRESH_MS = 10_000
const LOAD_ERROR = '棚卸・発注の状態を読み込めませんでした'
const START_ERROR = '棚卸を開始できませんでした'
import { isSessionLocked, deleteConfirmMessage } from '../services/sessionLock.js'
import { draftKey, encodeDraft } from '../utils/draftShape.js'
import { isRecord } from './configShape.js'
import { errorText } from '../utils/errorText.js'
import type { SessionRow } from '../utils/sessionDay.js'
/** ルームの状態（/status を、そのセッションのものに正規化したもの） */
export interface LiveStatus { participants: unknown[], clientCount: number, roomExists: unknown, totalItems: number | null, [k: string]: unknown }
type StartStockResult = { sameDay: SessionRow } | { session: unknown } | null

// サーバーの一覧は unknown で受ける。id が文字の行だけ。画面が読む列は形の合うときだけ持つ
const _optStr = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
function _sessionRows(v: unknown): SessionRow[] {
  const list: unknown[] = Array.isArray(v) ? v : []
  return list.filter(isRecord).filter(x => typeof x.id === 'string').map(x => ({
    ...x, id: String(x.id), type: _optStr(x.type), status: _optStr(x.status),
    startedAt: x.startedAt === null ? null : _optStr(x.startedAt), itemCount: typeof x.itemCount === 'number' ? x.itemCount : undefined,
  }))
}
const _rec = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {})
const _msg = (e: unknown): string => (e instanceof Error ? e.message : '')
const _time = (v: unknown): number => new Date(typeof v === 'number' ? v : String(v)).getTime()
const _localDateKey = (d: unknown): string => new Date(typeof d === 'number' ? d : String(d)).toLocaleDateString('sv-SE')   // YYYY-MM-DD（ローカル日）

/** 状態と、使う他の composable */
function _sessionLauncherSetup() {
  // 動くたびに変わる値（画面には出さない）。関数どうしで同じものを読み書きする
  const lv: { _timer: ReturnType<typeof setInterval> | null, _offFeed: (() => void) | null, _stopWatch: (() => void) | null, _ms: number, _turn: number, _running: boolean, _onVis: (() => void) | null, _reading: Promise<unknown> | null, _readAt: number } = {
    _timer: null, _offFeed: null, _stopWatch: null, _ms: 5000, _turn: 0, _running: false, _onVis: null, _reading: null, _readAt: 0,
  }
  const { itemCount } = useConfig()
  const { getSnapshotBySessionId } = useHistory()

  const sessions: Ref<SessionRow[]> = ref([])
  const loading      = ref(true)
  const error        = ref('')
  // どちらを開始処理中か（null | 'stock' | 'order'）。棚卸・発注は独立したセッションなので、
  // 「開始中…」表示も disabled も自分の種別のときだけに閉じる
  const startingKind: Ref<'stock' | 'order' | null> = ref(null)
  const deletingId: Ref<string | null> = ref(null)
  // 24時間以内に破棄した（取り戻せる）セッション。読めなくても一覧そのものは出す
  const discarded: Ref<SessionRow[]> = ref([])
  const restoringId: Ref<string | null> = ref(null)

  // 端末に残っている下書き（数量・変更履歴・稼働時間）。破棄のとき一緒に送り、取り戻すときに戻す
  const _DRAFT = (id: string): string => draftKey(id)
  const _ORDER_DRAFT = (id: string): string => `order_draft_ord_${id}`
  const inProgressSessions = computed(() =>
    sessions.value
      .filter(s => s.status !== 'completed')
      .sort((a, b) => _time(b.startedAt) - _time(a.startedAt))
  )
  // 種類で振り分け（棚卸=stock / 発注=order）。type未設定の旧行は棚卸扱い。
  const stockInProgress = computed(() => inProgressSessions.value.filter(s => (s.type ?? 'stock') !== 'order'))
  const orderInProgress = computed(() => inProgressSessions.value.filter(s => s.type === 'order'))
  // 棚卸: 1店舗=同時に1棚卸。最新の進行中が主、残りはレガシー整理用
  const activeSession       = computed(() => stockInProgress.value[0] || null)
  const otherActiveSessions = computed(() => stockInProgress.value.slice(1))
  const activeOrderSession  = computed(() => orderInProgress.value[0] || null)
  const completedSessions   = computed(() =>
    sessions.value.filter(s => s.status === 'completed' && (s.type ?? 'stock') !== 'order')
  )

  // 一覧を読めたときだけ書く（読む前の空の一覧で鍵を外さない）
  watch(sessions, () => { stocktakeState.value = activeSession.value ? 'open' : 'none' }, { flush: 'sync' })

  // 端末の履歴の1件（useHistory の値は確かめて読む）
  const _snapOf = (id: unknown): Record<string, unknown> => _rec(getSnapshotBySessionId(id))
  // ── ルームの状態（進行中の棚卸・発注に誰が繋がっているか）───────────
  const liveRoom: Ref<unknown>      = ref(null)   // 棚卸ルーム /status
  const liveOrderRoom: Ref<unknown> = ref(null)   // 発注ルーム /status（type=order）
  const now           = ref(Date.now())
  const _visible = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden'
  const liveStatus      = computed(() => _normStatus(liveRoom.value, activeSession.value))
  const orderLiveStatus = computed(() => _normStatus(liveOrderRoom.value, activeOrderSession.value))
  return {
    itemCount, getSnapshotBySessionId, sessions, loading, error, startingKind, deletingId, discarded, restoringId, _DRAFT, _ORDER_DRAFT,
    inProgressSessions, stockInProgress, orderInProgress, activeSession, otherActiveSessions, activeOrderSession, completedSessions, _snapOf,
    liveRoom, liveOrderRoom, now, _visible, liveStatus, orderLiveStatus, lv,
  }
}
type SessionLauncherBaseAx = ReturnType<typeof _sessionLauncherSetup>

/** 中の関数を使って作る状態（状態が揃ってから作る） */
function _sessionLauncherLate(ax: SessionLauncherBaseAx) {
  /**
   * その日すでに終わっている棚卸（まだ編集できるもの）。
   *
   * 同じ日に2回棚卸すると、以前は**別のセッションとして2本できていた**。
   * 数え直しのつもりで始めた2回目が、1回目と並んで履歴に残り、消費の計算も
   * 「同じ日に2回棚卸した」ものとして扱われる。たいていは**続きか数え直し**なので、
   * まず続きから開けるように訊く。
   */
  const todayDone = computed(() => {
    const key = _localDateKey(Date.now())
    return ax.completedSessions.value.find(sess => {
      if (_isImported(ax, sess)) return false
      const at = sess.endedAt ?? sess.startedAt
      if (!at) return false
      return _localDateKey(at) === key && !isLocked(ax, sess)
    }) ?? null
  })
  return { todayDone }
}
type SessionLauncherAx = SessionLauncherBaseAx & ReturnType<typeof _sessionLauncherLate>

/**
 * 一覧を読む。認証切れ（401）ならログアウトして 'unauthorized' を返す（戻り先は呼ぶ側が決める）。
 * quiet: 読み込み中の表示にしない（アプリに戻ってきたときの読み直し）。loading にすると
 * ホームの各タブが作り直され、入力途中のシート（業務の追加など）が消えていた（User報告 2026-11-28）
 */
function load(ax: SessionLauncherBaseAx, opts: { quiet?: boolean } = {}): Promise<'ok' | 'unauthorized' | 'error'> {
  const p = _load(ax, opts)
  ax.lv._reading = p.catch(() => 'error')
  return p
}
async function _load(ax: SessionLauncherBaseAx, { quiet = false }: { quiet?: boolean }): Promise<'ok' | 'unauthorized' | 'error'> {
  if (!quiet) { ax.loading.value = true; ax.error.value = '' }
  const turn = ++ax.lv._turn, code = shopCode.value, at = Date.now()
  try {
    const rows = _sessionRows(await getSessions())
    if (ax.error.value === LOAD_ERROR || ax.error.value === START_ERROR) ax.error.value = ''
    // 後から頼んだ読み直しや店の切り替えがあれば、古い返事で上書きしない
    if (turn === ax.lv._turn && code === shopCode.value) { ax.sessions.value = rows; ax.lv._readAt = at }
    loadDiscarded(ax)
    return 'ok'
  } catch (e) {
    const msg = _msg(e)
    if (msg.includes('401') || msg.toLowerCase().includes('unauthorized')) {
      await logout()
      return 'unauthorized'
    }
    if (!quiet) ax.error.value = LOAD_ERROR   // 裏の読み直しの失敗（電波が弱い等）は出さない。前の一覧のまま
    return 'error'
  } finally {
    if (!quiet) ax.loading.value = false
  }
}

async function loadDiscarded(ax: SessionLauncherBaseAx): Promise<void> {
  try {
    ax.discarded.value = _sessionRows(await getDiscardedSessions())
  } catch {
    ax.discarded.value = []   // サーバーが未対応（0018 未適用）でもホームは壊さない
  }
}

function _readJson(key: string): unknown { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null } catch { return null } }

function _localDraft(ax: SessionLauncherBaseAx, id: string): Record<string, unknown> | null {
  const inv = _readJson(ax._DRAFT(id))
  const order = _readJson(ax._ORDER_DRAFT(id))
  if (!inv && !order) return null
  return { ...(isRecord(inv) ? inv : {}), ...(order ? { orderDraft: order } : {}) }
}

/**
 * 破棄を取り消して「中断中」に戻す。端末に下書きが無ければ、サーバーが預かっていた下書きを書き戻す。
 * 返すのは戻したセッション。null = 失敗（error に理由）
 */
/** 取り戻したセッションの下書き（数量・発注）を、端末に無ければ書いておく */
function _keepRestoredDrafts(ax: SessionLauncherBaseAx, id: string, p: Record<string, unknown>): void {
  const draft = isRecord(p.draft) ? p.draft : null
  try {
    if (!localStorage.getItem(ax._DRAFT(id))) {
      const stored = _rec(p.storeInventory).inventory
      const d = draft ?? (stored ? { inv: stored } : null)
      if (d && isRecord(d.inv)) {
        const audit: unknown[] = 'audit' in d && Array.isArray(d.audit) ? d.audit : []
        const activeMs = 'activeMs' in d ? Number(d.activeMs ?? 0) : 0
        localStorage.setItem(ax._DRAFT(id), encodeDraft({ inv: d.inv, activeMs, audit }))
      }
    }
    if (draft?.orderDraft && !localStorage.getItem(ax._ORDER_DRAFT(id))) {
      localStorage.setItem(ax._ORDER_DRAFT(id), JSON.stringify(draft.orderDraft))
    }
  } catch { /* 下書きを書けなくてもセッションは戻っている（数量はルーム・サーバーから戻る場合がある） */ }
}

async function restore(ax: SessionLauncherBaseAx, item: { id?: unknown } | null | undefined): Promise<unknown> {
  const id = typeof item?.id === 'string' ? item.id : ''
  if (!id) return null
  ax.restoringId.value = id
  ax.error.value = ''
  try {
    const res = _rec(await restoreSession(id))
    if (!res.ok) { ax.error.value = typeof res.error === 'string' && res.error ? res.error : '取り戻せませんでした'; return null }
    _keepRestoredDrafts(ax, id, _rec(res.payload))
    await load(ax)
    return res.session
  } catch (e) {
    ax.error.value = _msg(e) || '取り戻せませんでした'
    return null
  } finally {
    ax.restoringId.value = null
  }
}

/**
 * 品目マスタの一括削除に合わせて、完了していない棚卸・発注（中断中・取り戻せる破棄）を
 * サーバーで完全に消し、この端末の下書きも消す（User決定 2026-10-03）。
 * 返すのは消したセッションID。null = 消せなかった（error に理由・品目は消さない）
 */
async function purgeUnfinished(ax: SessionLauncherBaseAx): Promise<string[] | null> {
  ax.error.value = ''
  try {
    const res = _rec(await purgeUnfinishedSessions())
    if (!res.ok) throw new Error(typeof res.error === 'string' && res.error ? res.error : '消せませんでした')
    const got: unknown[] = Array.isArray(res.sessionIds) ? res.sessionIds : []
    const ids = got.filter((x): x is string => typeof x === 'string')
    for (const id of ids) {
      try { localStorage.removeItem(ax._DRAFT(id)); localStorage.removeItem(ax._ORDER_DRAFT(id)) } catch { /* 下書きが残っても再開の入口は無い */ }
    }
    ax.sessions.value = ax.sessions.value.filter(s => s.status === 'completed')
    ax.discarded.value = []
    return ids
  } catch (e) {
    ax.error.value = _msg(e) || '消せませんでした'
    return null
  }
}

function isLocked(ax: SessionLauncherBaseAx, session: SessionRow): boolean {
  return isSessionLocked(session, {
    // 恒久ロック（新しい棚卸の完了で確定済み）。新しい方を削除しても外れない。
    snapshotLocked: !!ax._snapOf(session.id).locked,
    completedSessions: ax.completedSessions.value,
  })
}

// 過去の棚卸の取込。endedAt は「取り込んだ時刻」なので、今日の棚卸とは数えない
function _isImported(ax: SessionLauncherBaseAx, s: SessionRow | null | undefined): boolean {
  return !!s?.importBatchId || ax._snapOf(s?.id).source === 'import'
}

// 棚卸を実施した時点。取込は実施日の正午として扱う（取り込んだ日を「前回」にしない）
function stockAt(ax: SessionLauncherBaseAx, s: SessionRow): unknown {
  if (_isImported(ax, s)) {
    const d = String(s.startedAt || '').slice(0, 10) || ax._snapOf(s.id).date
    return d ? `${String(d)}T12:00:00` : null
  }
  return s.endedAt ?? s.startedAt
}

/**
 * 棚卸を始める。同じ日の2回目は作らずに { sameDay } を返す（続きから開くか、新しく始めるかは
 * 画面が訊く。以前はブラウザの confirm で、OK/キャンセルの意味が読みにくかった）。
 * 新しく始めると決めたら force: true で呼ぶ。
 * 返すのは { sameDay } か { session }。null = 進行中の棚卸があった（activeSession に入る）か失敗（error に理由）
 */
async function startStock(ax: SessionLauncherAx, { force = false }: { force?: boolean } = {}): Promise<StartStockResult> {
  ax.startingKind.value = 'stock'
  ax.error.value = ''
  try {
    // 画面の一覧は古いことがあり、別の端末で始まった棚卸に気づけない（User 2027-01-01）。開始シートを開いたときの
    // 読み直しがたった今なら、それを待って使う（通信を1回減らす）。そうでなければ読み直す。
    // 進行中があれば作らない（画面は activeSession を見て「続きから再開」に替わる）
    await ax.lv._reading
    if (Date.now() - ax.lv._readAt > FRESH_MS) {
      ax.lv._turn++   // 途中の読み直しの古い返事で上書きさせない
      ax.sessions.value = _sessionRows(await getSessions())
    }
    if (ax.activeSession.value) return null
    const done = ax.todayDone.value
    if (done && !force) return { sameDay: done }
    const session = await createSession()
    stocktakeState.value = 'open'   // 一覧を読み直すまでの間も止める
    return { session }
  } catch (e) {
    // 確かめた直後に別の端末が始めた: サーバーが断る（409）ので、読み直して続きへ
    if (isRecord(e) && e.code === 'active_exists' && await load(ax, { quiet: true }) === 'ok' && ax.activeSession.value) return null
    ax.error.value = errorText(e, START_ERROR)
    return null
  } finally {
    ax.startingKind.value = null
  }
}

/**
 * 発注を始める（type=order の型付きセッション。棚卸の一覧は type=stock で振り分けるため汚さない）。
 * 返すのは作ったセッション。null = 失敗（error に理由）
 */
async function startOrder(ax: SessionLauncherBaseAx): Promise<unknown> {
  if (ax.itemCount.value === 0) { ax.error.value = '先に品目を登録してください（取込む、または棚卸で追加）'; return null }
  ax.startingKind.value = 'order'
  ax.error.value = ''
  try {
    return await createSession('order')
  } catch (e) {
    ax.error.value = _msg(e) || '発注を開始できませんでした'
    return null
  } finally {
    ax.startingKind.value = null
  }
}

/**
 * セッションを削除。confirmed でなければブラウザの確認を出す。消したら true。
 *
 * 消せるのは進行中だけ。消す直前にサーバーの最新を読み直し、
 * **もう完了していたら消さない**。画面の一覧は開いたときの状態のままなので、別の端末で
 * 完了した棚卸が、この端末では「中断中」の帯に残って見えることがある。そこから破棄すると
 * 完了済みの棚卸（履歴・記録ごと）が消えていた（User報告 2026-09-30・実データ消失）。
 */
async function remove(ax: SessionLauncherBaseAx, session: SessionRow, { confirmed = false }: { confirmed?: boolean } = {}): Promise<boolean> {
  // 完了した記録は消さない（User指示 2026-09-30）。サーバーも拒否する（409 session_completed）
  if (session?.status === 'completed') {
    ax.error.value = '完了した記録は削除できません。'
    return false
  }
  const m = splitMessage(deleteConfirmMessage(session, false))
  if (!confirmed && !await askConfirm({ title: m.title ?? '', body: m.body, ok: '削除する', danger: true })) return false
  ax.deletingId.value = session.id
  try {
    // 消す直前に必ずサーバーを読み直す。画面の一覧は古いことがある
    const got = await getSessions()
    const latest = Array.isArray(got) ? _sessionRows(got) : null
    if (latest) ax.sessions.value = latest
    const now = latest ? latest.find(s => s.id === session.id) : null
    if (!now || now.status === 'completed') {
      ax.error.value = now
        ? 'この棚卸は別の端末ですでに完了しています。消さずに残しました（履歴で見られます）。'
        : 'このセッションはもうありません。'
      return false
    }
    await deleteSession(session.id, { draft: _localDraft(ax, session.id) })
    ax.sessions.value = ax.sessions.value.filter(s => s.id !== session.id)
    loadDiscarded(ax)
    return true
  } catch (e) {
    ax.error.value = _msg(e) || '削除できませんでした'
    return false
  } finally {
    ax.deletingId.value = null
  }
}

/** 棚卸の有無をまだ確かめられていなければ、読み直す（確かめられるまで鍵を外さないので、つながったら外す） */
async function _recheck(ax: SessionLauncherBaseAx): Promise<void> { if (stocktakeState.value === 'unknown') await load(ax, { quiet: true }) }

async function pollRooms(ax: SessionLauncherBaseAx): Promise<void> {
  ax.now.value = Date.now()
  await _recheck(ax)
  if (!shopCode.value) { ax.liveRoom.value = null; ax.liveOrderRoom.value = null; return }
  ax.liveRoom.value = await fetchRoomStatus(shopCode.value, 'stock')
  ax.liveOrderRoom.value = ax.activeOrderSession.value ? await fetchRoomStatus(shopCode.value, 'order') : null
}

function _arm(ax: SessionLauncherBaseAx): void {
  if (ax.lv._timer) clearInterval(ax.lv._timer)
  ax.lv._timer = null
  if (!ax._visible()) return
  if (feedLive.value) ax.lv._timer = setInterval(() => { ax.now.value = Date.now(); void _recheck(ax) }, CLOCK_MS)
  else ax.lv._timer = setInterval(() => pollRooms(ax), ax.lv._ms)
}

function _onVisible(ax: SessionLauncherBaseAx): void {
  if (!ax.lv._running) return
  if (ax._visible()) pollRooms(ax)
  _arm(ax)
}

function startRoomPolling(ax: SessionLauncherBaseAx, ms = 5000): void {
  stopRoomPolling(ax)
  ax.lv._ms = ms
  ax.lv._running = true
  pollRooms(ax)
  _arm(ax)
  // 棚卸・発注が始まった・終わった・戻ったも同じ知らせで来る。一覧も読み直し、開いたままのメニューの印と鍵を合わせる
  ax.lv._offFeed = onFeed('rooms', async () => { await load(ax, { quiet: true }); await pollRooms(ax) })
  ax.lv._stopWatch = watch(feedLive, () => { if (ax.lv._running) { _arm(ax); void _recheck(ax) } })
  // 外すときに同じ関数を渡す
  ax.lv._onVis = () => _onVisible(ax)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', ax.lv._onVis)
}

function stopRoomPolling(ax: SessionLauncherBaseAx): void {
  if (ax.lv._timer) clearInterval(ax.lv._timer)
  ax.lv._timer = null
  ax.lv._running = false
  ax.lv._offFeed?.(); ax.lv._offFeed = null
  ax.lv._stopWatch?.(); ax.lv._stopWatch = null
  if (typeof document !== 'undefined' && ax.lv._onVis) document.removeEventListener('visibilitychange', ax.lv._onVis)
  ax.lv._onVis = null
}

// 指定セッションに対応するライブルーム状態に正規化（別セッションのルームは無視）
function _normStatus(r: unknown, session: SessionRow | null): LiveStatus | null {
  if (!isRecord(r) || !session) return null
  if (r.sessionId && r.sessionId !== session.id) return null
  return {
    ...r,
    participants: Array.isArray(r.participants) ? r.participants : [],
    clientCount:  typeof r.clientCount === 'number' ? r.clientCount : 0,
    roomExists:   r.roomExists ?? r.isActive ?? false,
    totalItems:   typeof r.totalItems === 'number' ? r.totalItems : null,
  }
}

export function useSessionLauncher() {
  const base = _sessionLauncherSetup()
  const ax = { ...base, ..._sessionLauncherLate(base) }
  const bind = <A extends unknown[], R>(f: (ax: SessionLauncherAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  return {
    sessions: ax.sessions, loading: ax.loading, error: ax.error, startingKind: ax.startingKind, deletingId: ax.deletingId, load: bind(load),
    inProgressSessions: ax.inProgressSessions, stockInProgress: ax.stockInProgress, orderInProgress: ax.orderInProgress,
    activeSession: ax.activeSession, otherActiveSessions: ax.otherActiveSessions, activeOrderSession: ax.activeOrderSession,
    completedSessions: ax.completedSessions, isLocked: bind(isLocked), stockAt: bind(stockAt), todayDone: ax.todayDone,
    startStock: bind(startStock), startOrder: bind(startOrder), remove: bind(remove), discarded: ax.discarded, restoringId: ax.restoringId,
    loadDiscarded: bind(loadDiscarded), restore: bind(restore), purgeUnfinished: bind(purgeUnfinished), now: ax.now, liveRoom: ax.liveRoom,
    liveOrderRoom: ax.liveOrderRoom, pollRooms: bind(pollRooms), startRoomPolling: bind(startRoomPolling),
    stopRoomPolling: bind(stopRoomPolling), liveStatus: ax.liveStatus, orderLiveStatus: ax.orderLiveStatus,
  }
}
