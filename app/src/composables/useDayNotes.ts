import { reactive } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { isRecord } from './configShape.js'

// 日別メモ。端末保存（localStorage）。形: { 'YYYY-MM-DD': { text, tags:[] } }
// 以前の「学習から除外（excluded）」はやめた（User決定 2026-11-11・D-041）。古い値は読んでも使わない
const KEY = STORAGE_KEYS.dayNotes
// 中身は端末に残った値をそのまま持つ（読むところで絞る）
const _data = reactive<{ notes: Record<string, unknown> }>({ notes: {} })

function _load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) { const p: unknown = JSON.parse(raw); if (isRecord(p)) _data.notes = p }
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}
function _persist() {
  try { localStorage.setItem(KEY, JSON.stringify(_data.notes)) } catch { /* 端末に保存できない・読めないときは諦める */ }
}
_load()

// アカウント切替時のローカル全消去
export function resetLocalData() {
  _data.notes = {}
  try { localStorage.removeItem(KEY) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

export function useDayNotes() {
  function getNote(date: string): unknown { return _data.notes[date] || null }
  function hasNote(date: string): boolean {
    const n = _data.notes[date]
    if (!isRecord(n)) return false
    const tags = n['tags']
    return !!(n['text'] || (tags && (Array.isArray(tags) || typeof tags === 'string') && tags.length))
  }
  function noteDates(): string[] { return Object.keys(_data.notes).filter(hasNote) }

  function setNote(date: string, { text = '', tags = [] }: { text?: unknown, tags?: unknown } = {}): void {
    if (!date) return
    const t  = String(text || '').trim().slice(0, 500)
    const tg = Array.isArray(tags) ? [...new Set(tags.filter(Boolean))] : []
    if (!t && tg.length === 0) delete _data.notes[date]
    else _data.notes[date] = { text: t, tags: tg }
    _persist()
  }

  return { getNote, hasNote, setNote, noteDates }
}
