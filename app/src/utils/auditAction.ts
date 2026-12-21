/**
 * 変更履歴（auditLog）の操作の呼び名と色。
 * 詳細画面・共有の閲覧画面・メンバーの履歴で同じ言葉と色にする（写しを持たない）。
 * 品目ごとの履歴（ItemHistoryModal）は「あとで数える」など言い方が違うので別に持つ。
 */
const LABELS: Record<string, string> = {
  new: '新規', add: '追加', overwrite: '上書き', remove: '削除',
  flag_recount: 'フラグ', unflag_recount: 'フラグ解除',
  order_set: '発注', order_clear: '発注取消',
}

export function auditActionLabel(action: string): string {
  return LABELS[action] ?? action
}

const CLASSES: Record<string, string> = { remove: 'act-remove', new: 'act-new', add: 'act-add', overwrite: 'act-over' }

export function auditActionClass(action: string): string {
  return CLASSES[action] ?? 'act-flag'
}
