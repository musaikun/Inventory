// 品目が登録・変更されたことを、ホームの「アプリから」に1行で出す（User 2026-12-31）。
// もとは店の変更の記録（サーバーは変えない）。どこまで見たかは端末ごと・人ごとに覚え、開くと消える
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { currentStaff, isAuthenticated } from './useAuth.js'
import { actorId, isMeId } from './useDeviceId.js'
import { shopCode } from './storeShopCode.js'
import { loadChangesFromD1 } from './storeRequests.js'
import { isRecord } from './configShape.js'
import { itemLogRow, itemNews, type ItemLogRow, type ItemNews } from '../services/itemNews.js'
import { localDateKey } from '../utils/localDate.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

const PAGE = 100, PAGES = 5
const EVERY_MS = 60_000   // 店の常時接続は設定の変更を流さないので、店のお知らせ（useNotices）と同じ間隔で読み直す
const _who = () => `${shopCode.value}|${actorId()}`
function _all(): Record<string, unknown> { try { const v: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.itemNewsSeen) ?? '{}'); return isRecord(v) ? v : {} } catch { return {} } }
function _seen(): number | null { const n = _all()[_who()]; return typeof n === 'number' ? n : null }
function _save(seq: number) { try { localStorage.setItem(STORAGE_KEYS.itemNewsSeen, JSON.stringify({ ..._all(), [_who()]: seq })) } catch { /* 覚えられなくても今は消える */ } }

export function useItemNews() {
  const news = ref<ItemNews | null>(null)
  let turn = 0, newest = 0

  async function load(): Promise<void> {
    if (!shopCode.value || !isAuthenticated.value) return
    const mine = ++turn, seen = _seen(), rows: ItemLogRow[] = []
    let before = 0, more = false
    for (let i = 0; i < PAGES; i++) {
      const r = await loadChangesFromD1({ target: 'config', before, limit: seen === null ? 1 : PAGE })
      if (mine !== turn) return
      if (!isRecord(r) || !Array.isArray(r.changes)) return   // 読めなければ、今の表示のまま
      const page = r.changes.map(itemLogRow).filter((x): x is ItemLogRow => !!x)
      // 初めての端末: ここから先の変更だけを知らせる
      if (seen === null) { _save(page[0]?.seq ?? 0); return }
      rows.push(...page.filter(x => x.seq > seen))
      const oldest = page[page.length - 1]?.seq ?? 0
      // 件数では終わりを決めない（単価を見られない人には、サーバーが一部を抜いて100件より少なく返す）
      more = page.length > 0 && oldest > seen
      if (!more) break
      before = oldest
    }
    newest = rows[0]?.seq ?? seen ?? 0
    news.value = itemNews(rows, isMeId, localDateKey(), more)
    if (!news.value && rows.length) _save(newest)   // 自分の変更だけだった。次に読み直さない
  }
  /** 開いて見た */
  function confirm() { turn++; news.value = null; _save(newest) }

  const refresh = () => { if (!document.hidden) void load() }
  let timer: ReturnType<typeof setInterval> | undefined
  watch([shopCode, isAuthenticated, () => currentStaff.value?.id], () => { turn++; news.value = null; void load() })
  onMounted(() => { void load(); timer = setInterval(refresh, EVERY_MS); document.addEventListener('visibilitychange', refresh) })
  onUnmounted(() => { turn++; clearInterval(timer); document.removeEventListener('visibilitychange', refresh) })
  return { news, confirm }
}
