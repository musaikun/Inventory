// 確かめる前の値（unknown）から項目を読む。JS の x?.k は unknown の上では型の検査を通らないので、ここを通す（TS-001）。
// どちらも getter の無い JSON の値では JS の読み方と同じ。

/** v?.[k] と同じ読み方。null・undefined は undefined、文字・数はその値の項目（'abc' の length など）も読む */
export const getField = (v: unknown, k: string): unknown => (v == null ? undefined : Reflect.get(Object(v), k))

/** 物（null でない object）の項目だけを読む。文字・数・関数は undefined（message・id など、文字の上に無い名前なら v?.[k] と同じ） */
export const objField = (v: unknown, k: string): unknown => (typeof v === 'object' && v !== null ? Reflect.get(v, k) : undefined)

/**
 * v.k と同じ読み方。null・undefined なら JS と同じく投げる。
 * 型を付けるときに落ち方を変えないため（直すのは別の commit・REF-001）
 */
export const dotField = (v: unknown, k: string): unknown => {
  if (v == null) throw new TypeError(`Cannot read properties of ${v === null ? 'null' : 'undefined'} (reading '${k}')`)
  return Reflect.get(Object(v), k)
}

/** (v ?? []).map(…) の前に: null・undefined は []、配列はそのまま、それ以外は JS と同じく投げる（.map が無い） */
export const listOrThrow = (v: unknown): unknown[] => {
  if (v == null) return []
  if (Array.isArray(v)) return v
  throw new TypeError('v.map is not a function')
}
