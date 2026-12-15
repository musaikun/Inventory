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

/** JS の a < b と同じ（JSON の値の範囲）。物・配列は文字に、真偽・null・undefined は数にしてから比べる。両方が文字なら文字の順 */
export const lessThan = (a: unknown, b: unknown): boolean => {
  const prim = (v: unknown): string | number => (typeof v === 'string' || typeof v === 'number' ? v : typeof v === 'object' && v !== null ? String(v) : Number(v))
  const pa = prim(a), pb = prim(b)
  if (typeof pa === 'string' && typeof pb === 'string') return pa < pb
  return Number(pa) < Number(pb)
}

/** JS の { ...v } と同じ（自分の列挙できる項目を写す。null・undefined は {}・文字は1字ずつ）。__proto__ も自分の項目として写す */
export const spreadOf = (v: unknown): Record<string, unknown> => Object.fromEntries(Object.entries(Object(v ?? {})))

/** Object.entries(v) と同じ（null・undefined は投げる）。値は unknown */
export const entriesOf = (v: unknown): [string, unknown][] => {
  if (v == null) throw new TypeError('Cannot convert undefined or null to object')
  return Object.entries(Object(v))
}

/** v.k = x と同じ（モジュールは strict mode）。物・配列なら書く。null・undefined・文字・数などは JS と同じく投げる */
export const setField = (v: unknown, k: string, x: unknown): void => {
  if ((typeof v !== 'object' && typeof v !== 'function') || v === null) {
    throw new TypeError(`Cannot set properties of ${v === null ? 'null' : typeof v} (setting '${k}')`)
  }
  Reflect.set(v, k, x)
}

/** v.k で読む前の受け口: null・undefined は JS と同じく投げる。ほかは物にして返す（文字・数は包む。読める項目は同じ） */
export const objectOrThrow = (v: unknown, k: string): object => {
  if (v == null) throw new TypeError(`Cannot read properties of ${v === null ? 'null' : 'undefined'} (reading '${k}')`)
  return Object(v)
}
