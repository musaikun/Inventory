// 棚卸の下書き（localStorage の inv_draft_<セッション ID>）の形と読み書き（TS-001 段階3・App の下書き）。
// 端末に置いた文字列は古い版・壊れた値のこともあるので、読んだ値は unknown で受け、今ある検証で絞ってから渡す。
// ここで確かめるのは形だけ（品目ごとに qty があるか・稼働時間が数か）。変更履歴と備考の中身は、
// 受け取る側（useSync の mergeAuditLog・useInventory の mergeNotes）が今までどおり確かめる。

/** 下書きのキーの頭（後ろにセッション ID） */
export const DRAFT_PREFIX = 'inv_draft_'

/** 下書きのキー */
export const draftKey = (sessionId: string): string => DRAFT_PREFIX + sessionId

/** 下書きから戻す1品目。値の中身はまだ確かめていない（applyRemoteUpdate へそのまま渡す） */
export interface DraftItem {
  name: string
  qty: unknown
  unit: unknown
  enteredBy: unknown
  updatedAt: unknown
}

/** 読んだ下書き */
export interface DraftRead {
  /** 稼働時間（ミリ秒）。無い・数でなければ null */
  activeMs: number | null
  /** 変更履歴（mergeAuditLog が確かめる） */
  audit: unknown
  /** 品目の備考（mergeNotes が確かめる） */
  notes: unknown
  items: DraftItem[]
}

/** 書く下書き。notes が無い下書き（取り戻した棚卸）もある */
export interface DraftWrite {
  inv: Record<string, unknown>
  notes?: Record<string, unknown>
  activeMs: number
  audit: unknown[]
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

/** 下書きを書く文字列にする */
export function encodeDraft(d: DraftWrite): string {
  return JSON.stringify(d)
}

/**
 * 下書きの文字列を読む。JSON として読めなければ null。
 * 新しい形 { inv, notes, activeMs, audit } と古い形（品目がそのまま並ぶ在庫）の両方を読む。
 * 品目は「中身が物で qty がある」ものだけを返す（以前の `!entry || typeof entry.qty === 'undefined'` と同じ）。
 */
export function readDraft(raw: string): DraftRead | null {
  let saved: unknown
  try { saved = JSON.parse(raw) } catch { return null }
  if (!isObj(saved)) return { activeMs: null, audit: undefined, notes: undefined, items: [] }
  const inv = saved.inv ?? saved
  const items: DraftItem[] = []
  if (isObj(inv)) {
    for (const [name, entry] of Object.entries(inv)) {
      if (!isObj(entry) || typeof entry.qty === 'undefined') continue
      items.push({ name, qty: entry.qty, unit: entry.unit, enteredBy: entry.enteredBy, updatedAt: entry.updatedAt })
    }
  }
  return {
    activeMs: typeof saved.activeMs === 'number' ? saved.activeMs : null,
    audit: saved.audit,
    notes: saved.notes,
    items,
  }
}
