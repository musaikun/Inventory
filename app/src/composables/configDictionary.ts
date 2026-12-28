// 品目を呼ぶ言葉の辞書: 自動で覚えた呼び名（1対1・品目リストから消えた品目の分は外す）と、
// マスター辞書（キーワード → 品目の1対多・永続）。どちらも品目リストとは別に端末に置く（REF-001 で useConfig から移した）。
// 端末から読んだ中身は、まだ形を確かめていない（object なら写す。移す前と同じ）。
import { reactive } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

const ALIASES_KEY = STORAGE_KEYS.aliases
const MASTER_KEY  = STORAGE_KEYS.master

// 自動学習エイリアス（別ストレージ）
export const learnedAliases = reactive<Record<string, string>>({})

// マスター辞書: { keyword: canonical[] }（1対多・永続）
export const masterDict = reactive<Record<string, string[]>>({})

// ── 自動学習エイリアス ────────────────────────────────────────────────────────
export function loadAliases(): void {
  try {
    const raw = localStorage.getItem(ALIASES_KEY)
    if (!raw) return
    const saved: unknown = JSON.parse(raw)
    if (saved && typeof saved === 'object') Object.assign(learnedAliases, saved)
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

function _saveAliases(): void {
  try {
    localStorage.setItem(ALIASES_KEY, JSON.stringify({ ...learnedAliases }))
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

/** 品目リストに無い品目を指す呼び名を外す */
export function validateLearnedAliases(newOrder: string[]): void {
  const orderSet = new Set(newOrder)
  for (const alias of Object.keys(learnedAliases)) {
    const target = learnedAliases[alias]
    if (target === undefined || !orderSet.has(target)) delete learnedAliases[alias]
  }
  _saveAliases()
}

// ── マスター辞書 ロード / セーブ ─────────────────────────────────────────────
export function loadMaster(): void {
  try {
    const raw = localStorage.getItem(MASTER_KEY)
    if (!raw) return
    const saved: unknown = JSON.parse(raw)
    if (saved && typeof saved === 'object') Object.assign(masterDict, saved)
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

// キーワードの品目の一覧（無ければ作る）。作った後に辞書から読み直して、reactive の配列に書く
function _listOf(keyword: string): string[] {
  if (!masterDict[keyword]) masterDict[keyword] = []
  return masterDict[keyword] ?? []
}

function _saveMaster(): void {
  try {
    localStorage.setItem(MASTER_KEY, JSON.stringify({ ...masterDict }))
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

/** アカウント切替: メモリの辞書を空にする（端末の保存は呼び出し側が消す） */
export function clearDictionaries(): void {
  for (const k of Object.keys(learnedAliases)) delete learnedAliases[k]
  for (const k of Object.keys(masterDict))     delete masterDict[k]
}

/** 品目選択時にサイレント自動登録（learnedAliases + masterDict の両方に書く）*/
export function registerAlias(searchTerm: string, canonical: string): void {
  if (!searchTerm || !canonical) return
  const term = searchTerm.trim()
  if (!term || term === canonical) return

  // learnedAliases: 1対1・CSV差替で無効分削除
  if (learnedAliases[term] !== canonical) {
    learnedAliases[term] = canonical
    _saveAliases()
  }

  // masterDict: 1対多・永続
  const list = _listOf(term)
  if (!list.includes(canonical)) {
    list.push(canonical)
    _saveMaster()
  }
}
