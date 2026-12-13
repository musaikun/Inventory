// D1 の表の行の型（User 決定 2026-12-13・ts-migration-plan.md §4 の 2c）。
// 自分たちの migration（worker/migrations/）で作った表の行は、ここで列の型を宣言して `.first<Row>()`・`.all<Row>()` で受ける。
// 列は CREATE と ALTER のとおり: NOT NULL の列は値の型、NULL になりうる列は `| null`。
// *_json の列は文字のまま持つ（解いた中身は unknown で受けて絞る）。SELECT で一部の列だけ読むときは Pick<Row, …> にする

/** tasks（0020・0023・0024・0026・0027・0028・0029・0031・0033・0036） */
export interface TaskRow {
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
}
