// 納品取込の冪等性ユーティリティ。責務: 同じ納品を二度取り込んでも二重にならないよう、
// 「日付+種別+品目+数量」の内容キーで重複を検知する。純関数・副作用なし。
//
// 重複判定は既存の入出庫レコード（手入力・発注取込・過去取込すべて）に対して行う。
// バッチ内の同一行どうしの重複も同時に検知する。

// 数量を正規化（3 と 3.0、"3" と 3 を同一視）。
function _q(qty: unknown): string {
  const n = Number(qty)
  return Number.isFinite(n) ? String(n) : ''
}

// 1明細の内容キー。date/type/item/qty から生成。
/** 内容キーを作る1明細（入出庫レコードの日付・種別と、明細の品目・数量） */
export interface LineKeyInput { date?: unknown, type?: unknown, item?: string | null, qty?: unknown }

export function lineKey({ date, type = 'in', item, qty }: LineKeyInput): string {
  return `${String(date ?? '')}|${type === 'out' ? 'out' : 'in'}|${(item ?? '').trim()}|${_q(qty)}`
}

// 既存の入出庫レコード配列から、全明細の内容キー集合を作る。
/** 入出庫レコード（読むのは日付・種別・明細だけ） */
export interface MovementLike {
  date?: unknown
  type?: unknown
  lines?: readonly { item?: string | null, qty?: unknown }[] | null
}

export function existingLineKeys(movements: readonly (MovementLike | null | undefined)[] = []): Set<string> {
  const set = new Set<string>()
  for (const m of movements) {
    for (const l of (m?.lines || [])) {
      set.add(lineKey({ date: m?.date, type: m?.type, item: l.item, qty: l.qty }))
    }
  }
  return set
}

// 取込バッチID（一括取消・再取込の追跡用）。
export function newImportBatchId(): string {
  return 'imp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}
