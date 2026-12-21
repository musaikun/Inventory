import { ref } from 'vue'

// ハンバーガーメニューから開く「設定」の対象セクション。
// null = 閉じている / 'all' | 'import' | 'device' | 'push' | 'general'
export const settingsSection = ref<string | null>(null)
/**
 * 品目リストの取込で、先に選んでおいたファイル（User決定 2026-10-14）。
 * 品目が0件の画面の「ファイルからまとめて取込」は、管理へ移さずその場でファイル選択を開く。
 * 選んだファイルをここに置いて品目のインポート（SettingsModal）を開くと、そのまま読み込みに入る
 */
export const pendingImportFile = ref<File | null>(null)

// 振り分けページ（AxisAssignFocus）をアプリ全体で開く
export const showAxisAssign  = ref(false)
export const axisAssignInitial = ref(0)   // 開いたとき最初に選択する並び替え（0=①, 1=②, 2=棚卸の導線）
export const axisAssignUnassigned = ref(false)   // 開いたとき「未振り分けのみ」で絞る（導線に入っていない品目の知らせから）

// 発注スケジュール設定（OrderScheduleModal）。App の戻る/ESC 制御に載せるため共有状態にする。
export const showOrderSchedule = ref(false)
// 開いたときに目立たせるスケジュールの id（発注タブのカードから開いたとき）。null=指定なし
export const orderScheduleFocusId = ref<string | null>(null)

// 棚卸中・発注中の ☰「破棄」から来たとき、ホームで破棄の確認を開くセッションの id。
// 破棄そのものはホームの確認シート（件数の表示・消す直前のサーバー確認）だけが行う。
// 破棄の入口を増やしても、確認と削除の実装は1つにする（画面遷移図の課題③・2026-10-01）。
export const pendingDiscardId = ref<string | null>(null)
// 棚卸中・発注中の破棄ボタンで、すでに確認を済ませたとき true（ホームで確認を出し直さず破棄する）
export const pendingDiscardConfirmed = ref(false)

// アカウント削除モーダル（DeleteAccountModal）。設定内の danger 区画から開き、
// App の戻る/ESC 制御に載せるため共有状態にする。
export const showDeleteAccount = ref(false)

// モーダルの層（戻るで閉じる順）は nav.js へ移した（画面の行き来はそこだけ）
export { pushModalLayer, isTopModalLayer, consumeModalLayerBack, modalLayerCount } from './nav.js'

// ── 閉じてはいけないモーダルの戻る制御（IMPORT-001）────────────────────────
//
// モーダル内の閉じるボタン・Escape・オーバーレイだけを塞いでも、Android/PWA と
// ブラウザの「戻る」は App の `_closeTopLayer()` が直接 view を切り替えるため、
// 子モーダルの requestClose() を通らずに unmount される。
// 過去棚卸取込では、そこで importBatchId と計画を失い、サーバーに残ったかもしれない
// 取込を取り消せなくなる（履歴画面に別の取消導線が無い）。
//
// そこでモーダル側が「今は戻るで閉じてはいけない」を登録し、App は最上位レイヤーの
// 判定より前にこれを見る。**何も閉じずに戻る操作だけを消費する。**
const _backGuards = new Set<() => boolean>()

/**
 * 戻る操作を止める条件を登録する。`guard()` が true を返すあいだ、戻るは何も閉じない。
 * @returns 解除関数（モーダルの unmount で必ず呼ぶ）
 */
export function registerModalBackGuard(guard: () => boolean): () => void {
  _backGuards.add(guard)
  return () => { _backGuards.delete(guard) }
}

/** 戻るを止めるべきモーダルが開いているか */
export function isBackBlocked(): boolean {
  for (const guard of _backGuards) {
    try { if (guard()) return true } catch (_) { /* guard の失敗で戻るを壊さない */ }
  }
  return false
}
