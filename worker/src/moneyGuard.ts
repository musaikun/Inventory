/**
 * 金額（単価・小計・在庫金額）を見られない人への応答と、その人からの保存の扱い（段 2-3 の money）。
 *
 * 画面で金額を隠すだけでは、アルバイトのトークンで API を直接呼べば単価が読める。
 * そこでサーバーが応答から金額を落とす。ただし落とした応答を受け取った端末は、
 * そのまま保存し直してくる（config は丸ごと PUT、履歴は訂正・ロックで丸ごと POST）。
 * そのまま書くと店の単価や在庫金額が消えるので、保存のときに前の値から戻す。
 *
 * 落とし方は RoomDO のゲスト向けと同じ（config.prices は {}、それ以外の金額は null）。
 * 端末は `unitPrice != null` などで判定しているので、null なら「金額なし」として動く。
 */

/** 届いた JSON の物（配列でない）。中身は確かめる前 */
type Obj = { readonly [k: string]: unknown }
const _isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const _obj = (v: unknown): Obj | null => (_isObj(v) ? v : null)
const _arr = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : [])

/** config から単価を落としたコピー */
export function stripConfigMoney(config: unknown): unknown {
  const c = _obj(config)
  if (!c) return config
  // 品目ごとのまとまり（items・ITEM-001 I-4b）にも単価が入るので、まとまりごと落とす（端末が表から作り直す）
  const { items: _drop, ...rest } = c
  return { ...rest, prices: {} }
}

/** 金額を見られない人の config 保存: 単価は送られてきた値を採らず、前の値のまま残す */
export function restoreConfigMoney(prev: unknown, next: unknown): unknown {
  const n = _obj(next)
  if (!n) return next
  // 単価の無いまとまり（items）は保存しない。単価を見られる人の次の保存で作り直される
  const { items: _drop, ...rest } = n
  return { ...rest, prices: { ...(_obj(_obj(prev)?.prices) ?? {}) } }
}

/** 履歴スナップショット（GET /history の1件）から金額を落としたコピー */
export function stripSnapshotMoney(snap: unknown): unknown {
  const s = _obj(snap)
  if (!s) return snap
  const out: Record<string, unknown> = { ...s, totalValue: null }
  if (Array.isArray(s.items)) out.items = s.items.map((it: unknown) => (_isObj(it) ? { ...it, unitPrice: null, subtotal: null } : it))
  if (Array.isArray(s.participants)) {
    out.participants = s.participants.map((p: unknown) => {
      if (!_isObj(p)) return p
      const q: Record<string, unknown> = { ...p, totalValue: null }
      if (Array.isArray(p.items)) q.items = p.items.map((it: unknown) => (_isObj(it) ? { ...it, subtotal: null } : it))
      return q
    })
  }
  return out
}

/** 明細（GET /sessions/:id/lines）から金額を落としたコピー */
export function stripLinesMoney(result: unknown): unknown {
  const r = _obj(result)
  if (!r || r._status) return result
  const out: Record<string, unknown> = { ...r, totalValue: null }
  if (Array.isArray(r.lines)) out.lines = r.lines.map((l: unknown) => (_isObj(l) ? { ...l, unitPrice: null, subtotal: null } : l))
  return out
}

const _sameQty = (a: unknown, b: unknown): boolean => (a ?? null) === (b ?? null)
// Number() は * と同じく数にしてから掛ける（JSON に BigInt は来ない）
const _lineValue = (qty: unknown, price: unknown): number | null => (qty != null && price != null ? Math.round(Number(qty) * Number(price)) : null)

/**
 * 金額を見られない人の履歴保存: 金額は前の版（サーバーにある版）から戻す。
 *
 * - 単価は品目名で前の版から戻す。前の版に無い品目は null（その人は単価を知らない）。
 * - 小計は数量が変わっていなければ前の値、変わっていれば 単価×数量 を四捨五入
 *   （端末の訂正 `patchSnapshotItems` と、完了時の `inventoryLineStatements` と同じ式）。
 * - 在庫金額は品目の数量が1つも変わっていなければ前の値、変わっていれば小計の合計
 *   （小計が1つも無ければ null。端末の訂正と同じ規則）。
 * - 参加者別の金額は、名前と品目名で前の版の値を戻す。
 * 前の版が無ければ、金額はすべて null（送られてきた値は採らない）。
 */
export function restoreSnapshotMoney(prev: unknown, next: unknown): unknown {
  const n = _obj(next)
  if (!n) return next
  const p: Obj = _obj(prev) ?? {}
  const prevItems = new Map(_arr(p.items).filter(_isObj).map(it => [it.item, it]))

  let changed = false
  const items: unknown = Array.isArray(n.items) ? n.items.map((it: unknown) => {
    if (!_isObj(it)) return it
    const before = prevItems.get(it.item)
    const unitPrice = before?.unitPrice ?? null
    const same = !!before && _sameQty(before.qty, it.qty)
    if (!same) changed = true
    const subtotal = same ? (before.subtotal ?? null) : _lineValue(it.qty ?? null, unitPrice)
    return { ...it, unitPrice, subtotal }
  }) : n.items
  if (_arr(n.items).length !== prevItems.size) changed = true

  let totalValue: unknown
  if (!changed) {
    totalValue = p.totalValue ?? null
  } else {
    let total = 0, has = false
    for (const it of _arr(items)) {
      // 数でない小計（崩れた前の版の文字など）は足さない。足すと文字のつなぎになる（"0100100"）
      if (_isObj(it) && it.qty != null && typeof it.subtotal === 'number') { total += it.subtotal; has = true }
    }
    totalValue = has ? total : null
  }

  const out: Record<string, unknown> = { ...n, totalValue }
  if (Array.isArray(n.items)) out.items = items
  if (Array.isArray(n.participants)) {
    const prevPeople = new Map(_arr(p.participants).filter(_isObj).map(x => [x.name, x]))
    out.participants = n.participants.map((x: unknown) => {
      if (!_isObj(x)) return x
      const before = prevPeople.get(x.name)
      const beforeItems = new Map(_arr(before?.items).filter(_isObj).map(it => [it.item, it]))
      const q: Record<string, unknown> = { ...x, totalValue: before?.totalValue ?? null }
      if (Array.isArray(x.items)) {
        q.items = x.items.map((it: unknown) => (_isObj(it) ? { ...it, subtotal: beforeItems.get(it.item)?.subtotal ?? null } : it))
      }
      return q
    })
  }
  return out
}
