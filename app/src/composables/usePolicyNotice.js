/**
 * ポリシーの大事な変更を前もって知らせる（RET-001・D-060・プライバシーポリシー §11「重要な変更は事前にお知らせ」）。
 * ログインしている端末で一度だけ、アプリの確認の画面で出す。読んだ印は端末ごと（localStorage）。
 * 施行日から60日を過ぎたら出さない（後から入った人はポリシー本文で読める）。
 * 次の変更を知らせるときは NOTICE の id を変える（前の印では消えない）。
 */
import { askConfirm, confirmState } from './askConfirm.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

export const NOTICE = {
  id: 'retention-2027-02-01',
  until: '2027-04-02',   // 施行日（2027-02-01）から60日
  title: '記録の保存期間が変わります（2027年2月1日から）',
  body: '税に関わる記録（棚卸の結果・発注・入出庫）は10年、細かい記録（操作・変更の記録、済んだやること）とチェック表の記録は3年残します。\n期間を過ぎた記録を消す前にお知らせし、書き出せるようにします。最初に消えるのは2029年以降です。',
}

function _seen() { try { return localStorage.getItem(STORAGE_KEYS.policyNoticeSeen) === NOTICE.id } catch (_) { return true } }
function _markSeen() { try { localStorage.setItem(STORAGE_KEYS.policyNoticeSeen, NOTICE.id) } catch (_) {} }

/**
 * まだ読んでいなければ一度だけ出す。「詳しく見る」はポリシーを開く（どちらでも読んだ印を付ける）
 * @returns {Promise<boolean>} 出したか
 */
export async function maybeShowPolicyNotice({ today = new Date().toISOString().slice(0, 10), openPolicy = () => window.open('./privacy.html', '_blank', 'noopener') } = {}) {
  if (_seen() || today > NOTICE.until) return false
  if (confirmState.value) return false   // ほかの確認を出している間は出さない（次に開いたときに）
  const ok = await askConfirm({ title: NOTICE.title, body: NOTICE.body, ok: 'わかりました', cancel: '詳しく見る' })
  _markSeen()
  if (!ok) openPolicy()
  return true
}
