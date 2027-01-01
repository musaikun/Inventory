/**
 * 棚卸・発注の完了（完了の要求を作る・送る・結果不明を収める・終えた後のまとめと発注の書き出し）。
 * App.vue から移した（TS-001 段階A）。サーバーが完了を受け付けるまで端末の状態を変えない。
 * 完了の要求は useSession が1本に束ね、後片付けはここで1度だけ行う（_finishing）。
 * App だけが持つもの（画面・練習・ゲストの報告・声・発注の印・下書き・解散の印など）は受け取る。
 */
import { ref, computed, type Ref } from 'vue'
import { useSession } from './useSession.js'
import { useInventory, absorbOtherTab } from './useInventory.js'
import { useConfig } from './useConfig.js'
import { useHistory } from './useHistory.js'
import { useOrders } from './useOrders.js'
import { useSync, broadcastDone, broadcastSessionEnd, captureSyncConnection, isSyncConnectionStale } from './useSync.js'
import { flushAuditQueue } from './useAuditSync.js'
import { isAuthenticated, can, denyMessage } from './useAuth.js'
import { track } from '../utils/analytics.js'
import { buildCompletionRequest, completionErrorMessage, COMPLETION_STOCK, COMPLETION_ORDER, type CompletionRequest, type OrderRecordIn } from '../services/sessionCompletion.js'
import { categoryOrderOf } from '../services/snapshotView'
import { clampItemsAt } from '../services/stockReopen.js'
import { findPrevSnapshot } from '../services/sessionReport.js'
import { sessionMode, orderDraft, orderNone } from './sessionScreenState.js'
import { isRecord } from './configShape.js'
import type { askConfirm } from './askConfirm.js'
import type { useActiveTimer } from './useActiveTimer.js'
import type { OrderRecord } from './useOrders.js'

/** 完了に App・useSessionFlow から受けるもの */
export interface CompletionDeps {
  currentView: Ref<string>
  practiceMode: Readonly<Ref<boolean>>
  guestReported: Ref<boolean>
  activeTimer: Pick<ReturnType<typeof useActiveTimer>, 'elapsedMs'>
  syncActive: Readonly<Ref<boolean>>
  syncIsHost: Readonly<Ref<boolean>>
  continuousMode: Readonly<Ref<boolean>>
  onForceStop: () => void
  _exitPractice: () => void
  _ask: (opts: Parameters<typeof askConfirm>[0]) => Promise<boolean>
  actNoun: Readonly<Ref<string>>
  _orderUndecided: () => string[]
  _orderId: () => string
  _ORDER_NONE_PREFIX: string
  _upsertOrderRecord: () => OrderRecordIn | null
  _startDateOf: (s: { startedAt?: unknown } | null | undefined) => string | null
  _pushSnapshot: (snap: unknown) => Promise<unknown>
  _markSelfDissolve: () => void
  _clearSelfDissolve: () => void
  _setNewSession: (id: string) => void
  _clearDraft: (sessionId: unknown) => void
  detailSnapshot: Ref<unknown>
  detailSession: Ref<unknown>
  detailReturnView: Ref<string>
  showToast: (msg: string, duration?: number, type?: string) => void
}
/** 発注の完了前に、発注数を決めていない品目を発注なし（0）にしてよいか訊く画面の中身 */
export interface UndecidedAsk { items: string[], stockOnly: string[], closesRoom: boolean, resolve: (ok: boolean) => void }
// サーバーの答え（完了・状態の確認）と進行中のセッションは確かめてから読む
const _res = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {})

// 結果不明のまま残っている完了要求（useSession が端末に持つ）が完了要求の形か。
// 送り直すのは**同じもの**（作り直すと内容が変わり、サーバーに 409 で拒まれる）。種別か body が崩れていれば作り直す
function _isKeptRequest(v: unknown): v is CompletionRequest {
  return isRecord(v) && v.ok === true && isRecord(v.body) && (v.type === COMPLETION_STOCK || v.type === COMPLETION_ORDER)
}

// 発注: 発注数を決めていない品目（在庫だけ入れた品目を含む）は、まとめて発注なし（0）で保存してよいか訊く（User決定 2026-10-19）。
// 訊いて OK なら true
async function _askOrderNone({ _ORDER_NONE_PREFIX, _orderId }: CompletionDeps, undecidedAsk: Ref<UndecidedAsk | null>, undecided: string[], isHostInRoom: boolean): Promise<boolean> {
  const { inventory } = useInventory()
  // どれが 0 になるのかを全部見せてから訊く（標準の確認は3品目までしか出せなかった・User 2026-11-14）
  if (undecidedAsk.value) return false   // 既に訊いている
  const ok = await new Promise<boolean>(resolve => {
    undecidedAsk.value = { items: undecided, stockOnly: undecided.filter(i => inventory[i] != null), closesRoom: isHostInRoom, resolve }
  })
  undecidedAsk.value = null
  if (!ok) return false
  // 完了と同時に閉じるので、ルームの端末へ1件ずつは送らない（発注の記録には発注数>0 だけが載る）
  orderNone.value = [...new Set([...orderNone.value, ...undecided])]
  try { localStorage.setItem(_ORDER_NONE_PREFIX + _orderId(), JSON.stringify(orderNone.value)) } catch { /* 端末に保存できない・読めないときは諦める */ }
  return true
}

// 完了をサーバーへ書けなかったときの通知（DATA-001）。
// 明細・完了状態・スナップショットは1トランザクションなので、拒否された＝サーバー側には
// 何も入っていない。端末側の入力・下書き・セッションはそのまま残っており、
// 同じ画面の同じボタンから同じ内容で再試行できる。
//
// 応答が返らなかった場合（result 不明）は「入っていない」と断定できない。
// この状態では active も書かないので、案内は再送またはサーバー状態の確認へ寄せる。
function _warnUnsaved({ actNoun, showToast }: CompletionDeps, res: unknown = null): void {
  const result = _res(res)
  // 別内容で既に確定済み（409 completion_intent_conflict）。再試行では解消せず、
  // サーバーの記録は無傷。この session へ後からの変更を足す手段は無い。
  if (result.conflict) {
    showToast(
      `この${actNoun.value}はサーバー上で別の内容として確定済みです。確定後にこの端末で変えた内容は保存できません。一覧から確定済みの内容を確認してください`,
      9000, 'error',
    )
    return
  }
  // 端末へ再送用データを保存できず、**そもそも送信していない**。
  // サーバー起因のように読める文言だと、ユーザーは通信を疑って同じ操作を繰り返す。
  if (result.reason === 'intent_not_persisted') {
    showToast(
      `この端末に再送用のデータを保存できないため、${actNoun.value}を送信していません。入力内容はこの端末に残っています。ブラウザの空き容量を空けてからもう一度お試しください`,
      9000, 'error',
    )
    return
  }
  const msg = result.unknown
    ? `${actNoun.value}の完了結果を確認できませんでした。入力内容はこの端末に残っています。接続が戻ってからもう一度「完了」を押すと、送信時と同じ内容で確定できます（それ以降の変更は含まれません）`
    : 'サーバーへ完了を記録できませんでした。入力内容はこの端末に残っています。接続が戻ってからもう一度完了してください'
  // 失敗の内訳を添える。スマホ（とくにPWA）では DevTools を開けず、
  // 「通信が悪い」のか「サーバーが 503 を返した」のかを利用者が区別できない。
  // 同じ文言のまま押し直すしかない状況にしないため、原因を画面に出す。
  showToast(result.detail ? `${msg}\n［${String(result.detail)}］` : msg, 10000, 'error')
}

function _useBuildRequest({ activeTimer, _upsertOrderRecord, _startDateOf }: CompletionDeps): () => CompletionRequest {
  const { pendingSession, pendingCompletionIntent } = useSession()
  const { inventory, recountFlags, itemNotes, entryLog } = useInventory()
  const { config } = useConfig()
  const { buildSnapshot } = useHistory()
  const { auditLog } = useSync()
  /**
   * 完了要求の組み立て（本番の完了経路はすべてここを通る・第2セッション §2）。
   *
   * 種別ごとの契約は services/sessionCompletion.js に置き、組み立てられない場合は
   * API を呼ばずに理由を返す。発注セッションへ架空の snapshot を付けない。
   *
   * **結果不明のあいだは同じ body を保持して再送する（第2セッション §7）。**
   * server は canonical snapshot 全体から fingerprint を作り、内容が違う再送を
   * `409 completion_intent_conflict` で拒否する。応答を取りこぼした要求がサーバー側で
   * 確定していた場合、組み立て直した body（`auditLog` が1件増えているだけでも）では
   * 二度と確定できない。サーバーが受け付けていないと断定できた失敗のときだけ捨て、
   * 最新の入力で作り直す。
   */
  function _buildCompletionRequest(): CompletionRequest {
    const sessionId = pendingSession.value?.id ?? null
    // 結果不明のまま残っている要求があれば、それをそのまま使う。
    // useSession が端末へ永続化しているので、**再読込をまたいでも同じ body で再送できる**。
    const kept: unknown = pendingCompletionIntent()
    if (_isKeptRequest(kept)) return kept
    absorbOtherTab()   // 同じブラウザの別のタブで入れた分も記録に入れる

    const type = pendingSession.value?.type ?? sessionMode.value
    // 端末へは書かない。完了APIと同じ要求で送るためだけの組み立て（DATA-001 / 第2セッション）。
    // 発注セッションでは snapshot 自体を作らない（送れないので作る意味が無い）。
    const snapshot = type === 'order' ? null
      : buildSnapshot(inventory, {
        prices: config.prices, order: config.order, codes: config.codes, categories: config.categories, lotSizes: config.lotSizes,
        prevMonths: config.prevMonths, tagsA: config.tagsA, tagsB: config.tagsB, axisNames: config.axisNames,
        layout: { categoryOrder: categoryOrderOf(config), axisGroupsA: config.axisGroupsA, axisGroupsB: config.axisGroupsB },
      }, { entryLog, auditLog, recountFlags, sessionId, activeMs: activeTimer.elapsedMs(), takenDate: _startDateOf({ startedAt: pendingSession.value?.startedAt }) })
    // 品目の備考は明細の行に添えて残す（履歴で見返せるように）
    if (snapshot?.items) snapshot.items = snapshot.items.map(it => { const text = itemNotes[it.item]?.text; return text ? { ...it, note: text } : it })
    // 再開した棚卸は「最初に完了した時点の在庫」。数えた時刻をその時点より後にしない（User決定 2026-11-30）
    if (snapshot && pendingSession.value?.reopenAsOf) snapshot.items = clampItemsAt(snapshot, String(pendingSession.value.reopenAsOf)).items

    const request = buildCompletionRequest({
      sessionType: String(type),
      snapshot,
      inventory,
      prices:     config.prices ?? {},
      orderCount: Object.keys(orderDraft.value).length,
      // 発注の記録を完了と一緒に送る（サーバーが同じトランザクションで確定する）
      order:      type === 'order' ? _upsertOrderRecord() : null,
    })
    return request
  }
  return _buildCompletionRequest
}

interface FinishParts {
  _buildCompletionRequest: () => CompletionRequest
  _warnCompleteUnsaved: (result?: unknown) => void
  _showStockDone: (sessionId: unknown, fallback?: unknown) => void
  orderExport: Ref<OrderRecord | null>
}
function _useFinishSession(d: CompletionDeps, { _buildCompletionRequest, _warnCompleteUnsaved, _showStockDone, orderExport }: FinishParts) {
  const {
    currentView, continuousMode, onForceStop, actNoun, _orderId, _pushSnapshot, _markSelfDissolve, _clearSelfDissolve,
    _setNewSession, _clearDraft, showToast,
  } = d
  const {
    pendingSession, complete: completeSessionD1, ackCompletionFinalized, captureLifecycle, isLifecycleStale, clear: clearSession,
  } = useSession()
  const { completeSession } = useInventory()
  const { commitSnapshot, lockOtherSnapshots } = useHistory()
  const { getOrders } = useOrders()
  const { dissolveRoom } = useSync()
  /**
   * 棚卸／発注を締める本体（ホスト・ソロ共通）。
   *
   * **サーバーが完了を受け付けるまで、端末側の状態を一切変えない。**
   * 以前は completeSession()（＝読み取り専用マーク）と saveSnapshot()（＝履歴への
   * 書き込み）を完了APIより先に実行していた。そのため
   *
   *   - 通信中にタブを閉じると、端末は「完了済み」で復帰し、進行中セッションが
   *     復元されない＝同じ棚卸を完了し直す導線が消える
   *   - サーバーには active なセッションしか無いのに、端末には完了履歴が残る
   *   - その履歴をバックフィルが送り、一覧と詳細が食い違う
   *
   * という消失経路ができていた。送信用スナップショットはメモリ上で組み立て、
   * サーバー成功後に commitSnapshot() で端末へ確定する。
   *
   * 二重押し・ホーム・session_ended が重なっても、完了要求は useSession 側で
   * 1本に束ねられる（同じ sessionId・同じ内容で冪等に再試行できる）。
   */
  async function _finishSession(completionCount: number, isHostInRoom: boolean): Promise<void> {
    const completedId = pendingSession.value?.id

    const req = _buildCompletionRequest()
    if (!req.ok) {
      // 通らないと分かっている要求はサーバーへ投げない。理由をそのまま伝える。
      console.error('[App] completion payload unavailable:', req.reason)
      showToast(completionErrorMessage(req.reason), 6000, 'error')
      return
    }
    // 1MB に収めるため変更履歴の古い方を落とした場合は黙って捨てない。
    // 数量・参加者別は残っているので完了自体は続ける（ここで止める方が損失が大きい）。
    // 未送信の変更履歴を送り出す。**待たない** — 完了要求の前に await を挟むと、
    // その隙にホームや session_ended が割り込めてしまう（完了は1本でなければならない）。
    // 完了スナップショットが履歴そのものを D1 へ運ぶので、ここで送り切れなくても記録は残る。
    flushAuditQueue()
    if ((req.droppedAuditEntries ?? 0) > 0) {
      showToast(`変更履歴のうち古い${req.droppedAuditEntries}件は保存されません（サイズ上限）`, 6000, 'warning')
    }
    // stock はサーバーが sessions・inventory_lines・store_history を1トランザクションで書く。
    // 成功条件には snapshotSaved を含める（useSession）。明細が入らない完了は完了ではない。
    // order は sessions だけを更新し、明細の正本は orders / order_lines に残る。
    const completed = _res(await completeSessionD1(req))
    // 応答が返るまでにアカウント・セッションが切り替わっていた。旧アカウントの結果で
    // いまの履歴を確定したり、いまの draft・セッションを消したりしない（useSession が検出）。
    if (completed.stale) return
    if (!completed.ok) {
      // 入力値・draft・pendingSession・ルーム・参加者はすべて保持したまま。
      // 読み取り専用にもしていないので、同じ画面の同じボタンからそのまま再試行できる。
      _warnCompleteUnsaved(completed)
      return
    }

    // ── ここから下は完了が成立した場合だけ ──
    completeSession()                              // 端末を読み取り専用へ
    // 履歴へ確定（サーバー確認済みとして）。order は store_history を持たない。
    if (req.type === COMPLETION_STOCK && isRecord(req.snapshot)) commitSnapshot(req.snapshot, isRecord(completed.result) ? completed.result : undefined)

    // 前回までの棚卸を恒久ロック（新しい方を後で削除してもロックは外れない）。
    // 完了が成立した後なので、失敗しても今回の記録は失われない。
    for (const prev of lockOtherSnapshots(completedId)) _pushSnapshot(prev)

    if (continuousMode.value) onForceStop()

    if (isHostInRoom) {
      if (!await _endRoom(completedId)) return
    } else {
      track('session_completed', { item_count: completionCount, mode: 'solo' })
    }
    _afterFinish(req, completedId)
  }

  /**
   * 完了した棚卸のルームを解散する。解散できて、その間にセッション・接続が変わっていなければ true。
   * ルーム解散も await をまたぐ。ここで待っている間にアカウント・セッションが
   * 変わると、以降の後片付け（draft削除・intent破棄・clearSession・遷移）が
   * **現在のセッション**に対して走る。
   *
   * 同期側は「解散できたか」を返す。接続が張り替わって解散を中止した場合、
   * 旧ルーム前提の後片付けを続けると、いま使っているセッション・intent・draft を消す。
   * セッション世代と接続世代の両方を確認する。
   */
  async function _endRoom(completedId: string | undefined): Promise<boolean> {
    broadcastSessionEnd('completed')
    _markSelfDissolve()
    const beforeDissolve = captureLifecycle()
    const beforeConnection = captureSyncConnection()
    const dissolved = await dissolveRoom()
    if (dissolved?.ok === false || isLifecycleStale(beforeDissolve) || isSyncConnectionStale(beforeConnection)) {
      // 解散していない（または別の接続になった）以上、自分の解散マークも捨てる。
      // 残すと、次に参加したルームの解散通知を自分の解散と誤認する。
      _clearSelfDissolve()
      console.warn('[App] session or connection changed while dissolving the room; skipping cleanup:', completedId)
      return false
    }
    return true
  }

  /** 完了の後片付け（下書き・保存した要求・セッションを消して一覧へ。発注は書き出し、棚卸は数えたものを出す） */
  function _afterFinish(req: Extract<CompletionRequest, { ok: true }>, completedId: string | undefined): void {
    _clearDraft(completedId)
    // 発注を終えたら、そのまま業者へ送れるよう書き出しを開く（User決定 2026-10-07）
    const finishedOrder = req.type !== COMPLETION_STOCK ? (getOrders().find(o => o.id === _orderId()) ?? null) : null
    // **端末側の確定がすべて終わってから**、保存してある完了要求を捨てる（再レビュー §1）。
    // API 成功だけで消すと、履歴 commit の前に端末が落ちたときに送った内容を復元できない。
    ackCompletionFinalized(completedId ?? '')
    clearSession()
    showToast(`${actNoun.value}を完了しました`, 3000, 'success')
    _setNewSession(completedId ?? '')
    currentView.value  = 'sessions'
    if (finishedOrder) orderExport.value = finishedOrder
    // 棚卸は、終えた直後に何を数えたかを1枚で出す（発注の書き出しと対。User 2026-11-13）
    else if (req.type === COMPLETION_STOCK) _showStockDone(completedId, req.snapshot)
  }
  return _finishSession
}

function _useBlocked({ actNoun, showToast }: CompletionDeps): (opts?: { resumingSessionId?: unknown }) => boolean {
  const { pendingSession, isCompleting: completing, completionUnknown } = useSession()
  /**
   * 完了処理が競合する操作（ホーム・戻る・セッション切替・破棄）を止める。
   * true = 進行中なので呼び出し側は処理を中断する
   */
  function _blockedByCompletion({ resumingSessionId = null }: { resumingSessionId?: unknown } = {}): boolean {
    if (completing.value) {
      showToast(`${actNoun.value}の完了処理中です。結果が出るまでお待ちください`, 3000, 'warning')
      return true
    }
    if (completionUnknown.value) {
      // 結果不明のセッション**そのもの**へ戻るのは復旧手段（戻って「完了」を押し直す）。
      // ここを塞ぐと、離脱したあと二度と確定できなくなる。別セッションへ移るのは従来どおり止める。
      if (resumingSessionId && resumingSessionId === pendingSession.value?.id) return false
      showToast(`${actNoun.value}の完了結果が未確定です。一覧から再開して「完了」を押し直してください`, 5000, 'warning')
      return true
    }
    return false
  }
  return _blockedByCompletion
}

// lock.finishing: 後片付けを1度だけ走らせる印（onComplete と共有）
function _useResolveUnknown({ actNoun, showToast, syncActive, syncIsHost }: CompletionDeps, lock: { finishing: boolean }, finishSession: (count: number, isHostInRoom: boolean) => Promise<void>): () => Promise<boolean> {
  const { pendingSession, verifyCompletion } = useSession()
  const { filledCount } = useInventory()
  /**
   * 完了結果が不明なまま離脱しようとしたときの収束処理（第2セッション §1）。
   *
   * 1. サーバーの状態を読み直す。まだ active なら、同じ完了要求をそのまま送り直す
   *    （sessionId も内容も同じなのでサーバー側は冪等）。
   * 2. 既に completed なら、端末側の確定（読み取り専用・履歴・後片付け）を進める。
   * 3. どちらも確認できなければ、active を書かずに画面へ留まる。
   */
  /** true = 解決を試みた（呼び出し側は何もしない） */
  async function _resolveUnknownCompletion(): Promise<boolean> {
    if (lock.finishing) return true
    lock.finishing = true
    try {
      const before = pendingSession.value?.id
      const state = _res(await verifyCompletion())
      // 確認中にアカウント・セッションが切り替わった。いまの画面へは何も適用しない
      if (state.stale || pendingSession.value?.id !== before) return true
      if (!state.ok) {
        // **サーバーへ届かなかった場合だけ**、呼び出し側に離脱を選ばせる。
        // `not_found`（読めたが該当セッションが無い）は届いている＝別の問題なので、
        // 従来どおり画面に留めて知らせる。ここを一緒くたにすると、消えたセッションの
        // 結果不明を「通信が戻れば直る」と誤って案内することになる。
        if (state.reason === 'unreachable' || state.reason === 'offline') return false
        showToast(`${actNoun.value}の完了結果を確認できませんでした。接続が戻ってからもう一度「完了」を押してください`, 6000, 'warning')
        return true
      }
      // active でも completed でも、**保存してある同じ body** を送り直せば端末とサーバーが揃う
      // （server は同じ intent の再送を replay として受ける）。現在の在庫からは作り直さない。
      await finishSession(filledCount.value, syncActive.value && syncIsHost.value)
      return true
    } finally {
      lock.finishing = false
    }
  }
  return _resolveUnknownCompletion
}

// ゲスト（ルーム参加中）の完了: まとめ役へ報告するだけ
async function _reportGuestDone({ _ask, guestReported, continuousMode, onForceStop, showToast }: CompletionDeps): Promise<void> {
  if (!await _ask({ title: '担当分の入力完了をまとめ役に報告しますか？', body: '報告後も再開できます。', ok: '報告する' })) return
  broadcastDone()
  guestReported.value = true
  if (continuousMode.value) onForceStop()
  showToast('入力完了をまとめ役に報告しました', 3000, 'success')
}

export function useCompletion(d: CompletionDeps) {
  const {
    currentView, practiceMode, syncActive, syncIsHost, continuousMode, onForceStop,
    _exitPractice, _ask, actNoun, _orderUndecided, detailSnapshot, detailSession, detailReturnView, showToast,
  } = d
  const { completedAt, filledCount } = useInventory()
  const { getSnapshotBySessionId, getSnapshots } = useHistory()
  const lock = { finishing: false }
  const completedAtDisplay = computed(() => {
    if (!completedAt.value) return ''
    const d = new Date(completedAt.value)
    return d.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric' }) +
      ' ' + d.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })
  })

  async function onComplete(): Promise<void> {
    // 完了は役割で（段 2-3。サーバーでも止める）。数えるのは誰でもできるので、ここで初めて止まる
    const finishPerm = sessionMode.value === 'order' ? 'order.finish' : 'stock.finish'
    if (!practiceMode.value && !can(finishPerm)) { showToast(denyMessage(finishPerm), 3600, 'warning'); return }
    // 練習モード: 履歴に残さず終了
    if (practiceMode.value) {
      if (!await _ask({ title: '練習を終了しますか？', body: '結果は履歴に保存されません。', ok: '終了する' })) return
      if (continuousMode.value) onForceStop()
      _exitPractice()
      showToast('練習を終了しました', 3000, 'success')
      currentView.value = isAuthenticated.value ? 'sessions' : 'landing'
      return
    }

    // 完了に必要な件数: 発注モードは「発注数」の件数、棚卸は在庫入力件数。
    // 発注では在庫入力は任意なので、在庫0でも発注数が1件以上あれば完了できる。
    const isOrderMode = sessionMode.value === 'order'
    const completionCount = isOrderMode ? Object.keys(orderDraft.value).length : filledCount.value
    if (completionCount === 0) {
      showToast(isOrderMode ? '発注数を1件以上入力してから完了してください' : '1件以上入力してから完了してください', 2600, 'warning')
      return
    }

    // ゲスト（ルーム参加中）: 完了報告のみ。画面ロック・スナップショット保存は行わない
    if (syncActive.value && !syncIsHost.value) { await _reportGuestDone(d); return }

    // ホスト or ソロ: 棚卸を締める
    const isHostInRoom = syncActive.value && syncIsHost.value
    const confirmAsk = {
      title: `${actNoun.value}を完了しますか？`,
      body: isHostInRoom ? '参加者へ完了通知を送り、招待を終えます。' : '完了後は読み取り専用になります。',
      ok: '完了する',
    }
    // 発注: 発注数を決めていない品目（在庫だけ入れた品目を含む）は、まとめて発注なし（0）で保存してよいか訊く（User決定 2026-10-19）
    const undecided = isOrderMode ? _orderUndecided() : []
    if (undecided.length) {
      if (!await _askOrderNone(d, undecidedAsk, undecided, isHostInRoom)) return
    } else if (!await _ask(confirmAsk)) return

    // 完了要求そのものは useSession が1本に束ねるが、後片付け（解散・draft削除・遷移）は
    // ここにしかない。合流した2本目が同じ後片付けを走らせないよう、入口でも締める。
    if (lock.finishing) return
    lock.finishing = true
    try {
      await _finishSession(completionCount, isHostInRoom)
    } finally {
      lock.finishing = false
    }
  }

  // 発注の書き出し（品目名と数量だけを業者ごとに）。発注を終えたときに開く
  const orderExport: Ref<OrderRecord | null> = ref(null)

  // 棚卸のまとめを出す（完了が成立したあと）
  function _showStockDone(sessionId: unknown, fallback: unknown = null): void {
    const snap: unknown = getSnapshotBySessionId(sessionId) ?? fallback
    if (!isRecord(snap)) return
    const all: unknown[] = getSnapshots()
    const prev = findPrevSnapshot(snap, all)
    stockDone.value = { snapshot: snap, prev: isRecord(prev) ? prev : null }
  }
  // 発注の完了前: 発注数が未入力の品目を発注なし（0）にしてよいか { items, stockOnly, closesRoom, resolve }
  const undecidedAsk: Ref<UndecidedAsk | null> = ref(null)

  // 棚卸を終えた直後のまとめ { snapshot, prev }
  const stockDone: Ref<{ snapshot: Record<string, unknown>, prev: Record<string, unknown> | null } | null> = ref(null)
  function onStockDoneDetail(): void {
    const snap = stockDone.value?.snapshot
    stockDone.value = null
    if (!snap) return
    detailSnapshot.value = snap
    detailSession.value  = null
    detailReturnView.value = 'sessions'
    currentView.value = 'session-detail'
  }

  const _warnCompleteUnsaved = (result: unknown = null): void => _warnUnsaved(d, result)
  const _buildCompletionRequest = _useBuildRequest(d)
  const _finishSession = _useFinishSession(d, { _buildCompletionRequest, _warnCompleteUnsaved, _showStockDone, orderExport })
  const _blockedByCompletion = _useBlocked(d)
  const _resolveUnknownCompletion = _useResolveUnknown(d, lock, _finishSession)

  return {
    completedAtDisplay, onComplete, orderExport, undecidedAsk, stockDone, onStockDoneDetail,
    _buildCompletionRequest, _finishSession, _showStockDone, _warnCompleteUnsaved, _blockedByCompletion, _resolveUnknownCompletion,
  }
}
