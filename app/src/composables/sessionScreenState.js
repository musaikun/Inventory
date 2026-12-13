import { ref } from 'vue'

// 棚卸・発注の画面が分け合う状態（TS-001 段階A。App.vue から移した）。
// 数量の確認・候補・検索・品目の登録・同期の受け口など、App から切り出す部品がここから直接読む
// （部品ごとに何十もの値を渡さずに済むように）。appMenuState.js と同じ作り。
// 持ち主はここだけ。App を開くたびに resetSessionScreenState() で初めの値へ戻す
// （モジュールに置いたので、そうしないと前に開いた App の値が残る。テストは App を何度も開く）。

// セッションの種類。'stock' = 棚卸（青） / 'order' = 発注確認（オレンジ）
export const sessionMode = ref('stock')

// 数量の確認（ConfirmModal）。{ ingredient, qty, unit, unitLocked, source, lotSize, ... }
export const confirmState      = ref(null)
// 候補の選択（CandidateModal）。{ searchTerm, matched, qty, unit }
export const candidateState    = ref(null)
// 候補リストの残り（1つ確定したあとに続きを出す）。{ matched, searchTerm, qty, unit }
export const pendingCandidates = ref(null)

// 検索欄の文字と、声の入力中か
export const searchText   = ref('')
export const searchStatus = ref('') // '' | 'active'

// 棚卸・発注中の品目の登録（ItemFormModal）。null | { name, qty, unit, request }
export const itemForm = ref(null)

// バーコードの読み取り画面と、直前に読み取ったコード（連続スキャン時の同一商品無視用）
export const showBarcode = ref(false)
export const lastBarcode = ref('')

// ゲスト: ホスト承認待ち中の品目の追加の申請 { requestId, name }
export const pendingGuestRequest = ref(null)

// 進行中発注の下書き（品目→行）。セッション単位で 1 発注レコードに集約して D1 へ。
export const orderDraft = ref({})
// 「発注なしで確定」した品目（この発注で、発注しないと決めた）。一覧で 0 と出す（User報告 2026-10-17: 未入力に見えた）。
// 発注の記録・完了の件数には入れない（発注数>0 だけが発注）
export const orderNone = ref([])

// 同時入力（3秒以内）の競合のキュー（解決モーダルへ）
export const conflictQueue = ref([])

/** すべて初めの値へ戻す。App の setup の始めに呼ぶ */
export function resetSessionScreenState() {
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
