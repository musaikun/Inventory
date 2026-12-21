// ホームの上に重なる画面（業務・品目・在庫）の行き来（SessionListPage から分けた）
import { ref, onUnmounted, type Ref } from 'vue'
import { askConfirm } from './askConfirm.js'

/** 品目・在庫（StockPage）から借りる、記録していない入出庫の下書き */
export interface StockDraft { hasDraft?: () => boolean, draftSize?: () => number }

// ── 下部ナビのタブ（ホーム → 在庫 → 日誌 → レポート → 設定）。押して移る（左右のスワイプはやめた・2026-10-14） ──
// 履歴は以前は別ページで、開くと下部ナビが消えた（User 2026-09-30）。ホームのタブにした。
// レポート（在庫分析）と、データ管理を統合した管理を加えた（User決定 2026-10-01）。
// 履歴カレンダーは下部ナビから外し、レポートの一番上から開く独立した画面にした。タブ送りのスワイプと
// カレンダーの月送りのスワイプが重なって使いにくかった（User 2026-10-01）
// カレンダー（履歴カレンダーをタブにした・User決定 2026-10-04）。日ごとに予定・やること・記録を並べる
// アルバイトには金額を見せないので、レポートのタブは飛ばす（段 2-3）
// トップ（ホーム）を先頭に（User決定 2026-10-07）
// ホーム → 業務 → 在庫 の3つ（User決定 2026-11-27）。レポート・設定はホームのショートカットから開く画面へ。
// HACCP を入れるときは 4つめのタブにする予定（HACCP を使う店だけ）
const TABS = ['home', 'calendar', 'sessions']

/**
 * tab: 'home' = トップ / 'calendar' = 業務 / 'sessions' = 品目・在庫。
 * stock: 品目・在庫の画面（閉じる前に、記録していない入出庫を確かめる）
 */
export function useHomeTabs(tab: Ref<string>, stock: () => StockDraft | null | undefined) {
  function goTab(next: string): void {
    if (!TABS.includes(next) || next === tab.value) return
    leavingSub.value = ''
    tab.value = next
  }
  // 業務・在庫を閉じてホームへ（右へ滑らせて消す）。右へ引いて戻る操作はやめた（User決定 2026-12-04）
  const leavingSub = ref('')
  let leaveT: ReturnType<typeof setTimeout> | undefined
  async function closeSub(): Promise<void> {
    if (tab.value === 'home') return
    // 在庫で入れた入出庫を記録していない（下書きは端末に残る・User決定 2026-12-03）
    const s = stock()
    if (tab.value === 'sessions' && s?.hasDraft?.()) {
      const n = s.draftSize?.() ?? 0
      if (!await askConfirm({ title: '記録していない入出庫があります', body: `${n}品目の数を入れたまま、まだ記録していません。入れた数は残るので、あとで続きから記録できます。`, ok: '残して戻る', cancel: '戻らない' })) return
    }
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce || typeof requestAnimationFrame !== 'function') { goTab('home'); return }
    leavingSub.value = tab.value
    clearTimeout(leaveT); leaveT = setTimeout(() => { if (leavingSub.value) goTab('home') }, 200)
  }
  onUnmounted(() => clearTimeout(leaveT))
  return { leavingSub, goTab, closeSub }
}
