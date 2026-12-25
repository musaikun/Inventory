// アプリからのお知らせ（ポリシーの改定など。店の人が出すお知らせは useNotices）。端末ごとに「確認しました」で消える
import { computed, ref } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

export interface AppNews { id: string, title: string, body: string, href: string, link: string }
/** until を過ぎたら出さない（その日まで・端末の時計） */
const NEWS: readonly (AppNews & { until: string })[] = [
  { id: 'privacy-20261225', until: '2027-01-31', title: 'プライバシーポリシーを改定しました',
    body: 'AI とつないだときに渡る情報と、業務の添付・全員完了・自分のみ・お知らせの扱いを書き足しました。', href: './privacy.html', link: 'ポリシーを読む' },
]

function _seen(): string[] { try { return (localStorage.getItem(STORAGE_KEYS.appNewsSeen) ?? '').split(',').filter(Boolean) } catch (_) { return [] } }

export function useAppNews(now = new Date()) {
  const seen = ref(_seen())
  const p = (n: number) => String(n).padStart(2, '0')
  const today = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
  const news = computed<AppNews[]>(() => NEWS.filter(n => today <= n.until && !seen.value.includes(n.id)))
  function confirm(id: string) {
    seen.value = [...new Set([...seen.value, id])]
    try { localStorage.setItem(STORAGE_KEYS.appNewsSeen, seen.value.join(',')) } catch (_) { /* 覚えられなくても今は消える */ }
  }
  return { news, confirm }
}
