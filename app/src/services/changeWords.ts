// 変更の記録（AUDIT-001）を画面の言葉にする
import { isRecord } from '../composables/configShape.js'
import { validBreaks } from '../../../shared/routineBreaks.js'

/** 変更の記録の1件（AUDIT-001）。changes は 項目 → [前, 後] */
export interface ChangeRow { target?: unknown; id?: unknown; action?: unknown; changes?: unknown; at?: unknown }

const FIELD: Record<string, string> = {
  text: '文面', date: '日付', dueTime: '時刻', endTime: '終わり', timeMode: '時刻の意味', notifyDone: '完了通知', category: '種類', visibility: '見える人', progress: '進み',
  waitNote: '待ち', deadline: '期限', note: 'メモ', assign: '担当', assigneeName: '担当の人', steps: '手順', mark: 'チェック', doneAt: '済み',
  name: '名前', units: '単位', prices: '単価', categories: '分類', codes: '商品コード', lotSizes: '発注の単位', packs: '包装',
  reorderPoints: '発注点', replenishTargets: '補充の目安', tagsA: '並べ方1', tagsB: '並べ方2', tagsR: '導線', images: '写真', hidden: '非表示',
  items: '項目', repeat: '繰り返し', repeatDays: '曜日・日', startDate: '始める日', dueTimes: '時刻', paused: '一時停止', breaks: 'お休み', carryFrom: '持ち越し', endDate: '終了日', allowSkip: 'スキップの許可', onClosed: '休業日にも出す', closed: '休業日',
  status: '状態', role: '役割', groups: 'できること', created: '足した品目', removed: '消した品目',
  type: '種別', count: '品目数', lines: '明細', reason: '理由', scopes: '許可',
}
const ACTION: Record<string, string> = {
  create: '作った', edit: '直した', done: '済みにした', undo: '済みを取り消した', delete: '消した', restore: '戻した', mark: 'チェックした',
  bulk: 'まとめて変えた', complete: '完了した', replace: '取込で上書きした', cancel: '取り消した', reopen: '再開した', purge: '消した', approve: '承認した', reject: '断った', stop: '止めた', resume: '再開した', role: '役割を変えた', grants: 'できることを変えた', scopes: '許可を変えた',
}
const TARGET: Record<string, string> = { task: '業務', config: '品目・設定', checklist: 'チェック表', staff: 'スタッフ', session: '棚卸・発注', movement: '入出庫', order: '発注', import: '取込', ai_key: 'AI とつなぐ' }
const STATUS: Record<string, string> = { active: '使える', stopped: '停止中', pending: '承認待ち', rejected: '断った', deleted: '削除' }
const MARK: Record<string, string> = { done: '済み', skip: '飛ばした' }
const KIND: Record<string, string> = { stock: '棚卸', order: '発注', in: '入庫', out: '出庫' }
const SCOPE: Record<string, string> = { read: '読む', money: '金額も読む', 'tasks.add': '業務を足す', 'tasks.edit': '業務を直す', 'items.add': '品目を足す', 'stock.in': '入庫を記録する', 'items.image': '品目の画像を付ける' }
const ROLE: Record<string, string> = { admin: '管理者', employee: '社員', arbeit: 'アルバイト', owner: 'オーナー' }

export const actionWord = (a: unknown): string => ACTION[String(a)] ?? String(a)
export const targetWord = (t: unknown): string => TARGET[String(t)] ?? String(t)
const _changes = (row: ChangeRow | null | undefined): Record<string, unknown> => (isRecord(row?.changes) ? row.changes : {})

const _md = (d: string): string => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
/** 項目ごとの値の言葉（言葉の表があるもの） */
const WORDS: Record<string, Record<string, string>> = { timeMode: { by: 'までに', from: 'から' }, status: STATUS, role: ROLE, mark: MARK, type: KIND }
function _breaksVal(v: unknown): string {
  let list: unknown = v
  try { if (typeof v === 'string') list = JSON.parse(v) } catch { return '…' }   // 長い記録は途中で切れている
  return validBreaks(list) ? list.map(([a, b]) => (a === b ? _md(a) : `${_md(a)}〜${_md(b)}`)).join('、') || 'なし' : '…'
}
function _val(k: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return 'なし'
  if (typeof v === 'boolean') return v ? 'あり' : 'なし'
  const words = Object.hasOwn(WORDS, k) ? WORDS[k] : undefined
  if (words) return words[String(v)] ?? String(v)
  if (k === 'scopes' && Array.isArray(v)) return v.map(x => SCOPE[String(x)] ?? x).join('、') || 'なし'
  if (k === 'prices') return `¥${Number(v).toLocaleString('ja-JP')}`
  if (k === 'breaks') return _breaksVal(v)
  if (Array.isArray(v)) return v.join('、') || 'なし'
  if (typeof v === 'object') return '…'
  return String(v)
}

const FLOW: Record<string, string> = { start: '作業を開始しました', return: '担当を返しました', close: '対応不要で終了しました', revive: '終了を取り消しました', ackReopen: '戻された理由を確認しました' }
/** 1件の記録の中身の行（例「単価 ¥100 → ¥120」）。名前そのもの・内部の項目は出さない */
const REWORK: Record<string, string> = {
  requestRework: '再対応を依頼しました', withdrawRework: '再対応の依頼を取り消しました', reopen: '未完了に戻しました',
  declineRework: '再対応は不要と回答しました', escalateRework: '管理者に確認を依頼しました', adminReopen: '管理者が未完了に戻しました',
  settleRework: '管理者が完了のまま依頼を終えました',
}
const ASSIGNMENT: Record<string, string> = {
  force:'管理者が担当を変更しました', ack:'担当変更を確認しました',
  claim:'業務を引き受けました', release:'引き受けを取り消しました', offer:'引き継ぎを依頼しました',
  accept:'引き継ぎを承諾しました', decline:'引き継ぎを辞退しました', cancel:'依頼を取り消しました', dismiss:'辞退を確認しました',
}
const _word = (table: Record<string, string>, k: unknown): string[] => {
  const key = String(k ?? '')
  return Object.hasOwn(table, key) ? [table[key] ?? ''] : []
}
/** 再対応・作業の流れ・担当の操作の行（項目の変更より先に出す） */
function _opLines(c: Record<string, unknown>): string[] {
  return [
    ..._word(REWORK, c._rework), ..._word(FLOW, c._flow),
    ...(c._rework === 'redone' ? ['再完了しました'] : []),
    ...(typeof c._assignment === 'string' ? _word(ASSIGNMENT, c._assignment) : []),
    ...(typeof c._at === 'string' ? [`${changeWhen(c._at)} に操作（後から届いた記録）`] : []),
  ]
}
/** 1つの項目の変更の行（出さないなら null） */
function _fieldLine(k: string, pair: unknown, action: unknown): string | null {
  if (k.startsWith('_') || k === 'digest' || !Array.isArray(pair)) return null   // 指紋（REC-001）は書き出しで見る
  const [a, b] = pair
  const label = FIELD[k] ?? k
  if (k === 'name' && (a === b || action === 'create' || action === 'delete')) return null
  if (k === 'groups' || (action !== 'bulk' && a === null && b === null)) return label
  if (action === 'bulk') return `${label} ${b}`
  return `${label} ${_val(k, a)} → ${_val(k, b)}`
}
export function changeLines(row: ChangeRow | null | undefined): string[] {
  const c = _changes(row)
  const out = _opLines(c)
  for (const [k, pair] of Object.entries(c)) {
    const line = _fieldLine(k, pair, row?.action)
    if (line !== null) out.push(line)
  }
  return out
}

const _after = (v: unknown): unknown => (Array.isArray(v) ? (v[1] ?? v[0]) : null)
/** 棚卸・発注・入出庫の名前（種類と日付） */
function _recordName(target: unknown, c: Record<string, unknown>): string {
  const t: unknown = target === 'order' ? 'order' : _after(c.type), d: unknown = _after(c.date)
  return [KIND[String(t)] ?? '', d ?? ''].filter(Boolean).join(' ')
}
/** 何の記録か（一覧で出す名前） */
export function changeName(row: ChangeRow | null | undefined): string {
  const c = _changes(row)
  if (row?.action === 'mark' && typeof c._item === 'string' && c._item) return `${c._name ?? ''}・${c._item}`
  if (typeof c._name === 'string') return c._name
  if (row?.target === 'session' || row?.target === 'movement' || row?.target === 'order') return _recordName(row.target, c)
  const n = c.name ?? c.text
  if (Array.isArray(n)) return String(n[1] ?? n[0] ?? '')
  return row?.id === '*' ? '設定' : ''
}

/** いつ（M/D HH:MM・端末の時間帯） */
export function changeWhen(at: unknown): string {
  const d = new Date(typeof at === 'number' || at instanceof Date ? at : String(at))
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`
}
