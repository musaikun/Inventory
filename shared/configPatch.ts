// 設定（品目・並べ方・発注点・単価など）の「変えたところだけ」（SYNC-1b・D-053・User決定 2026-12-03）。
// 端末（app）とサーバー（worker）が同じこのファイルを読む（端末が差分を作り、サーバーが今の設定に重ねる）。
//
// 以前は端末が設定を丸ごと送り、サーバーはそのまま置き換えた。古い設定を持つ端末が保存すると、
// その間に他の人が変えたところ（発注点・並べ方など）が黙って元に戻った。
//
// 差分の形（すべて任意）:
//   keys:  { key: 値 }                 … まるごと置き換える項目（配列・文字・数。消したら null）
//   maps:  { key: { 名前: 値|null } }   … 品目ごとの表（単位・単価・発注点・振り分けなど）。null は消す
//   lists: { order|hiddenItems: { add: [[名前, 前の名前|null]], remove: [名前], seq?: [名前…] } }
//          … 品目の並び・非表示。足す・消すは今の並びに足し引きし、並べ替えたときだけ seq の順にする

/** 設定・品目ごとの表など、名前で引く物（中身は確かめる前） */
type Obj = Record<string, unknown>
/** 並びの差分。名前は確かめる前の値のまま運ぶ（重ねる側が文字だけを足す） */
export interface ListPatch {
  add: [unknown, unknown][]
  remove: readonly unknown[]
  seq?: readonly unknown[]
}
/** 設定の差分（すべて任意） */
export interface ConfigPatch {
  keys?: Obj
  maps?: Record<string, Obj>
  lists?: Record<string, ListPatch>
}
interface DiffAcc {
  keys: Obj
  maps: Record<string, Obj>
  lists: Record<string, ListPatch>
}

const _isMap = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const _j = (v: unknown): string => JSON.stringify(v ?? null)
/** 並びとして足し引きする配列（ほかの配列はまるごと） */
export const LIST_KEYS: readonly string[] = ['order', 'hiddenItems']
/** 差分に入れない（サーバーが付ける版など） */
const SKIP = new Set(['_version'])

function _listDiff(a: unknown, b: unknown): ListPatch | null {
  const A: readonly unknown[] = Array.isArray(a) ? a : [], B: readonly unknown[] = Array.isArray(b) ? b : []
  const setA = new Set(A), setB = new Set(B)
  const add = B.map((n, i): [unknown, unknown] | null => (setA.has(n) ? null : [n, i > 0 ? B[i - 1] : null]))
    .filter((e): e is [unknown, unknown] => e !== null)
  const remove = A.filter(n => !setB.has(n))
  // 残った名前どうしの順が変わったか
  const keptA = A.filter(n => setB.has(n)), keptB = B.filter(n => setA.has(n))
  const reordered = _j(keptA) !== _j(keptB)
  if (!add.length && !remove.length && !reordered) return null
  return { add, remove, ...(reordered ? { seq: B } : {}) }
}

// 品目ごとの表の差分（消した品目は null）。変わっていなければ null
function _mapDiff(x: Obj, y: Obj): Obj | null {
  const m: Obj = {}
  for (const n of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (_j(x[n]) !== _j(y[n])) m[n] = y[n] === undefined ? null : y[n]
  }
  return Object.keys(m).length ? m : null
}

// 変わった1項目を、種類（lists・maps・keys）ごとの入れ物へ入れる
function _addKeyDiff(acc: DiffAcc, k: string, x: unknown, y: unknown): void {
  if (LIST_KEYS.includes(k) && (Array.isArray(x) || x == null) && Array.isArray(y)) {
    const d = _listDiff(x, y)
    if (d) acc.lists[k] = d
  } else if (_isMap(x) && _isMap(y)) {
    const m = _mapDiff(x, y)
    if (m) acc.maps[k] = m
  } else {
    acc.keys[k] = y === undefined ? null : y
  }
}

/** base（前にサーバーから受けた設定）から next（今の手元）への差分。変わっていなければ null */
export function diffConfig(base: unknown, next: unknown): ConfigPatch | null {
  const a: Obj = _isMap(base) ? base : {}, b: Obj = _isMap(next) ? next : {}
  const acc: DiffAcc = { keys: {}, maps: {}, lists: {} }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (SKIP.has(k) || _j(a[k]) === _j(b[k])) continue
    _addKeyDiff(acc, k, a[k], b[k])
  }
  const out = Object.fromEntries(Object.entries(acc).filter(([, v]) => Object.keys(v).length))
  return Object.keys(out).length ? out : null
}

function _applyList(cur: unknown, patch: unknown): unknown[] {
  // 差分は届いた JSON。物でなければ足す・消す・並べ替えのどれも無い
  const d: Obj = _isMap(patch) ? patch : {}
  let list: unknown[] = (Array.isArray(cur) ? cur : []).slice()
  const rm = new Set<unknown>(Array.isArray(d.remove) ? d.remove : [])
  list = list.filter(n => !rm.has(n))
  const adds: readonly unknown[] = Array.isArray(d.add) ? d.add : []
  for (const e of adds) {
    const [n, prev]: readonly unknown[] = Array.isArray(e) ? e : [e, null]
    if (typeof n !== 'string' || list.includes(n)) continue
    const at = prev != null ? list.indexOf(prev) : -1
    if (at >= 0) list.splice(at + 1, 0, n)
    else if (prev == null) list.unshift(n)
    else list.push(n)
  }
  if (Array.isArray(d.seq)) {
    // 並べ替えた: seq の順にする。seq に無い名前（その間に他の人が足した）は、元の前の名前の後ろに残す
    const inList = new Set(list)
    const seq: readonly unknown[] = d.seq
    const ordered = seq.filter(n => inList.has(n))
    const seen = new Set(ordered)
    for (let i = 0; i < list.length; i++) {
      const n = list[i]
      if (seen.has(n)) continue
      const prev = i > 0 ? list[i - 1] : null
      const at = prev != null ? ordered.indexOf(prev) : -1
      ordered.splice(at + 1, 0, n)
      seen.add(n)
    }
    list = ordered
  }
  return list
}

/** 今の設定 cur に差分を重ねた新しい設定（cur は変えない） */
export function applyConfigPatch(cur: unknown, patch: unknown): Obj {
  const out: Obj = { ...(_isMap(cur) ? cur : {}) }
  if (!_isMap(patch)) return out
  for (const [k, v] of Object.entries(_isMap(patch.keys) ? patch.keys : {})) {
    if (SKIP.has(k)) continue
    if (v === null) delete out[k]
    else out[k] = v
  }
  for (const [k, m] of Object.entries(_isMap(patch.maps) ? patch.maps : {})) {
    if (SKIP.has(k) || !_isMap(m)) continue
    const prevMap = out[k]
    const map: Obj = { ...(_isMap(prevMap) ? prevMap : {}) }
    for (const [n, v] of Object.entries(m)) {
      if (v === null) delete map[n]
      else map[n] = v
    }
    out[k] = map
  }
  for (const [k, d] of Object.entries(_isMap(patch.lists) ? patch.lists : {})) {
    if (!LIST_KEYS.includes(k)) continue
    out[k] = _applyList(out[k], d)
  }
  return out
}
