// D1 の表の行の型（User 決定 2026-12-13・ts-migration-plan.md §4 の 2c）。
// 自分たちの migration（worker/migrations/）で作った表の行は、ここで列の型を宣言して `.first<Row>()`・`.all<Row>()` で受ける。
// 列は CREATE と ALTER のとおり: NOT NULL の列は値の型、NULL になりうる列は `| null`。
// *_json の列は文字のまま持つ（解いた中身は unknown で受けて絞る）。SELECT で一部の列だけ読むときは Pick<Row, …> にする

import type { TaskFlowCols } from './taskFlowRow.js'
/** tasks（0020・0023・0024・0026・0027・0028・0029・0031・0033・0036・0063。0066 の列は TaskFlowCols） */
export interface TaskRow extends TaskFlowCols {
  id: string
  shop_code: string
  task_date: string
  body: string
  created_by: string
  created_by_id: string
  created_at: string
  done_at: string | null
  done_by: string | null
  done_by_id: string | null
  deleted_at: string | null
  updated_at: string
  rework_by: string | null
  rework_reason: string | null
  reopen_count: number
  claimed_by: string | null
  handoff_to: string | null
  handoff_declined: number
  assign_mode: string | null
  assignee_id: string | null
  assignee_name: string | null
  done_list_json: string | null
  due_time: string | null
  prev_done_at: string | null
  prev_done_by_id: string | null
  kind: string | null
  ref_id: string | null
  reminded_at: string | null
  visibility: string | null
  progress: string | null
  wait_note: string | null
  deadline: string | null
  steps_json: string | null
  last_note: string | null
  last_note_by: string | null
  last_note_at: string | null
  note: string | null
  end_time: string | null
  category: string | null
  time_mode: string | null
  notify_done: number
}

/** sessions（0002・0004・0007・0013・0023・0039、archive_key は 0050 で消した）。棚卸・発注の1回 */
export interface SessionRow {
  id: string
  shop_code: string
  started_at: string
  ended_at: string | null
  status: string
  item_count: number
  total_value: number | null
  deleted_at: string | null
  type: string
  import_batch_id: string | null
  started_by: string | null
  started_by_id: string | null
  completed_by: string | null
  completed_by_id: string | null
  reopened_at: string | null
  reopen_as_of: string | null
}

/** movements（0010・0019・0023）。入庫・出庫の1回 */
export interface MovementRow {
  id: string
  shop_code: string
  move_date: string
  type: string
  note: string
  order_id: string | null
  saved_at: string
  deleted_at: string | null
  created_by: string
  created_by_id: string | null
}

/** movement_lines（0010・0034・0038）。入庫・出庫の明細 */
export interface MovementLineRow {
  id: number
  movement_id: string
  shop_code: string
  move_date: string
  item: string
  qty: number
  unit: string
  created_at: string
  lot_date: string | null
  lot_kind: string | null
  item_id: string | null
}

/** work_sessions（0025）。アプリを開いていた区間 */
export interface WorkSessionRow {
  id: string
  shop_code: string
  actor_id: string
  staff_id: string | null
  name: string
  started_at: string
  last_seen_at: string
  closed_at: string | null
}

/** session_audit（0017・0038）。棚卸の操作ログの1行 */
export interface SessionAuditRow {
  id: string
  shop_code: string
  session_id: string
  item_name: string
  action: string
  delta: number | null
  total_qty: number | null
  unit: string
  entered_by: string
  entered_by_id: string
  at: number
  created_at: string
  item_id: string | null
}

/** staff（0022）。店のスタッフ */
export interface StaffRow {
  id: string
  shop_code: string
  name: string
  role: string
  grants_json: string | null
  pin_hash: string | null
  status: string
  pending_key_hash: string | null
  created_at: string
  approved_at: string | null
  approved_by: string | null
  deleted_at: string | null
  last_seen_at: string | null
  updated_at: string
}

/** staff_invites（0022・0040）。スタッフの招待（鍵はハッシュ・1回きり） */
export interface StaffInviteRow {
  id: string
  shop_code: string
  token_hash: string
  name: string
  role: string
  expires_at: string
  used_at: string | null
  created_at: string
  created_by: string | null
  groups_json: string | null
}

/** staff_login_attempts（0022）。スタッフの暗証番号の失敗（店×名前×端末） */
export interface StaffLoginAttemptRow {
  shop_code: string
  staff_key: string
  device_id: string
  attempted_at: string
}

/** auth_tokens（0002・0022・0044）。ログインのトークン（token はハッシュ。古い行は生のまま） */
export interface AuthTokenRow {
  token: string
  shop_code: string
  expires_at: string
  created_at: string
  staff_id: string | null
  family: string | null
  replaced_at: string | null
  replaced_by: string | null
}

/** change_log（0042）。変更の記録（追記だけ） */
export interface ChangeLogRow {
  seq: number
  shop_code: string
  at: string
  actor_id: string | null
  actor_name: string | null
  target: string
  target_id: string
  action: string
  changes_json: string
}

/** ledger_seals（0047）。記録の封（追記だけ） */
export interface LedgerSealRow {
  shop_code: string
  n: number
  from_seq: number
  upto_seq: number
  rows: number
  rows_hash: string
  prev_hash: string
  hash: string
  at: string
}

/** task_templates（0035）。やることのお気に入り */
export interface TaskTemplateRow {
  id: string
  shop_code: string
  kind: string
  name: string
  data_json: string
  sort: number
  created_by: string
  created_by_id: string
  created_at: string
  updated_at: string
  deleted_at: string | null
}

/** store_history（0001・0012 で作り直し・0014）。棚卸の記録（snapshot_json は表示用の記録） */
export interface StoreHistoryRow {
  id: number
  shop_code: string
  session_id: string | null
  snapshot_date: string
  snapshot_json: string
  created_at: string
  revision: number
  updated_at: string | null
}

/** task_notes（0031）。やることの経過 */
export interface TaskNoteRow {
  id: string
  shop_code: string
  task_id: string
  body: string
  by_name: string
  by_id: string
  created_at: string
}

/** checklists（0030）。チェック表 */
export interface ChecklistRow {
  id: string
  shop_code: string
  name: string
  items_json: string
  repeat_mode: string
  repeat_days: string | null
  start_date: string
  due_times: string | null
  assign_mode: string
  assignee_id: string | null
  assignee_name: string | null
  breaks_json?: string|null
  carry_from?: string | null, end_date?: string | null, allow_skip?: number, on_closed?: number   // 0064・0067・0068
  paused: number
  created_by: string
  created_by_id: string
  created_at: string
  updated_at: string
  deleted_at: string | null
}

/** checklist_runs（0030）。チェック表の1回の記録 */
export interface ChecklistRunRow {
  shop_code: string
  checklist_id: string
  run_date: string
  run_slot: string
  items_json: string
  marks_json: string
  updated_at: string
}

/** stores（0001・0002・0004・0009・0011・0027・0037）。店 */
export interface StoreRow {
  shop_code: string
  active_room: string | null
  created_at: string
  updated_at: string
  store_name: string | null
  pin_hash: string | null
  deleted_at: string | null
  plan: string
  deletion_pending_at: string | null
  deletion_request_id: string | null
  owner_name: string | null
  owner_unified_at: string | null
  pin_digits: number | null
  pin_upgrade_due: string | null
}

/** store_configs（0001・0041・0046・0048）。店の設定の塊 */
export interface StoreConfigRow {
  shop_code: string
  config_json: string
  updated_at: string
  version: number
  items_split: number
  write_id: string | null
}

/** store_config_items（0046）。品目ごとの設定の行 */
export interface StoreConfigItemRow {
  shop_code: string
  kind: string
  item_key: string
  data_json: string
}

/** account_deletion_receipts（0011）。アカウント削除の済みの控え（店の識別子は持たない） */
export interface AccountDeletionReceiptRow {
  request_id: string
  completed_at: string
  expires_at: string
}

/** push_subscriptions（0006・0021・0026）。端末の通知の購読（prefs_json は 2026-10-16 から読まない） */
export interface PushSubscriptionRow {
  id: number
  shop_code: string
  endpoint: string
  p256dh: string
  auth: string
  created_at: string
  updated_at: string | null
  prefs_json: string | null
  actor_id: string | null
}

/** discarded_sessions（0018）。取り戻せる破棄（24時間） */
export interface DiscardedSessionRow {
  shop_code: string
  session_id: string
  type: string | null
  item_count: number | null
  started_at: string | null
  discarded_at: string
  payload_json: string | null
}

/** inventory_lines（0004・0038）。完了した棚卸の明細 */
export interface InventoryLineRow {
  session_id: string
  shop_code: string
  taken_at: string
  item_name: string
  category: string | null
  qty: number
  unit: string | null
  unit_price: number | null
  line_value: number | null
  item_id: string | null
}

/** store_inventory（0001）。進行中の在庫の控え（端末を変えて続きをするため） */
export interface StoreInventoryRow {
  shop_code: string
  inventory_json: string
  updated_at: string
}

/** orders（0008）。発注の1件 */
export interface OrderRow {
  id: string
  shop_code: string
  order_date: string
  supplier: string
  axis: string
  session_id: string | null
  saved_at: string
}

/** order_lines（0008・0038）。発注の明細 */
export interface OrderLineRow {
  id: number
  order_id: string
  shop_code: string
  order_date: string
  item: string
  qty: number
  unit: string
  stock: number | null
  lot: number
  post_stock: number | null
  excluded: number
  created_at: string
  item_id: string | null
}

/** session_completions（0016・0053）。完了の確定（1セッション1行・指紋つき） */
export interface SessionCompletionRow {
  shop_code: string
  session_id: string
  fingerprint: string
  type: string
  taken_at: string | null
  item_count: number
  total_value: number | null
  completed_at: string
}

/** import_batch_requests（0015）。過去取込の要求台帳（店・バッチ・日付に1行・指紋つき） */
export interface ImportBatchRequestRow {
  shop_code: string
  batch_id: string
  import_date: string
  fingerprint: string
  session_id: string
  item_count: number
  total_value: number | null
  replaced: number
  created_at: string
}

/** AI 用の鍵（migration 0054・MCP の入口） */
export interface AiKeyRow {
  id: string
  shop_code: string
  name: string
  key_hash: string
  scopes_json: string
  created_at: string
  created_by: string | null
  last_used_at: string | null
  revoked_at: string | null
  client_id: string | null
  win_start: number
  win_count: number
}

/** oauth_clients（migration 0054）。AI のアプリが自分で登録する */
export interface OAuthClientRow {
  client_id: string
  client_name: string
  redirect_uris_json: string
  created_at: string
  last_used_at: string
}

/** oauth_requests（migration 0054）。許可を待つ要求と、許可したあとの code */
export interface OAuthRequestRow {
  id: string
  client_id: string
  redirect_uri: string
  code_challenge: string
  state: string | null
  scopes_json: string
  expires_at: number
  shop_code: string | null
  key_id: string | null
  code_hash: string | null
  used_at: string | null
}

/** oauth_tokens（migration 0054）。kind は access・refresh */
export interface OAuthTokenRow {
  token_hash: string
  kind: string
  key_id: string
  shop_code: string
  expires_at: number
  revoked_at: string | null
}

/** 個人用業務（0060）。共有タスクや店舗の履歴には含めない。 */
export interface PersonalTaskRow {
  shop_code:string
  actor_id:string
  id:string
  body:string
  start_day:string
  frequency:import('../../shared/monthRules.js').Frequency
  completed_json:string
  updated_at:string
}

/** notices（0065）。店のお知らせ */
export interface NoticeRow {
  id: string
  title: string
  body: string
  created_by: string
  created_by_id: string
  created_at: string
}
export interface GroupTaskRow {
  id:string
  actor_id:string
  body:string
  due_day:string
  done_at:string|null
  revision:number
  rule_id:string|null
}
