/**
 * 店のデータを D1 から読んで端末へ当てる（設定・履歴・入出庫・発注）。App.vue から移した（TS-001 段階A）。
 * 履歴を読むたびに、端末にしか無いスナップショットを送り直す（DATA-002 Phase 2）。
 * 起動・ログイン・セッションの開始・在庫タブを開いたときに呼ばれる。
 */
import { watch, type Ref } from 'vue'
import { isRecord } from './configShape.js'
import { useConfig } from './useConfig.js'
import { useInventory } from './useInventory.js'
import { useHistory } from './useHistory.js'
import { useMovements } from './useMovements.js'
import { useOrders } from './useOrders.js'
import { shopCode, saveSnapshotToD1, loadHistoryFromD1, loadConfigFromD1, loadOrdersFromD1, loadMovementsFromD1 } from './useStore.js'
import { missingSnapshots } from '../services/historyBackfill.js'

/** 状態と、使う他の composable */
function _storeDataSetup({ currentView, pendingSession, homeTab, _adoptConfigFromD1 }: {
  currentView: Ref<string>,
  pendingSession: Readonly<Ref<unknown>>,
  homeTab: Ref<string>,
  _adoptConfigFromD1: (remote: unknown) => void,
}) {
  const { config } = useConfig()
  const { isCompleted } = useInventory()
  const { applyRemoteHistory, markSnapshotSynced, dropLocalEdit, getSnapshots } = useHistory()
  const { applyRemoteMovements } = useMovements()
  const { applyRemoteOrders } = useOrders()
  // 開いている棚卸の ID（無ければ undefined）
  const _openId = (): unknown => { const s = pendingSession.value; return isRecord(s) ? s['id'] : undefined }
  // D1 の設定に品目があるか
  const _hasItems = (remote: unknown): boolean => isRecord(remote) && Array.isArray(remote['order']) && remote['order'].length > 0
  return {
    currentView, pendingSession, homeTab, _adoptConfigFromD1, config, isCompleted, applyRemoteHistory, markSnapshotSynced, dropLocalEdit,
    getSnapshots, applyRemoteMovements, applyRemoteOrders, _openId, _hasItems,
  }
}
type StoreDataAx = ReturnType<typeof _storeDataSetup>

// D1 の履歴を端末へ反映し、端末にしか無いスナップショットを送り直す（DATA-002 Phase 2）。
// 完了時の保存が片方だけ失敗すると「一覧には出るが詳細が開けない」状態が残るため、
// 履歴を読むタイミング（起動・ログイン・セッション開始）ごとに片落ちを埋める。
// 差分の判定は applyRemoteHistory より前に行う（後だとローカルがリモートで潰れて差分が消える）。
//
// 進行中セッションは対象外。まだ完了していない棚卸のスナップショットを送ると、
// サーバー側で「active なのに完了履歴だけある」状態が生まれ、一覧と詳細が食い違う。
async function _syncHistoryFromD1(ax: StoreDataAx, remoteHistory: unknown): Promise<number> {
  const openId = ax._openId()
  const activeSessionIds = openId && !ax.isCompleted.value
    ? [openId]
    : []
  const toBackfill = missingSnapshots(ax.getSnapshots(), remoteHistory, { activeSessionIds })
  if (Array.isArray(remoteHistory) && remoteHistory.length) ax.applyRemoteHistory(remoteHistory)
  for (const snap of toBackfill) await _pushSnapshot(ax, snap)
  return toBackfill.length
}

// スナップショットを D1 へ送り、成功したらサーバーの revision を端末へ書き戻す。
// dirty（端末でだけ訂正した状態）を下ろすのはサーバーが受け付けた後だけ。
// dirty / synced / localRev は端末側の同期状態なのでサーバーへは送らない（保存内容に混ぜない）。
//
// ack は**送った版にだけ**効かせる（localRev）。送信中に同じセッションの新しい訂正が
// 作られていた場合、この応答でそれを「サーバー確認済み」にすると、一度も送っていない
// 版が未送信キューとバックフィルの対象から外れて黙って消える。
//
// サーバーが「確定済み（ロック済み）のため訂正できない」（409 snapshot_locked）と返したら、
// 端末の訂正を捨ててサーバーの版を読み直す。dirty のままだと、端末だけが違う数量を見せ続け、
// 起動のたびにバックフィルが送っては拒否されるのを繰り返す。戻り値はこのときだけ 'locked'。
async function _pushSnapshot(ax: StoreDataAx, snap: unknown): Promise<boolean | 'locked'> {
  if (!isRecord(snap)) return false   // スナップショットでないものは送らない（前は分けるところで例外になった）
  const { dirty, synced, localRev, ...payload } = snap
  const { ok, result, rejected } = await saveSnapshotToD1(payload)
  // 履歴の鍵（セッションの ID か日付）。useHistory は文字で引く
  const id = snap['sessionId'] ?? snap['date']
  const key = id ? String(id) : ''
  if (ok) ax.markSnapshotSynced(key, isRecord(result) ? result : undefined, typeof localRev === 'number' ? localRev : undefined)
  if (!ok && rejected?.code === 'snapshot_locked') {
    ax.dropLocalEdit(key)
    const remote = await loadHistoryFromD1().catch(() => null)
    if (Array.isArray(remote)) ax.applyRemoteHistory(remote)
    return 'locked'
  }
  return ok
}

async function _startSessionView(ax: StoreDataAx, { loadConfig = true }: { loadConfig?: boolean } = {}): Promise<void> {
  ax.currentView.value = 'session'
  try {
    const [remoteConfig, remoteHistory] = await Promise.all([
      loadConfig ? loadConfigFromD1() : Promise.resolve(null),
      loadHistoryFromD1(),
    ])
    if (loadConfig && ax._hasItems(remoteConfig) && (!ax._openId() || ax.config.isCustom)) {
      ax._adoptConfigFromD1(remoteConfig)
    }
    await _syncHistoryFromD1(ax, remoteHistory)
  } catch {
    // ネットワークエラーは無視してローカルデータで継続
  }
}

// アカウント設定（品目・並び替え・履歴）を D1 から取得してこの端末へ反映する。
// 別端末でログインした直後など、mount 時点で shopCode が無かった経路の取りこぼしを防ぐ。
async function _pullAccountConfig(ax: StoreDataAx): Promise<void> {
  if (!shopCode.value) return
  try {
    const [remoteConfig, remoteHistory] = await Promise.all([
      loadConfigFromD1(),
      loadHistoryFromD1(),
    ])
    if (ax._hasItems(remoteConfig) && (!ax._openId() || ax.config.isCustom)) {
      ax._adoptConfigFromD1(remoteConfig)
    }
    await _syncHistoryFromD1(ax, remoteHistory)
  } catch {
    // ネットワークエラーは無視してローカルデータで継続
  }
  await _pullMovements(ax)  // 入出庫（ホームの未反映バッジ・カレンダー表示で使用）
  await _loadOrderData(ax)  // 発注（履歴カレンダーの★・未反映の入庫）。発注を始めた端末以外にも出す
}

// D1 の発注を取り込む（学習データ・履歴カレンダー・未反映の入庫）。
// 以前は発注セッションの開始時にしか読まなかったため、発注した端末以外（ホーム画面の
// PWA とブラウザは保存領域が別）では、完了した発注が履歴カレンダーに出なかった。
async function _loadOrderData(ax: StoreDataAx): Promise<void> {
  try {
    const remote = await loadOrdersFromD1()
    if (Array.isArray(remote) && remote.length) ax.applyRemoteOrders(remote)
  } catch { /* 通信できないときは手元の値のまま。次に読み直す */ }
}

// 入出庫を D1 から取り込む（端末間共有・キャッシュ削除からの復旧）。id重複排除で冪等。
async function _pullMovements(ax: StoreDataAx): Promise<void> {
  if (!shopCode.value) return
  try {
    const remote = await loadMovementsFromD1()
    if (Array.isArray(remote) && remote.length) ax.applyRemoteMovements(remote)
  } catch { /* 通信できないときは手元の値のまま。次に読み直す */ }
}

export function useStoreData(...args: Parameters<typeof _storeDataSetup>) {
  const ax = _storeDataSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: StoreDataAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  // 在庫タブを開くたびに入出庫を読み直す。在庫の数（棚卸＋入出庫）は別の端末の入出庫でも変わるため
  watch(ax.homeTab, (tab) => { if (tab === 'sessions') _pullMovements(ax) })
  return {
    _syncHistoryFromD1: bind(_syncHistoryFromD1), _pushSnapshot: bind(_pushSnapshot), _startSessionView: bind(_startSessionView),
    _pullAccountConfig: bind(_pullAccountConfig), _loadOrderData: bind(_loadOrderData), _pullMovements: bind(_pullMovements),
  }
}
