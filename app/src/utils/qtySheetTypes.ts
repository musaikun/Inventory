// 数量シート（components/ConfirmModal.vue）が受け取る・返すものの形

/** 変更履歴の1件（同期ルームの操作ログ） */
export interface HistoryEntry {
  id: string | number
  ingredient?: string
  action: string
  enteredBy?: string
  timestamp: number | string
  delta?: number | string
  unit?: string
  totalQty?: number | string
}

/** 入力済みの品目の、いまの数 */
export interface ExistingEntry { qty: number; unit: string; enteredBy?: string }

/** 確定・送りで返す中身 */
export interface QtyPayload {
  ingredient: string
  qty: number | null
  unit: string
  category: string
  isAdd: boolean
  isNew: boolean
}

/** 前後の品目へ送るときの中身（今の数を添える） */
export type NavigatePayload = QtyPayload & { dir: 'prev' | 'next' }

/** 編集の保存で返す中身 */
export interface EditSavePayload {
  originalName: string; name: string; qty: number | null; unit: string; category: string
  price: string; tagA: string; tagB: string
}

export interface ConfirmModalProps {
  ingredient:      string
  initialQty?:     number | null
  initialUnit?:    string
  initialCategory?: string              // 現在のジャンル
  existing?:       ExistingEntry | null // 入力済みの数 | null
  prevMonth?:      string               // 前月実績ヒント
  lotSize?:        string               // 入数ヒント e.g. "24本"
  unitLocked?:     boolean              // インポート登録済み単位は変更不可
  categoryLocked?: boolean              // 登録済みジャンルは変更不可
  existingCategories?: readonly string[] // 既に使われているジャンル
  auditLog?:       readonly HistoryEntry[]
  isFlagged?:      boolean              // 「あとで数える」フラグ状態
  typingUser?:     string | null        // 同一品目を入力中の他ユーザー名
  isNew?:          boolean              // リスト未登録＝「新規登録」ボタンで初めて登録
  isEdit?:         boolean              // 登録済み品目の編集モード
  initialPrice?:   number | string      // 編集時の単価
  axisNames?:      readonly string[]    // 汎用2軸の名前
  initialTagA?:    string               // 軸1の現在値
  initialTagB?:    string               // 軸2の現在値
  existingTagsA?:  readonly string[]    // 軸1の既存値（候補）
  existingTagsB?:  readonly string[]    // 軸2の既存値（候補）
  canPrev?:        boolean              // 前の品目へ移動可能
  canNext?:        boolean              // 次の品目へ移動可能
  note?:           string               // 品目の備考（このセッションの中だけ）
  slide?:          string               // 前後の品目から来た（'next'|'prev'）。下から出さず横に入れ替える
}
