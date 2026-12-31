// アカウント境界（別アカウントでのログイン／登録）で、この端末に残る
// 前アカウントの業務データを全消去する。品目マスタ・棚卸・発注・入出庫・履歴・
// 辞書・進行中セッション・下書き・ホストトークン・同期セッション等が対象。
// 端末固有の設定（deviceId / deviceName / 天気の位置情報 / タップ設定）は残す。
// アカウント削除の完了時だけは端末固有データも消す → clearDeletedAccountLocalData（D-019）。
//
// 背景: config/inventory/orders/movements 等は shopCode で名前空間を分けない
// 固定 localStorage キー＋モジュールスコープのメモリに保持される。境界で消さないと
// 同一ブラウザでアカウントを切り替えた際に前アカウントのデータが見えてしまう（漏洩）。

import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { resetLocalData as resetConfig }    from './useConfig.js'
import { resetLocalData as resetInventory } from './useInventory.js'
import { resetLocalData as resetOrders }    from './useOrders.js'
import { resetLocalData as resetMovements } from './useMovements.js'
import { resetLocalData as resetTasks } from './useTasks.js'
import { resetLocalData as resetChecklists } from './useChecklists.js'
import { resetLocalData as resetTemplates } from './useTemplates.js'
import { resetLocalData as resetDayNotes }  from './useDayNotes.js'
import { resetLocalData as resetHistory }   from './useHistory.js'
import { resetLocalData as resetSession }   from './useSession.js'
import { resetLocalData as resetDeviceId }  from './useDeviceId.js'
import { resetLocalData as resetWeather }   from './useWeather.js'
import { resetAccountData as resetStore }   from './useStore.js'
import { resetAccountData as resetSync }    from './useSync.js'
import { DRAFT_PREFIX } from '../utils/draftShape.js'

const _DRAFT_PREFIXES = [DRAFT_PREFIX, 'order_draft_', STORAGE_KEYS.syncOutboxPrefix, STORAGE_KEYS.discardedItemsPrefix]

export function clearLocalAccountData(): void {
  // 1つのcomposableが壊れても、他のaccount dataの消去は継続する。
  for (const reset of [
    resetSync,
    resetStore,
    resetConfig,
    resetInventory,
    resetOrders,
    resetMovements,
    resetTasks,
    resetChecklists,
    resetTemplates,
    resetDayNotes,
    resetHistory,
    resetSession,
  ]) {
    try { reset() } catch { /* 片付けの1つが失敗しても残りを進める */ }
  }

  try {
    for (const key of [
      STORAGE_KEYS.syncSession,
      STORAGE_KEYS.pendingSession,
      STORAGE_KEYS.pendingSaves,  // resetStore でも消えるが、reset が壊れても残さない
      STORAGE_KEYS.rejectedSaves, // 同上（前アカウントの拒否通知を跨がせない）
      STORAGE_KEYS.pdfProfiles,
      STORAGE_KEYS.importRecipes,   // 取込レシピも店舗の持ち物。別アカウントへ跨がせない
      STORAGE_KEYS.workDraft,       // 業務の追加の入力途中（UX-001）
      STORAGE_KEYS.homeOpen,        // ホームの欄の開閉（前の人が閉じた欄を次の人に残さない・UX-001）
      STORAGE_KEYS.stockAdjust,     // 在庫の画面で入れた入出庫の下書き（D-050）
      STORAGE_KEYS.movementDraft,   // やめた入出庫の画面の下書き（古い端末に残っている分）
      STORAGE_KEYS.deleteRequestId, // 別アカウントへ跨る削除requestId残存を防ぐ
    ]) {
      try { localStorage.removeItem(key) } catch { /* 端末に保存できない・読めないときは諦める */ }
    }
    // ホストトークン（店舗ごと）・下書き（セッション/発注ごと）はプレフィックス走査で消す
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (!k) continue
      if (k.startsWith(STORAGE_KEYS.hostTokenPrefix) || _DRAFT_PREFIXES.some(p => k.startsWith(p))) {
        try { localStorage.removeItem(k) } catch { /* 端末に保存できない・読めないときは諦める */ }
      }
    }
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

// アカウント削除の完了時だけ呼ぶ（PLAY-003 / DS-01）。
// 業務データに加えて所有者マーカー自体を消す。ログアウト・アカウント切替では消さない:
// dataOwner は「この端末の localStorage が誰のものか」を認証状態と独立に追う値で、
// ログアウトで消すと再ログイン時に切替を検出できず、前アカウントのデータが残る。
// 一方、削除後は所有者ごと消えるべきで、残すと削除済みアカウントの店舗コードが端末に残留する。
export function clearDeletedAccountLocalData(): void {
  try {
    clearLocalAccountData()
  } finally {
    // 個別composableのresetが例外になっても、削除済みaccountの識別子だけは必ず消去を試みる。
    try { localStorage.removeItem(STORAGE_KEYS.dataOwner) } catch { /* 端末に保存できない・読めないときは諦める */ }
    // 前に確かめた記録の封（REC-001）。ログアウトでは消さない（次に同じ店で開いたとき、書き換えを見つける控えなので）
    try { localStorage.removeItem(STORAGE_KEYS.ledgerAnchor) } catch { /* 端末に保存できない・読めないときは諦める */ }
    clearDeviceLocalData()
  }
}

// アカウント削除の完了時だけ呼ぶ（D-019）。端末固有データを消す。
// 端末ID・端末名・天気の位置情報とキャッシュは業務データではないため
// clearLocalAccountData（ログアウト・アカウント切替）の対象には含めない。
// 片方が例外になっても、もう片方の消去は必ず試みる。
export function clearDeviceLocalData(): void {
  try { resetDeviceId() } catch { /* 片付けの1つが失敗しても残りを進める */ }
  try { resetWeather() }  catch { /* 片付けの1つが失敗しても残りを進める */ }
}
