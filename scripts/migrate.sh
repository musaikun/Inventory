#!/usr/bin/env bash
# D1 マイグレーションを「未適用のみ」適用する（センチネル方式・冪等）。
# deploy.sh（手動backend deploy）から呼ぶマイグレーション一覧の単一の真実。
# 現行のdevelop GitHub Actionsはfrontend preview専用で、このscriptを呼ばない。
#
# 認証:
#   - ローカル : npx wrangler login 済みのセッション
#   - CI       : 環境変数 CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID
set -euo pipefail
cd "$(dirname "$0")/../worker"

# 対象DB。既定は本番。検証環境へ当てるときは環境変数で差し替える:
#   DB_NAME=inventory-store-pro-review ./scripts/migrate.sh
# 以前は本番名を直接埋めていたため、Pro Review へはこのscriptを使えず手作業だった。
DB_NAME="${DB_NAME:-inventory-store}"

echo "対象DB: $DB_NAME"

# リモートにセンチネル（テーブル or インデックス）が無ければ、そのマイグレーションを適用する。
# 列追加マイグレーションは新テーブルを作らないため、同時に作るインデックスをセンチネルにする。
apply_if_missing() {
  local file="$1" sentinel="$2"
  if npx wrangler d1 execute "$DB_NAME" --remote --json \
      --command "SELECT name FROM sqlite_master WHERE name='$sentinel'" \
      | grep -q "\"$sentinel\""; then
    echo "  ✓ $file は適用済み（$sentinel あり）"
  else
    echo "  → $file を適用します"
    npx wrangler d1 execute "$DB_NAME" --remote --file="./migrations/$file"
  fi
}

# table を消すマイグレーション用: その table がまだ残っていれば適用する（消えていれば適用済み）。
apply_if_present() {
  local file="$1" table="$2"
  if npx wrangler d1 execute "$DB_NAME" --remote --json \
      --command "SELECT name FROM sqlite_master WHERE name='$table'" \
      | grep -q "\"$table\""; then
    echo "  → $file を適用します（$table が残っている）"
    npx wrangler d1 execute "$DB_NAME" --remote --file="./migrations/$file"
  else
    echo "  ✓ $file は適用済み（$table なし）"
  fi
}
# 列を消すマイグレーション用: その列がまだ残っていれば適用する（消えていれば適用済み）。
apply_if_column_present() {
  local file="$1" table="$2" column="$3"
  if npx wrangler d1 execute "$DB_NAME" --remote --json \
      --command "SELECT name FROM pragma_table_info('$table') WHERE name='$column'" \
      | grep -q "\"$column\""; then
    echo "  → $file を適用します（$table.$column が残っている）"
    npx wrangler d1 execute "$DB_NAME" --remote --file="./migrations/$file"
  else
    echo "  ✓ $file は適用済み（$table.$column なし）"
  fi
}

apply_if_missing 0001_init.sql               stores
apply_if_missing 0002_auth_sessions.sql      auth_tokens
apply_if_missing 0003_login_attempts.sql     login_attempts
apply_if_missing 0004_v2_schema.sql          inventory_lines
apply_if_missing 0005_ip_attempts.sql        ip_attempts
apply_if_missing 0006_push_subscriptions.sql push_subscriptions
apply_if_missing 0007_session_type.sql       idx_sessions_shop_type
apply_if_missing 0008_orders.sql             orders
apply_if_missing 0009_store_plan.sql         idx_stores_plan
apply_if_missing 0010_movements.sql          idx_movement_lines_item
apply_if_missing 0011_account_deletion.sql   trg_movement_lines_active_insert
apply_if_missing 0012_history_session_key.sql idx_history_session
apply_if_missing 0013_import_batches.sql     idx_sessions_import_batch
apply_if_missing 0014_history_revision.sql   idx_history_revision
apply_if_missing 0015_import_replay.sql      import_batch_requests
apply_if_missing 0016_completion_claims.sql  session_completions
apply_if_missing 0017_session_audit.sql      session_audit
apply_if_missing 0018_discarded_sessions.sql discarded_sessions
apply_if_missing 0019_movement_void.sql      idx_movements_deleted
apply_if_missing 0020_tasks.sql              idx_tasks_date
apply_if_missing 0021_push_prefs.sql         idx_push_sent_at
apply_if_missing 0022_staff.sql              idx_staff_login_attempts
apply_if_missing 0023_actor.sql              idx_sessions_started_by
apply_if_missing 0024_task_assign.sql        idx_tasks_assignee
apply_if_missing 0025_presence.sql           idx_work_sessions_seen
apply_if_missing 0026_task_time_push_actor.sql idx_push_actor
apply_if_missing 0027_owner_identity.sql    idx_tasks_created_by
apply_if_missing 0028_task_kind.sql         idx_tasks_kind
apply_if_missing 0029_task_visibility.sql   idx_tasks_visibility
apply_if_missing 0030_checklists.sql          idx_checklist_runs_date
apply_if_missing 0031_task_progress.sql       idx_task_notes_task
# 0032 の印 idx_handoffs_created は 0049 で table ごと消えるので、次の 0033 の印で済みとみなす（順に当てるので 0033 があれば 0032 も済み）
apply_if_missing 0032_handoffs.sql           idx_tasks_note
apply_if_missing 0033_task_note.sql          idx_tasks_note
apply_if_missing 0034_movement_lot_date.sql   idx_movement_lines_lot
apply_if_missing 0035_task_templates.sql      idx_task_templates_shop
apply_if_missing 0036_task_board.sql          idx_tasks_end_time
apply_if_missing 0037_owner_pin_digits.sql    idx_stores_pin_upgrade
apply_if_missing 0038_item_id.sql             idx_movement_lines_item_id
apply_if_missing 0039_session_reopen.sql      idx_session_reopens_session
apply_if_missing 0040_invite_groups.sql       idx_staff_invites_open
apply_if_missing 0041_config_version.sql      idx_store_configs_version
apply_if_missing 0042_change_log.sql          idx_change_log_target
apply_if_missing 0043_client_errors.sql       idx_client_errors_day_fp
apply_if_missing 0044_token_rotation.sql      idx_auth_tokens_family
apply_if_missing 0045_cron_indexes.sql        idx_work_sessions_seen_all
apply_if_missing 0046_config_items.sql        idx_store_configs_items_split
apply_if_missing 0047_ledger_seals.sql        idx_ledger_seals_upto
apply_if_missing 0048_config_write_id.sql     idx_store_configs_write_id
apply_if_present 0049_drop_unused_tables.sql handoffs
apply_if_column_present 0050_drop_archive_key.sql sessions archive_key
apply_if_missing 0051_session_audit_no_rewrite.sql trg_session_audit_no_rewrite
apply_if_missing 0052_session_audit_keep_completed.sql trg_session_audit_keep_completed
apply_if_missing 0053_session_completions_completed_at.sql idx_session_completions_completed
apply_if_missing 0054_ai_keys.sql             idx_ai_keys_shop
apply_if_missing 0055_staff_lookup_indexes.sql idx_auth_tokens_staff
apply_if_missing 0056_task_claim.sql clear_task_claim
apply_if_missing 0057_task_handoff.sql clear_task_handoff
apply_if_missing 0058_task_reassign.sql clear_task_reassign
apply_if_missing 0059_task_rework.sql clear_task_rework
apply_if_missing 0060_personal_tasks.sql personal_tasks
apply_if_missing 0061_group_tasks.sql group_tasks
apply_if_missing 0062_routine_breaks.sql idx_checklist_breaks
apply_if_missing 0063_task_options.sql idx_tasks_notify_done
apply_if_missing 0064_routine_carry.sql idx_checklists_carry
apply_if_missing 0065_notices.sql idx_notices_recent
apply_if_missing 0066_task_flow.sql idx_tasks_rework
apply_if_missing 0067_routine_end.sql idx_checklists_end
apply_if_missing 0068_store_closed.sql idx_checklists_closed
apply_if_missing 0069_group_rules.sql idx_group_tasks_rule
apply_if_missing 0070_task_reminders.sql idx_task_reminders_at
apply_if_missing 0071_work_periods.sql idx_personal_tasks_end
apply_if_missing 0072_personal_details.sql idx_personal_tasks_time
apply_if_missing 0073_group_details.sql idx_group_tasks_time
