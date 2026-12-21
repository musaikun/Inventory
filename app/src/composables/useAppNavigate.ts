// 画面の行き来: 独立ページを開く・画面内の戻る・下のナビ・履歴から日誌の日へ・サイドナビ（App.vue から移した・TS-001 段階A）
import { useSession } from './useSession.js'
import { isBackBlocked } from './appMenuState.js'
import { PAGE_VIEWS, usePageReturn } from './pageReturn.js'
import type { Ref } from 'vue'

export function useAppNavigate({
  currentView, homeTab, settingsOpen, _loadOrderData, _pullMovements, openJournalDay, _blockedByCompletion, onGoHome, onSessionResume,
}: {
  currentView: Ref<string>,
  homeTab: Ref<string>,
  settingsOpen: Ref<boolean>,
  _loadOrderData: () => unknown,
  _pullMovements: () => unknown,
  openJournalDay: (date: string) => void,
  _blockedByCompletion: () => boolean,
  onGoHome: () => unknown,
  onSessionResume: (session: NonNullable<ReturnType<typeof useSession>['pendingSession']['value']>) => unknown,
}) {
  const { pendingSession } = useSession()
  const _view = (): string => currentView.value

  const { rememberFrom: _rememberPageFrom, take: _takePageReturn } = usePageReturn(currentView)
  function openPage(view: string): void {
    // 履歴カレンダーは独立した画面（下部ナビから外した・User 2026-10-01。タブ送りと月送りのスワイプが重なる）。
    // レポートの一番上から開く。完了の結果が未確定でも見られる
    if (view === 'history') { _rememberPageFrom('history'); currentView.value = 'history'; _loadOrderData(); _pullMovements(); return }
    // データ管理はホームの設定に統合した（独立ページは廃止・User決定 2026-10-01。設定はタブをやめて重ねて開く画面・2026-11-27）
    if (view === 'master') { homeTab.value = 'home'; settingsOpen.value = true; currentView.value = 'sessions'; return }
    // 完了の結果が確定するまで、品目・在庫を変える画面へは入らない（履歴は見られる）
    if (_blockedByCompletion()) return
    _rememberPageFrom(view)
    currentView.value = view
  }

  /**
   * 画面内の「‹ 戻る」（データ管理・入出庫）の共通ハンドラ。
   *
   * これらのページは過去棚卸取込モーダルを載せている。モーダルには focus trap が無いので、
   * ポインタは overlay で塞げても **キーボードの Tab / Shift+Tab で背景の戻るボタンへ到達**できる。
   * そこで view を切り替えるとモーダルごと unmount され、確定していない importBatchId と
   * 計画を失う（履歴画面に別の取消導線が無いため、以後その取込を取り消せない）。
   *
   * PWA / ブラウザ Back と同じ guard をここでも見る。guard が解除されれば通常どおり戻る。
   */
  // 独立ページのヘッダーにある戻る。PWA Back と同じ行き先にする
  // （同じ「戻る」で結果が2通りになるのを避ける）。
  function onPageBack(): void {
    if (isBackBlocked()) return
    currentView.value = _takePageReturn()
  }

  // ほかの画面（履歴など）→ ホームの業務・在庫へ
  function onFooterGo(tab: string): void {
    if (isBackBlocked()) return
    homeTab.value = tab
    currentView.value = 'sessions'
  }

  // 履歴の画面の月で日付を押した → 日誌のその日へ（2026-10-25 から日誌はカレンダー。その日の中身を出す）
  function onHistoryPickDay(date: string): void {
    openJournalDay(date)
    onFooterGo('calendar')
  }

  // サイドナビからの画面遷移。棚卸画面からの離脱は保存・確認を伴うため onGoHome を通す。
  async function onDesktopNavigate(view: string): Promise<void> {
    if (view === currentView.value) return
    // 閉じてはいけないモーダル（取込の結果不明・取消必須）が開いているあいだは遷移しない。
    // サイドナビは背景に居るので、overlay でポインタを遮っても Tab / スクリーンリーダーから
    // 実行できる。ここで view を変えると MasterManagePage / MovementPage ごと unmount され、
    // 確定していない importBatchId と計画を失う。
    // PWA Back（nav.js）・画面内の戻る（onPageBack）と同じ判定を共有する。
    if (isBackBlocked()) return

    if (currentView.value === 'session') {
      await onGoHome()
      // 確認ダイアログをキャンセルした場合は遷移しない（onGoHome が画面を変える。読み直す）
      if (_view() !== 'sessions') return
      if (view === 'sessions') return
    }

    if (view === 'session') {
      if (pendingSession.value) await onSessionResume(pendingSession.value)
      return
    }
    if (view === 'master') { openPage('master'); return }   // ホームの「管理」タブ
    if (PAGE_VIEWS.includes(view)) { openPage(view); return }
    currentView.value = view
  }

  return { openPage, onPageBack, onFooterGo, onHistoryPickDay, onDesktopNavigate }
}
