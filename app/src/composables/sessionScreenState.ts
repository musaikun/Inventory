import { ref } from 'vue'
import type { Ref } from 'vue'

// 棚卸・発注の画面が分け合う状態（TS-001 段階A。App.vue から移した）。
// 数量の確認・候補・検索・品目の登録・同期の受け口など、App から切り出す部品がここから直接読む
// （部品ごとに何十もの値を渡さずに済むように）。appMenuState.js と同じ作り。
// 持ち主はここだけ。App を開くたびに resetSessionScreenState() で初めの値へ戻す
// （モジュールに置いたので、そうしないと前に開いた App の値が残る。テストは App を何度も開く）。
// 型（TS-001 段階3・App 側 4a）: 読み書きする部品はまだ JS なので、ここに書いた形は TS の部品からだけ確かめる。
// 値の中身を部品が決めるもの（数量・単位・発注の行の中身）は unknown のまま。

/** 数量の確認（ConfirmModal・OrderSheet）に出す品目（useQuantityConfirm の _confirmStateFor が作る） */
export interface ConfirmState {
  ingredient: string
  qty: unknown
  unit: string
  unitLocked: boolean
  category: string
  categoryLocked: boolean
  /** どこから開いたか（'search'・'tap' など） */
  source: unknown
  lotSize: unknown
  isNew: boolean
  orderMode: boolean
  orderLot: unknown
  initialOrderQty: unknown
  replenish: unknown
}

/** 候補の選択（CandidateModal）と、1つ確定した後の残り */
export interface CandidateState {
  searchTerm: string
  matched: string[]
  /** 言った・打った数（useVoice の parseText。無ければ null） */
  qty: number | null
  unit: string
}

/** 棚卸・発注中の品目の登録（ItemFormModal） */
export interface ItemFormState {
  name: string
  qty: unknown
  unit: string
  /** ゲスト: 自分では足さず、まとめ役に申請する */
  request: boolean
}

/** ゲスト: まとめ役の承認を待つ品目の追加の申請 */
export interface GuestItemRequest {
  requestId: string
  name: string
}

/** 発注の下書きの1行（orderQty・unit・lot・by。中身は utils の applyOrderLine が決める） */
export type OrderDraftLine = Record<string, unknown>

// セッションの種類。'stock' = 棚卸（青） / 'order' = 発注確認（オレンジ）
export const sessionMode: Ref<'stock' | 'order'> = ref('stock')

// 数量の確認（ConfirmModal）。{ ingredient, qty, unit, unitLocked, source, lotSize, ... }
export const confirmState: Ref<ConfirmState | null> = ref(null)
// 候補の選択（CandidateModal）。{ searchTerm, matched, qty, unit }
export const candidateState: Ref<CandidateState | null> = ref(null)
// 候補リストの残り（1つ確定したあとに続きを出す）。{ matched, searchTerm, qty, unit }
export const pendingCandidates: Ref<CandidateState | null> = ref(null)

// 検索欄の文字と、声の入力中か
export const searchText: Ref<string> = ref('')
export const searchStatus: Ref<string> = ref('') // '' | 'active'

// 棚卸・発注中の品目の登録（ItemFormModal）。null | { name, qty, unit, request }
export const itemForm: Ref<ItemFormState | null> = ref(null)

// バーコードの読み取り画面と、直前に読み取ったコード（連続スキャン時の同一商品無視用）
export const showBarcode: Ref<boolean> = ref(false)
export const lastBarcode: Ref<string> = ref('')

// ゲスト: ホスト承認待ち中の品目の追加の申請 { requestId, name }
export const pendingGuestRequest: Ref<GuestItemRequest | null> = ref(null)

// 進行中発注の下書き（品目→行）。セッション単位で 1 発注レコードに集約して D1 へ。
export const orderDraft: Ref<Record<string, OrderDraftLine>> = ref({})
// 「発注なしで確定」した品目（この発注で、発注しないと決めた）。一覧で 0 と出す（User報告 2026-10-17: 未入力に見えた）。
// 発注の記録・完了の件数には入れない（発注数>0 だけが発注）
export const orderNone: Ref<string[]> = ref([])

// 同時入力（3秒以内）の競合のキュー（解決モーダルへ）
export const conflictQueue: Ref<unknown[]> = ref([])

/** すべて初めの値へ戻す。App の setup の始めに呼ぶ */
export function resetSessionScreenState(): void {
  sessionMode.value = 'stock'
  confirmState.value = null
  candidateState.value = null
  pendingCandidates.value = null
  searchText.value = ''
  searchStatus.value = ''
  itemForm.value = null
  showBarcode.value = false
  lastBarcode.value = ''
  pendingGuestRequest.value = null
  orderDraft.value = {}
  orderNone.value = []
  conflictQueue.value = []
}
