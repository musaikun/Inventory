// 同期（useSync）が画面へ知らせる口と、画面から今の値を読む口（REF-001 で useSync.js から移した）。
// 画面（App.vue・useInventorySync など）が set*／register* で登録し、useSync はルームから届いたときに呼ぶ。
// 届いた値（品目名・数・単位・入れた人など）はルームからの値なので unknown のまま渡す（受ける画面側が今までどおり扱う）。

export interface SyncHooks {
  onItemUpdate?: (item: unknown, qty: unknown, unit: unknown, enteredBy: unknown, updatedAt?: unknown) => void
  onItemRemove?: (item: unknown, at?: unknown) => void
  onItemAddRequest?: (req: ItemAddRequest) => void
  onItemAddResponse?: (requestId: unknown, approved: boolean, name: unknown, reason: unknown) => void
  onRecountFlag?: (item: unknown, on: unknown, by?: unknown, at?: unknown) => void
  getInventory?: () => Record<string, unknown>
  getRecountFlags?: () => Record<string, unknown>
  /** 品目の備考 { [item]: { text, by, at } } */
  getNotes?: () => Record<string, unknown>
  /** ほかの端末で書いた備考 */
  onNote?: (item: unknown, text: unknown, by: unknown, at: unknown) => void
  /** 参加・再接続時の備考のまとめ */
  onNotesSnapshot?: (notes: unknown) => void
  getConfig?: () => unknown
  onConfigReceived?: (cfg: unknown) => void
  onResetConfig?: () => void
  onDone?: (deviceName: unknown, isFinal: unknown) => void
  onMessage?: (msg: unknown) => void
  onDissolved?: () => void
  onConflict?: (item: unknown, qty: unknown, unit: unknown, enteredBy: unknown, local: unknown) => void
  /** 同時入力（3s以内）キュー: ユーザーが解決を選択 */
  onConflictQueue?: (queue: unknown[]) => void
  /** ホスト向け競合発生通知 */
  onConflictNotify?: (item: unknown, fromName: unknown) => void
  onNameTaken?: (prevName: string) => void
  onParticipantJoin?: (name: unknown) => void
  onParticipantLeave?: (name: unknown) => void
  onGuestLeave?: (reason?: string) => void
  onRemoteUpdate?: (item: unknown, qty: unknown, unit: unknown, enteredBy: unknown) => void
  onClearInventory?: () => void
  onSessionEnded?: (status: unknown, sessionId: unknown, itemCount: unknown) => void
  /** ゲスト参加中に新規セッションが開始された */
  onNewSessionStarted?: () => void
  /** 発注数のリモート更新 */
  onOrderUpdate?: (item: unknown, orderQty: unknown, unit: unknown, lot: unknown, enteredBy: unknown) => void
  /** 発注数のリモート取り消し */
  onOrderRemove?: (item: unknown) => void
  /** 参加/新セッション時の発注数一括同期 */
  onOrdersSnapshot?: (orders: object) => void
  /** session_start 時に現在の発注下書きを送るための getter */
  getOrders?: () => Record<string, unknown>
  /** ルームで発生した記録を D1 へ残す */
  onAuditEntry?: (entry: unknown) => void
}

/** ホストに届いた、ゲストからの品目追加申請 */
export interface ItemAddRequest {
  requestId: unknown
  name: unknown
  unit: unknown
  code: unknown
  fromDeviceName: unknown
  fromDeviceId: unknown
}

export const hooks: SyncHooks = {}

export function setInventoryCallbacks(onUpdate: SyncHooks['onItemUpdate'], onRemove: SyncHooks['onItemRemove']) { hooks.onItemUpdate = onUpdate; hooks.onItemRemove = onRemove }
export function setItemAddRequestCallback(fn: SyncHooks['onItemAddRequest'])  { hooks.onItemAddRequest  = fn }
export function setItemAddResponseCallback(fn: SyncHooks['onItemAddResponse']) { hooks.onItemAddResponse = fn }
export function setRecountFlagCallback(fn: SyncHooks['onRecountFlag'])   { hooks.onRecountFlag = fn }
export function registerInventoryGetter(fn: SyncHooks['getInventory'])  { hooks.getInventory = fn }
export function registerRecountFlagsGetter(fn: SyncHooks['getRecountFlags']) { hooks.getRecountFlags = fn }
export function registerNotesGetter(fn: SyncHooks['getNotes'])       { hooks.getNotes = fn }
export function setNoteCallbacks(onNote: SyncHooks['onNote'], onSnapshot: SyncHooks['onNotesSnapshot']) { hooks.onNote = onNote; hooks.onNotesSnapshot = onSnapshot }
export function registerConfigGetter(fn: SyncHooks['getConfig'])     { hooks.getConfig = fn }
export function setConfigCallback(fn: SyncHooks['onConfigReceived'])        { hooks.onConfigReceived = fn }
export function setResetConfigCallback(fn: SyncHooks['onResetConfig'])   { hooks.onResetConfig = fn }
export function setDoneCallback(fn: SyncHooks['onDone'])          { hooks.onDone = fn }
export function setMessageCallback(fn: SyncHooks['onMessage'])       { hooks.onMessage = fn }
export function setDissolvedCallback(fn: SyncHooks['onDissolved'])     { hooks.onDissolved = fn }
export function setConflictCallback(fn: SyncHooks['onConflict'])        { hooks.onConflict       = fn }
export function setConflictQueueCallback(fn: SyncHooks['onConflictQueue'])   { hooks.onConflictQueue  = fn }
export function setConflictNotifyCallback(fn: SyncHooks['onConflictNotify'])  { hooks.onConflictNotify = fn }
export function setNameTakenCallback(fn: SyncHooks['onNameTaken'])     { hooks.onNameTaken = fn }
export function setParticipantJoinCallback(fn: SyncHooks['onParticipantJoin'])  { hooks.onParticipantJoin  = fn }
export function setParticipantLeaveCallback(fn: SyncHooks['onParticipantLeave']) { hooks.onParticipantLeave = fn }
export function setGuestLeaveCallback(fn: SyncHooks['onGuestLeave'])       { hooks.onGuestLeave       = fn }
export function setRemoteUpdateCallback(fn: SyncHooks['onRemoteUpdate'])     { hooks.onRemoteUpdate     = fn }
export function setClearInventoryCallback(fn: SyncHooks['onClearInventory'])   { hooks.onClearInventory   = fn }
export function setSessionEndedCallback(fn: SyncHooks['onSessionEnded'])     { hooks.onSessionEnded     = fn }
export function setNewSessionStartedCallback(fn: SyncHooks['onNewSessionStarted']) { hooks.onNewSessionStarted = fn }
export function setOrderCallbacks(onUpdate: SyncHooks['onOrderUpdate'], onRemove: SyncHooks['onOrderRemove']) { hooks.onOrderUpdate = onUpdate; hooks.onOrderRemove = onRemove }
export function setOrdersSnapshotCallback(fn: SyncHooks['onOrdersSnapshot'])    { hooks.onOrdersSnapshot = fn }
export function registerOrdersGetter(fn: SyncHooks['getOrders'])         { hooks.getOrders = fn }
export function setAuditEntryCallback(fn: SyncHooks['onAuditEntry']) { hooks.onAuditEntry = fn }
