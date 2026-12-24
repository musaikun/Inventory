// 「この変更を戻す」（復元・RET-001 の前の段）。変更の記録の「前」の値へ戻す計画を作る（画面と保存はしない）。
//
// 安全側の決まり:
//   - 戻すのは値が1つのもの（品目の単位・単価・分類・商品コード・発注の単位・発注点・補充の目安・非表示、
//     業務の文面・日付・時刻・終わり・種類・メモ）と、消した業務（戻すだけ）
//   - 今の値が記録の「後」と同じ項目だけ戻す。あとで別の変更が入った項目は戻さない（上書きして消さない）
//   - 記録で切られた長い値（300文字を超えた）は、元の値が分からないので戻さない
//   - 品目を足した・消した、まとめて変えた（取込など）、チェック表・スタッフは戻さない
//     （消した品目は取込の「消した品目を戻す」、チェック表・スタッフはそれぞれの画面で）

import { isRecord } from '../composables/configShape.js'
import type { ChangeRow } from './changeWords.js'

export type UndoPlan =
  | { kind: 'config'; name: string; fields: Record<string, unknown>; hidden?: boolean; skipped: string[] }
  | { kind: 'task'; id: unknown; fields: Record<string, unknown>; skipped: string[] }
  | { kind: 'taskRestore'; id: unknown }

const MAX_VAL = 300   // worker/src/changeLog.js と同じ
export const CONFIG_UNDO_FIELDS: readonly string[] = ['units', 'prices', 'categories', 'codes', 'lotSizes', 'reorderPoints', 'replenishTargets']
export const TASK_UNDO_FIELDS: readonly string[] = ['text', 'date', 'dueTime', 'endTime', 'timeMode', 'category', 'note']

/** 記録で切られた値か（_cut は 300文字で切って … を付ける） */
export const isCutValue = (v: unknown): boolean => typeof v === 'string' && v.length === MAX_VAL + 1 && v.endsWith('…')
const _norm = (v: unknown): unknown => (v === undefined || v === null || v === '' ? null : typeof v === 'number' ? String(v) : v)
const _same = (a: unknown, b: unknown): boolean => JSON.stringify(_norm(a)) === JSON.stringify(_norm(b))

/** 記録の品目（ID か名前）→ 今の品目名。無ければ '' */
export function itemNameOf(targetId: unknown, cfg: object | null | undefined): string {
  const config = isRecord(cfg) ? cfg : null
  const id = String(targetId ?? '')
  if (!id || id === '*') return ''
  const order: readonly unknown[] = Array.isArray(config?.order) ? config.order : []
  if (id.startsWith('it_')) {
    const ids = config?.itemIds
    for (const [name, v] of Object.entries(isRecord(ids) ? ids : {})) if (v === id && order.includes(name)) return name
    return ''
  }
  return order.includes(id) ? id : ''
}

/**
 * 戻す計画。戻せるものが無ければ null
 * row は変更の記録の1件（{ target, id, action, changes }）、cur は今の値
 */
export function undoPlan(
  row: ChangeRow | null | undefined,
  cur: { config?: object | null; task?: Record<string, unknown> | null } = {},
): UndoPlan | null {
  const ch = isRecord(row?.changes) ? row.changes : {}
  if (row?.target === 'config' && row.action === 'edit') {
    const config: Record<string, unknown> = isRecord(cur.config) ? cur.config : {}
    const name = itemNameOf(row.id, config)
    if (!name) return null
    const fields: Record<string, unknown> = {}, skipped: string[] = []
    let hidden: boolean | undefined
    for (const [k, pair] of Object.entries(ch)) {
      if (!Array.isArray(pair) || k === 'name' || k.startsWith('_')) continue
      const [before, after] = pair
      if (k === 'hidden') {
        const now = Array.isArray(config.hiddenItems) && config.hiddenItems.includes(name)
        if (now === !!after) hidden = !!before; else skipped.push(k)
        continue
      }
      if (!CONFIG_UNDO_FIELDS.includes(k) || isCutValue(before) || isCutValue(after)) { skipped.push(k); continue }
      const table = config[k]
      if (_same(isRecord(table) ? table[name] : undefined, after)) fields[k] = before ?? null; else skipped.push(k)
    }
    if (!Object.keys(fields).length && hidden === undefined) return null
    return { kind: 'config', name, fields, ...(hidden !== undefined ? { hidden } : {}), skipped }
  }
  if (row?.target === 'task') {
    const t = cur.task
    if (!t) return null
    if (row.action === 'delete') return t.deletedAt ? { kind: 'taskRestore', id: t.id } : null
    if (row.action !== 'edit' || t.deletedAt) return null
    const fields: Record<string, unknown> = {}, skipped: string[] = []
    for (const [k, pair] of Object.entries(ch)) {
      if (!Array.isArray(pair) || k.startsWith('_')) continue
      const [before, after] = pair
      if (!TASK_UNDO_FIELDS.includes(k) || isCutValue(before) || isCutValue(after)) { skipped.push(k); continue }
      if (k === 'text' && !before) { skipped.push(k); continue }
      if (_same(t[k], after)) fields[k] = before ?? null; else skipped.push(k)
    }
    return Object.keys(fields).length ? { kind: 'task', id: t.id, fields, skipped } : null
  }
  return null
}
