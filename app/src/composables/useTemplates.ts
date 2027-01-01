// やることのお気に入り（ひな形・User決定 2026-11-05・モック docs/mocks/task-create.html）。
//
// - 店で共有（サーバーが正・migration 0035）。端末には写しを置いて、開いたときすぐ出す
// - 足すのは「やることを作る」を持つ人。直す（名前）・外すのは作った人と管理者
// - 中身は日付を持たない（使うときに追加の画面で日付を選ぶ）
//   kind: 'task' | 'checklist' | 'routine' | 'progress' | 'someday'
//   data: { items?, dueTime?, dueTimes?, repeat?, repeatDays?, assign?, note? }
import { serverIso } from '../utils/clock.js'
import { reactive, computed } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { deviceName, actorId, isMeId } from './useDeviceId.js'
import { isAdmin, can } from './useAuth.js'
import { loadTemplatesFromD1, saveTemplateToD1 } from './useStore.js'
import { isRecord } from './configShape.js'

export const TEMPLATE_NAME_MAX = 60
export const KIND_ICON: Record<string, string> = { task: 'date', checklist: 'clipboard', routine: 'repeat', progress: 'hourglass', someday: 'inbox' }   // 線のアイコンの名前（LineIcon）
export const KIND_LABEL: Record<string, string> = { task: 'タスク', checklist: 'チェック表', routine: '繰り返し', progress: '進行中', someday: '日付なし' }

export interface TemplateItem { id?: string, text: string, [k: string]: unknown }
export interface TemplateData { items?: TemplateItem[], [k: string]: unknown }
/** お気に入り1件。知らない列もそのまま持って、送り返すときに落とさない */
export interface TaskTemplate {
  id: string, kind: string, name: string, data?: TemplateData
  sort?: number, createdAt?: string, deletedAt?: string | null
  createdById?: unknown
  [k: string]: unknown
}

// 端末に残した写し・サーバーの答えは unknown で受ける。id の無いものは落とし、使う列だけ型をそろえる
const _optStr = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
function _item(v: Record<string, unknown>): TemplateItem {
  return { ...v, id: _optStr(v.id), text: v.text == null ? '' : String(v.text) }
}
function _templateData(v: unknown): TemplateData | undefined {
  if (!isRecord(v)) return undefined
  const items: unknown[] | null = Array.isArray(v.items) ? v.items : null
  return items ? { ...v, items: items.filter(isRecord).map(_item) } : { ...v, items: undefined }
}
function _template(x: Record<string, unknown>): TaskTemplate {
  return {
    ...x, id: String(x.id), kind: typeof x.kind === 'string' ? x.kind : '', name: typeof x.name === 'string' ? x.name : '',
    data: _templateData(x.data), sort: typeof x.sort === 'number' ? x.sort : undefined,
    createdAt: _optStr(x.createdAt), deletedAt: x.deletedAt ? String(x.deletedAt) : null,
  }
}
const _templates = (v: unknown): TaskTemplate[] => {
  const list: unknown[] = Array.isArray(v) ? v : []
  return list.filter(isRecord).filter(x => x.id).map(_template)
}

const _data: { list: TaskTemplate[] } = reactive({ list: [] })
function _load(): void {
  try {
    _data.list = _templates(JSON.parse(localStorage.getItem(STORAGE_KEYS.taskTemplates) || 'null'))
  } catch { _data.list = [] }
}
function _persist(): void { try { localStorage.setItem(STORAGE_KEYS.taskTemplates, JSON.stringify(_data.list)) } catch { /* 端末に保存できない・読めないときは諦める */ } }
_load()

export function resetLocalData(): void {
  _data.list = []
  try { localStorage.removeItem(STORAGE_KEYS.taskTemplates) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

const _uid = () => 'tp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
const _now = () => serverIso()

/** 使っているお気に入り（並び順） */
export const templates = computed(() => _data.list.filter(x => !x.deletedAt).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || (a.createdAt || '').localeCompare(b.createdAt || '')))
export const canAddTemplate = computed(() => can('task.create'))
export function canEditTemplate(t: TaskTemplate | null | undefined): boolean { return !!t && (isAdmin.value || isMeId(t.createdById)) }

export async function pullTemplates(): Promise<boolean> {
  const r = await loadTemplatesFromD1()
  if (!isRecord(r) || !r.ok) return false
  _data.list = _templates(r.templates)
  _persist()
  return true
}

/**
 * 業務をまるごと入れたお気に入りか。チェック表（項目の並びだけ）も同じ表に入っている（kind が checklist）。
 * 担当を持つのは、業務から入れたものだけ
 */
export const isFavorite = (t: TaskTemplate): boolean => t.kind !== 'checklist' || isRecord(t.data?.assign)
const _same = (t: TaskTemplate, name: unknown) => t.name === String(name ?? '').trim().slice(0, TEMPLATE_NAME_MAX)
const _repeats = (kind: string) => kind === 'routine' || kind === 'checklist'
/** 同じ名前のお気に入り（二重に入れない）。繰り返しと、1回の業務（今日・進行中・いつか）は分けて探す */
export const findFavorite = (name: unknown, repeats: boolean): TaskTemplate | null => templates.value.find(t => isFavorite(t) && _repeats(t.kind) === repeats && _same(t, name)) ?? null
/** 同じ名前のチェック表 */
export const findSheet = (name: unknown): TaskTemplate | null => templates.value.find(t => !isFavorite(t) && _same(t, name)) ?? null

async function _send(t: TaskTemplate, prev: TaskTemplate | null | undefined): Promise<TaskTemplate> {
  const i = _data.list.findIndex(x => x.id === t.id)
  if (i >= 0) _data.list.splice(i, 1, t); else _data.list.push(t)
  _persist()
  try {
    const r = await saveTemplateToD1(t)
    const saved = isRecord(r) && isRecord(r.template) ? _template(r.template) : null
    if (saved) { const j = _data.list.findIndex(x => x.id === t.id); if (j >= 0) _data.list.splice(j, 1, saved) }
    _persist()
    return saved ?? t
  } catch (e) {
    const j = _data.list.findIndex(x => x.id === t.id)
    if (prev) _data.list.splice(j, 1, prev); else if (j >= 0) _data.list.splice(j, 1)
    _persist()
    throw e
  }
}

/** お気に入りに入れる。同じ名前があれば中身を新しくする */
export function addTemplate(kind: string, name: unknown, data: TemplateData = {}): Promise<TaskTemplate> {
  if (!canAddTemplate.value) return Promise.reject(new Error('お気に入りを足す権限がありません'))
  const n = String(name ?? '').trim().slice(0, TEMPLATE_NAME_MAX)
  if (!n) return Promise.reject(new Error('名前を入れてください'))
  const prev = findFavorite(n, _repeats(kind))
  if (prev && !canEditTemplate(prev)) return Promise.resolve(prev)   // 人が入れた同じものがある（そのまま使う）
  const last = templates.value.reduce((m, t) => Math.max(m, t.sort ?? 0), 0)
  const t: TaskTemplate = {
    ...(prev ?? {}), id: prev?.id ?? _uid(), kind, name: n, data,
    sort: prev?.sort ?? last + 1,
    createdBy: prev?.createdBy ?? (deviceName.value || ''), createdById: prev?.createdById ?? actorId(),
    createdAt: prev?.createdAt ?? _now(), updatedAt: _now(),
  }
  return _send(t, prev)
}
/** チェック表（項目の並びのひな形）を作る・直す（User決定 2026-11-07・別の入り口「チェック表」） */
export function saveChecklistTemplate(id: string | null, name: unknown, items: readonly unknown[] | null | undefined): Promise<TaskTemplate> {
  const prev = id ? _data.list.find(x => x.id === id) : null
  if (prev && !canEditTemplate(prev)) return Promise.reject(new Error('このチェック表を直すのは、作った人と管理者だけです'))
  if (!prev && !canAddTemplate.value) return Promise.reject(new Error('チェック表を作る権限がありません'))
  const n = String(name ?? '').trim().slice(0, TEMPLATE_NAME_MAX)
  if (!n) return Promise.reject(new Error('名前を入れてください'))
  const list = _cleanItems(items)
  if (!list.length) return Promise.reject(new Error('項目を1つ以上入れてください'))
  if (!prev && findSheet(n)) return Promise.reject(new Error('同じ名前のチェック表があります'))
  return _send(_checklistTemplate(prev ?? null, n, list), prev)
}
/** 項目（id を整え、文面の空は落とし、50件まで） */
function _cleanItems(items: readonly unknown[] | null | undefined): { id: string, text: string }[] {
  return (items ?? []).map(v => {
    const x = isRecord(v) ? v : {}
    return { id: typeof x.id === 'string' && /^[\w-]{1,64}$/.test(x.id) ? x.id : 'i_' + Math.random().toString(36).slice(2, 10), text: String(x.text ?? '').trim().slice(0, 100) }
  }).filter(x => x.text).slice(0, 50)
}
/** 保存するチェック表のお気に入り（前のがあれば作った人・並びを引き継ぐ） */
function _checklistTemplate(prev: TaskTemplate | null, name: string, list: { id: string, text: string }[]): TaskTemplate {
  const last = templates.value.reduce((m, t) => Math.max(m, t.sort ?? 0), 0)
  return {
    ...(prev ?? {}), id: prev?.id ?? _uid(), kind: 'checklist', name, data: { ...(prev?.data ?? {}), items: list },
    sort: prev?.sort ?? last + 1,
    createdBy: prev?.createdBy ?? (deviceName.value || ''), createdById: prev?.createdById ?? actorId(),
    createdAt: prev?.createdAt ?? _now(), updatedAt: _now(),
  }
}
/** チェック表（項目のあるひな形。業務から入れたお気に入りは除く） */
export const checklistTemplates = computed(() => templates.value.filter(t => !isFavorite(t) && t.data?.items?.length))
/** 名前を変える（作った人と管理者） */
export function renameTemplate(id: string, name: unknown): Promise<TaskTemplate> {
  const prev = _data.list.find(x => x.id === id), n = String(name ?? '').trim().slice(0, TEMPLATE_NAME_MAX)
  if (!prev || !canEditTemplate(prev)) return Promise.reject(new Error('直せるのは、作った人と管理者だけです'))
  if (!n) return Promise.reject(new Error('名前を入れてください'))
  return _send({ ...prev, name: n, updatedAt: _now() }, prev)
}
export function removeTemplate(id: string): Promise<TaskTemplate> {
  const prev = _data.list.find(x => x.id === id)
  if (!prev || !canEditTemplate(prev)) return Promise.reject(new Error('このお気に入りを外すのは、作った人と管理者だけです'))
  return _send({ ...prev, deletedAt: _now(), updatedAt: _now() }, prev)
}

/** 説明の一行（一覧に出す） */
const REPEAT_LABEL: Record<string, string> = { daily: '毎日', weekly: '曜日', monthly: '毎月' }
/** 項目の数と繰り返し（チェック表・定期だけ） */
function _repeatParts(kind: TaskTemplate['kind'], d: TemplateData): string[] {
  const parts: string[] = []
  const repeat = typeof d.repeat === 'string' ? d.repeat : ''
  if (kind === 'checklist') parts.push(`${(d.items ?? []).length}項目`)
  if ((kind === 'checklist' || kind === 'routine') && repeat && repeat !== 'none') parts.push(REPEAT_LABEL[repeat] || '')
  if (kind === 'checklist' && (!repeat || repeat === 'none')) parts.push('1回')
  return parts
}
export function templateSummary(t: TaskTemplate): string {
  const d: TemplateData = t.data ?? {}
  const parts: string[] = []
  parts.push(..._repeatParts(t.kind, d))
  const dueTimes: unknown[] = Array.isArray(d.dueTimes) ? d.dueTimes : []
  if (dueTimes.length) parts.push(dueTimes.join('・'))
  if (d.dueTime) parts.push(String(d.dueTime))
  const assign = isRecord(d.assign) ? d.assign : null
  if (assign?.mode === 'person') parts.push(typeof assign.name === 'string' && assign.name ? assign.name : '担当あり')
  return [KIND_LABEL[t.kind], ...parts].filter(Boolean).join(' ・ ')
}
