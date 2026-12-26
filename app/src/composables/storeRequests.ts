// 店舗データの API のうち、保存の列（useStore の未送信の再送）を通さずにその場で送る・読むもの（REF-001 で useStore から移した）。
// 読むものは読めなければ null。応答の中身は unknown のまま呼び出し側へ渡す（形を確かめるのは使う側）。
// useStore から今までどおり出す。
import { HTTP_BASE as BASE, apiFetch as _api } from '../utils/api.js'
import { readStoreInfo, readExportPage, readLatestSeal } from '../utils/storeShape.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { shopCode, activeRoom, isValidShopCode } from './storeShopCode.js'

// ── 店舗コード 確認・読み込み ──────────────────────────────────────────────────
export async function loadStore(code: string): Promise<unknown> {
  const store = await _api(`/store/${code}`)
  const info = readStoreInfo(store)
  // 返事に店舗コードが無い（途中のエラーページなど）ときは、保存している店舗コードを書き換えない
  if (!isValidShopCode(info.shopCode)) throw new Error('店舗の情報を読み取れませんでした')
  shopCode.value  = info.shopCode
  activeRoom.value = info.activeRoom
  localStorage.setItem(STORAGE_KEYS.shopCode, info.shopCode)
  return store
}

// ── 品目リスト・棚卸データ・棚卸履歴 ────────────────────────────────────────────
export async function loadConfigFromD1(): Promise<unknown> {
  if (!shopCode.value) return null
  return _api(`/store/${shopCode.value}/config`).catch(() => null)
}

export async function loadInventoryFromD1(): Promise<unknown> {
  if (!shopCode.value) return null
  return _api(`/store/${shopCode.value}/inventory`).catch(() => null)
}

export async function loadHistoryFromD1(): Promise<unknown> {
  if (!shopCode.value) return null
  return _api(`/store/${shopCode.value}/history`).catch(() => null)
}

// ── 過去棚卸の取込（IMPORT-001）────────────────────────────────────────────────
//
// 未送信キュー（_save）へは載せない。取込は「サーバーに入ったことを確認してから
// 完了と表示する」契約なので、成功／失敗をそのまま呼び出し側へ返す。
// 端末にだけ入った状態を「取り込めた」と見せないため。

/** 1日ぶんを取り込む。原子的・冪等（同じ batchId + date の再送で増えない）。 */
export async function importPastSessionToD1(importBatchId: string, payload: unknown): Promise<unknown> {
  if (!shopCode.value || !BASE) throw new Error('店舗が未設定です')
  return _api(`/store/${shopCode.value}/imports/${encodeURIComponent(importBatchId)}/sessions`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/** 取込バッチをまとめて取り消す。戻り値の removed が実際にサーバーで消えた件数。 */
export async function cancelPastImportOnD1(importBatchId: string): Promise<unknown> {
  if (!shopCode.value || !BASE) throw new Error('店舗が未設定です')
  return _api(`/store/${shopCode.value}/imports/${encodeURIComponent(importBatchId)}`, { method: 'DELETE' })
}

export async function deleteSnapshotFromD1(key: string): Promise<unknown> {
  if (!shopCode.value || !BASE) return
  // key は sessionId（現行）または legacy の日付キー
  return _api(`/store/${shopCode.value}/history/${encodeURIComponent(key)}`, { method: 'DELETE' })
    .catch((e: unknown) => console.warn('[store] snapshot削除失敗:', e instanceof Error ? e.message : undefined))
}

// ── 発注・入出庫・カレンダーのやること ─────────────────────────────────────────
export async function loadOrdersFromD1(sinceDays: number | null = null): Promise<unknown> {
  if (!shopCode.value) return null
  const q = sinceDays ? `?sinceDays=${sinceDays}` : ''
  return _api(`/store/${shopCode.value}/orders${q}`).catch(() => null)
}

export async function loadMovementsFromD1(sinceDays: number | null = null): Promise<unknown> {
  if (!shopCode.value) return null
  const q = sinceDays ? `?sinceDays=${sinceDays}` : ''
  return _api(`/store/${shopCode.value}/movements${q}`).catch(() => null)
}

export async function loadTasksFromD1(sinceDays: number | null = null): Promise<unknown> {
  if (!shopCode.value) return null
  const q = sinceDays ? `?sinceDays=${sinceDays}` : ''
  return _api(`/store/${shopCode.value}/tasks${q}`).catch(() => null)
}

/** 「全員」のやることに自分の印（段 2-4）。印はサーバーで合流させるので、保存の列を通さずその場で送る */
export async function markTaskInD1(id: string, done: unknown, by: unknown, byId: unknown): Promise<unknown> {
  if (!shopCode.value) return null
  return _api(`/store/${shopCode.value}/tasks/${encodeURIComponent(id)}/mark`, {
    method: 'POST', body: JSON.stringify({ done: !!done, by, byId }),
  })
}

// ── チェック表（2026-10-19）。表を作る・直すのは管理者で、その場で送る（保存の列は通さない）──────────────
export async function loadChecklistsFromD1(sinceDays: number | null = null): Promise<unknown> {
  if (!shopCode.value) return null
  const q = sinceDays ? `?sinceDays=${sinceDays}` : ''
  return _api(`/store/${shopCode.value}/checklists${q}`).catch(() => null)
}
export async function saveChecklistToD1(cl: unknown): Promise<unknown> {
  if (!shopCode.value) throw new Error('店舗にログインしていません')
  return _api(`/store/${shopCode.value}/checklists`, { method: 'POST', body: JSON.stringify(cl) })
}
/** 店の休業日（migration 0068・管理者） */
export async function saveClosedToD1(closed: unknown): Promise<unknown> {
  if (!shopCode.value) throw new Error('店舗にログインしていません')
  return _api(`/store/${shopCode.value}/checklists/closed`, { method: 'POST', body: JSON.stringify(closed) })
}
/** やることのお気に入り（ひな形・migration 0035・2026-11-05） */
export async function loadTemplatesFromD1(): Promise<unknown> {
  if (!shopCode.value) return null
  return _api(`/store/${shopCode.value}/templates`).catch(() => null)
}
export async function saveTemplateToD1(t: unknown): Promise<unknown> {
  if (!shopCode.value) throw new Error('店舗にログインしていません')
  return _api(`/store/${shopCode.value}/templates`, { method: 'POST', body: JSON.stringify(t) })
}
/** 項目に✓・「今日はなし」・外す（state null）。印はサーバーで合流させる */
export async function markChecklistInD1(id: string, date: string, body: unknown): Promise<unknown> {
  if (!shopCode.value) throw new Error('店舗にログインしていません')
  return _api(`/store/${shopCode.value}/checklists/${encodeURIComponent(id)}/runs/${date}/mark`, { method: 'POST', body: JSON.stringify(body) })
}

/** 変更の記録（AUDIT-001）。target: task | config | checklist | staff、ids は ID（品目は ID と名前）。marks: false はチェック1つごとの記録を除く（古いサーバーは無視する）。新しい順 */
export async function loadChangesFromD1({ target = '', ids = [], before = 0, limit = 50, marks = true }: {
  target?: string, ids?: unknown[], before?: number, limit?: number, marks?: boolean,
} = {}): Promise<unknown> {
  if (!shopCode.value) return null
  const q = new URLSearchParams()
  if (target) q.set('target', target)
  const list = ids.filter(Boolean)
  if (list.length) q.set('id', list.join(','))
  if (before) q.set('before', String(before))
  if (!marks) q.set('marks', '0')
  q.set('limit', String(limit))
  return _api(`/store/${shopCode.value}/changes?${q}`).catch(() => null)
}

/**
 * 記録を書き出すために、サーバーから期間で全部読む（RET-001・復元）。
 * kind: 'tasks' | 'checklists' | 'changes'。1回 1000行ずつ、続き（next）が無くなるまで読む。
 * 読めなければ投げる（途中までのファイルを作らない）。
 */
export async function loadExportFromD1(kind: string, { from = '', to = '' }: { from?: string, to?: string } = {}, maxPages = 200): Promise<unknown[]> {
  if (!shopCode.value) throw new Error('店舗にログインしていません')
  const rows: unknown[] = []
  let next = ''
  for (let i = 0; i < maxPages; i++) {
    const q = new URLSearchParams({ kind })
    if (from) q.set('from', from)
    if (to) q.set('to', to)
    if (next) q.set('next', next)
    const page = readExportPage(await _api(`/store/${shopCode.value}/export?${q}`))
    if (!page) throw new Error('記録を読めませんでした')
    rows.push(...page.rows)
    if (!page.next) return rows
    next = page.next
  }
  throw new Error('記録が多すぎます。期間を短くしてください')
}

/** 最新の記録の封（REC-001）。書き出したファイルに指紋として残す。読めなければ null */
export async function loadLatestSealFromD1(): Promise<unknown> {
  if (!shopCode.value) return null
  return readLatestSeal(await _api(`/store/${shopCode.value}/ledger`).catch(() => null))
}

/** 進行中のやることの経過（2026-10-23）。足していくだけなので、その場で送る */
export async function loadTaskNotesFromD1(id: string): Promise<unknown> {
  if (!shopCode.value) return null
  return _api(`/store/${shopCode.value}/tasks/${encodeURIComponent(id)}/notes`).catch(() => null)
}
export async function addTaskNoteToD1(id: string, body: unknown): Promise<unknown> {
  if (!shopCode.value) throw new Error('店舗にログインしていません')
  return _api(`/store/${shopCode.value}/tasks/${encodeURIComponent(id)}/notes`, { method: 'POST', body: JSON.stringify(body) })
}

// ── アクティブルーム ──────────────────────────────────────────────────────────
export async function updateActiveRoomInD1(roomCode: string | null | undefined): Promise<unknown> {
  if (!shopCode.value || !BASE) return
  activeRoom.value = roomCode ?? null
  return _api(`/store/${shopCode.value}/room`, { method: 'PUT', body: JSON.stringify({ roomCode: roomCode ?? null }) })
    .catch((e: unknown) => console.warn('[store] activeRoom更新失敗:', e instanceof Error ? e.message : undefined))
}
