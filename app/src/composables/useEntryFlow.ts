// 入口（ランディングから・ゲスト参加・ホストで始める）・ログインの後・スタッフの招待から参加・アカウント削除の後
// （App.vue から移した・TS-001 段階A）
import { ref, type Ref } from 'vue'
import { isRecord } from './configShape.js'
import { isAuthenticated, refreshMe, currentStaff } from './useAuth.js'
import { clearAuthBlock } from './useStore.js'
import { showDeleteAccount } from './appMenuState.js'
import { resumeAfterLogin } from '../services/authResume.js'

export function useEntryFlow({ currentView, showToast, _askNameAndJoin, _startSessionView, _pullAccountConfig }: {
  currentView: Ref<string>,
  showToast: (msg: string, duration?: number, type?: string) => void,
  _askNameAndJoin: (room: string, sessionId: unknown) => unknown,
  _startSessionView: () => unknown,
  _pullAccountConfig: () => unknown,
}) {
  // ランディングが渡す行き先（joinRoom・joinSessionId・hostMode）
  async function onLandingStarted(payload: unknown): Promise<void> {
    const p = isRecord(payload) ? payload : {}
    const room = p['joinRoom']
    if (room) {
      // ゲスト参加（認証不要）
      _askNameAndJoin(String(room), p['joinSessionId'] ?? null)
    } else if (p['hostMode']) {
      // ホスト開始 → 認証済みならセッション一覧へ、未認証なら認証ページへ
      if (isAuthenticated.value) {
        currentView.value = 'sessions'
      } else {
        currentView.value = 'auth'
      }
    } else {
      // 直接セッション開始（認証なし）
      await _startSessionView()
    }
  }

  // 認証後にセッション一覧へ
  async function onAuthDone(): Promise<void> {
    currentView.value = 'sessions'
    refreshMe()   // 役割・オーナーの名前（店に1つ）を取り直す
    // 401 で止めていた再送を解除する（DATA-001 §2）。送るのは現在の店舗ぶんだけなので、
    // 別店舗へログインした場合に旧店舗の未送信データは送られない。
    // 別アカウントなら useAuth の accountReset が先に旧店舗ぶんを破棄している。
    //
    // **drain の完了を待ってから pull する**（第2セッション §6）。同じ店舗へ再ログインした
    // 直後は、端末側にサーバーより新しい未送信の版が残っている。先にリモートを読むと
    // 古い内容でローカルを上書きし、送るべき差分ごと消える。順序は services/authResume.js。
    await resumeAfterLogin({
      drain: clearAuthBlock,
      pull:  _pullAccountConfig,
      // 送り切れていない。リモートは反映しない（未送信の変更が消えるため）。
      // キューは残り、指数バックオフの再送とバナーの導線がそのまま効く。
      onPendingLeft: (n: number) => showToast(
        `未送信の変更が${n}件残っています。送信できるまでこの端末の内容を表示します`, 6000, 'warning',
      ),
    })
  }

  // スタッフの招待から参加する画面（段 2-1）
  const staffJoinToken = ref('')
  function onStaffJoined(): void {
    currentView.value = 'sessions'
    onAuthDone()
    // 承認されて入ったことをアプリの中でも一言（User 2026-11-04）
    showToast(`参加が承認されました。${currentStaff.value?.name ? `${currentStaff.value.name}さん、` : ''}ようこそ`, 4000, 'success')
  }

  // アカウント削除の完了（DeleteAccountModal が既に token/ローカルデータを破棄済み）。
  // ログイン状態は解除されているため、ランディングへ戻す。
  function onAccountDeleted(): void {
    showDeleteAccount.value = false
    currentView.value = 'landing'
  }

  return { onLandingStarted, onAuthDone, staffJoinToken, onStaffJoined, onAccountDeleted }
}
