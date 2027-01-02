// D1 の行の型: 自分のみ（personal_tasks）と全員完了（group_tasks）。ほかの表は d1Rows.ts
import type { DetailCols } from './ownDetails.js'
/** 個人用業務（0060）。共有タスクや店舗の履歴には含めない。 */
export interface PersonalTaskRow extends DetailCols {   // 時刻・メモ・サブタスクは 0072・0073
  shop_code:string
  actor_id:string
  id:string
  body:string
  start_day:string
  frequency:import('../../shared/monthRules.js').Frequency
  completed_json:string
  end_day:string|null   // 0071
  ticks_json:string|null   // 0072
  updated_at:string
}

export interface GroupTaskRow extends DetailCols {   // 0073
  id:string
  actor_id:string
  body:string
  due_day:string
  start_day:string|null   // 0071
  done_at:string|null
  revision:number
  rule_id:string|null
  ticks_json:string|null   // その人が済ませたサブタスク
}
