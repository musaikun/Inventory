// 棚卸・発注の画面（components/SessionScreen.vue）へ App が渡す値と関数の受け渡し（TS-001 段階A・User 決定 2026-12-13）。
// 80 個ほどを props・emit で渡すと App に受け渡しだけが残るので、provide/inject でまとめて渡す。
// 中身は useSessionFlow が provideSessionScreen に渡す1つのオブジェクト（名前は App と同じ）。
//
// 型（TS-001 段階3・App 側 4a・4b）: 画面が受ける側を SessionScreenContext で確かめる（名前の打ち間違い・
// 書けない値への代入・子の props の型の取り違えは画面の型の検査が止める）。
// 渡す側の useSessionFlow（TS）が provideSessionScreen に渡す形もこの型で確かめる。ただし中で使う部品（use*）は JS なので、
// 関数の引数は呼ばれ方を書いたもの（部品の推論の型は引数を確かめない。部品が TS になるときに確かめる）。
// 子の部品が形を決める値（数量の確認・表の操作の中身）は、ここでは Record<string, unknown> のまま渡す。
import { provide, inject } from 'vue'
import type { InjectionKey, Ref, ComputedRef } from 'vue'

/** 再開中の棚卸の帯（どの時点の数を入れるか・その後の入出庫） */
export interface ReopenInfo {
  day: string
  moves: unknown[]
}

/** 変更履歴を見られる人（参加中の人と、退室しても履歴を持つ人） */
export interface HistoryMember {
  id: string
  actorId?: string
  name: string
  isMe: boolean
  isDone: boolean
  present: boolean
}

/** 品目の追加の申請（ゲスト → まとめ役） */
export interface ItemAddRequest {
  requestId: string
  name: string
  unit?: string | null
  code?: string | null
}

/** 数量の確認の左右（ConfirmModal・OrderSheet の navigate）。dir のほかは確定する数（OrderSheet は { dir, skip }） */
export interface ConfirmNavigate {
  dir: string
  [k: string]: unknown
}

/** 品目の編集の保存（ConfirmModal の edit-save） */
export interface ItemEditSave {
  originalName: string
  name: string
  qty: number | null
  unit: string
  category: string
  price: string
  tagA: string
  tagB: string
}

/** 中身を子の部品が決める値 */
type Payload = Record<string, unknown>
type Handler = () => void | Promise<void>

export interface SessionScreenContext {
  // 表示する値
  actNoun: ComputedRef<string>
  dateStr: string
  completedAtDisplay: ComputedRef<string>
  sessionElapsed: ComputedRef<string | null>
  sessionPaused: ComputedRef<boolean>
  soloRoom: ComputedRef<boolean>
  inputLocked: ComputedRef<boolean>
  canDiscardFromMenu: ComputedRef<boolean>
  confirmCanNext: ComputedRef<boolean>
  confirmCanPrev: ComputedRef<boolean>
  /** 数量の確認で開いている品目の、入力済みの在庫（{ qty, unit, ... }）。無ければ null */
  confirmExisting: ComputedRef<Record<string, unknown> | null>
  existingCategories: ComputedRef<string[]>
  existingTagsA: ComputedRef<string[]>
  existingTagsB: ComputedRef<string[]>
  historyMembers: ComputedRef<HistoryMember[]>
  reopenInfo: ComputedRef<ReopenInfo | null>
  /** 表の開いた区分を覚える鍵（進行中のセッションの ID。無ければ ''） */
  openStateKey: ComputedRef<string>
  /** 発注を始めるときに入れた前回の在庫（{ items, ... }）。無ければ null */
  carriedStock: Ref<{ items?: unknown } | null>
  // 画面が書き換える値
  practiceMode: Ref<boolean>
  showSync: Ref<boolean>
  showChat: Ref<boolean>
  recountOpen: Ref<boolean>
  conflictOpen: Ref<boolean>
  reopenMovesOpen: Ref<boolean>
  continuousMode: Ref<boolean>
  isListening: Ref<boolean>
  guestReported: Ref<boolean>
  /** 編集している品目の名前（'' なら閉じている） */
  itemEdit: Ref<string>
  /** 数量の確認の移り方（'' | 'next' | 'prev'） */
  confirmSlide: Ref<string>
  /** ゲスト: 追加が承認された品目の名前（数量を入れる入口を出す） */
  approvedAddItem: Ref<string | null>
  // 部品への参照（中身は使う側の composable が確かめる）
  inventoryTableRef: Ref<unknown>
  searchInputRef: Ref<unknown>
  // 関数
  _todayStr: () => string
  showToast: (msg: string, duration?: number, type?: string) => void
  approveItemAdd: (req: ItemAddRequest) => void
  rejectItemAdd: (req: ItemAddRequest) => void
  onApprovedAddQty: Handler
  onBulk: (e: { action: string, items: string[] }) => void | Promise<void>
  onCancelCandidate: Handler
  onCancelConfirm: Handler
  onCandidateCreate: Handler
  onCandidateSelect: (canonical: string) => void
  onComplete: Handler
  onConfirm: (payload: Payload) => void
  onConfirmNavigate: (payload: ConfirmNavigate) => void
  onConfirmRevert: Handler
  onCreateRoomFromMain: Handler
  onDeleteConfigItem: (name: string) => void
  onDiscardBtn: Handler
  onEditSave: (payload: ItemEditSave) => void
  onExport: Handler
  onForceStop: Handler
  onHomeBtn: Handler
  onItemEditDeleted: (name: string) => void
  onItemEditSaved: (target: string) => void
  onItemNote: (item: string, text: string) => void
  onResolveConflict: (conflict: Payload, resolution: string) => void
  onSearchFocus: Handler
  onSessionItemAdded: (name: string) => void
  onSessionItemFormClose: Handler
  /** ItemFormModal の request（{ name, unit, category }） */
  onSessionItemRequest: (req: { name: string, unit: string, category?: string }) => void
  onSessionItemUnhide: (name: string) => void
  onSessionItemUseExisting: (name: string) => void
  onStartNew: Handler
  /** 「あとで数える」のスワイプ（付いていれば外す・無ければ付ける） */
  onSwipeLater: (item: string) => void
  onSwipeZero: (item: string) => void | Promise<void>
  onTableTap: (item: string) => void
  onTableUpdate: (e: { item: string, qty: unknown, unit: unknown }) => void
  onTextSearch: Handler
  onToggleRecountFlag: (item: string, on: boolean) => void
  onUndone: Handler
  onVoiceButtonTap: Handler
  openMemberHistory: (member: HistoryMember) => void
  openMyHistory: Handler
  startEditItem: (name: string) => void
}

const SESSION_SCREEN: InjectionKey<SessionScreenContext> = Symbol('sessionScreen')

export function provideSessionScreen(ctx: SessionScreenContext): void {
  provide(SESSION_SCREEN, ctx)
}

export function useSessionScreen(): SessionScreenContext {
  const ctx = inject(SESSION_SCREEN, null)
  if (!ctx) throw new Error('SessionScreen は App の provideSessionScreen の下でだけ使う')
  return ctx
}
