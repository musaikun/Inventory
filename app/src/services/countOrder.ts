/**
 * 前回の棚卸で「数えた順」を取り出し、並び替えに使う（User決定 2026-10-04）。
 *
 * 決まりは単純にしてある（人に選ばせることを増やさない）:
 * - 使う棚卸は直近の1回だけ（変更履歴か入力順が残っているもの）
 * - 並び順 = 数量を入れた順。複数人なら担当者ごとの順。人の切れ目がそのまま場所の切れ目
 * - 同じ品目が離れた所でもう一度出てきたら、そこにも置く（2か所にある扱い）。複数人でも同じ
 * - 上書き（数え間違いを直した）と取り消しは順番に使わない。直前と同じ品目の連続も1つにまとめる
 * - 時間があいたかどうかでは区切らない（営業中に数えると普通にあく）。区切りは人が決める
 */
import { toEpochMs } from './participantStats.js'

// 「ここで数えた」とみなす入れ方。overwrite（直す）・remove は数えた位置ではない
const COUNT_ACTIONS = new Set(['new', 'add', 'set'])

/** 担当者ごとの数えた順 */
export interface CountSeq { who: string, items: string[] }
/** 場所を作る画面の1行 */
export interface CountRow { item: string, who: string, multi?: boolean }

type Rec = Record<string, unknown>
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

const _key = (e: Rec): string => (e.enteredById ? String(e.enteredById) : `name:${e.enteredBy ? String(e.enteredBy) : ''}`)

/**
 * 1回の棚卸から、担当者ごとの数えた順を作る。
 * snap   履歴のスナップショット（auditLog / entryLog。localStorage・D1 由来なので中身は確かめる）
 * known  今ある品目（無い品目は落とす）。null なら落とさない
 * 戻り値は数え始めの早い人から
 */
export function countSequences(snap: unknown, known: Set<string> | null = null): CountSeq[] {
  const keep = (n: unknown): n is string => typeof n === 'string' && n !== '' && (!known || known.has(n))
  const s = isRec(snap) ? snap : {}
  const log: unknown[] = Array.isArray(s.auditLog) ? s.auditLog : []
  const ops = log
    .map((e, i) => ({ e: isRec(e) ? e : {}, i }))
    .map(({ e, i }) => ({ e, i, t: toEpochMs(e.timestamp) }))
    .filter(({ e }) => COUNT_ACTIONS.has(str(e.action)) && keep(e.ingredient))
    .sort((a, b) => ((a.t ?? 0) - (b.t ?? 0)) || (a.i - b.i))
  if (ops.length) {
    const people = new Map<string, CountSeq>()
    for (const { e } of ops) {
      const name = str(e.ingredient)
      const k = _key(e)
      let p = people.get(k)
      if (!p) { p = { who: e.enteredBy ? String(e.enteredBy) : '名前未設定', items: [] }; people.set(k, p) }
      if (p.items[p.items.length - 1] !== name) p.items.push(name)
    }
    return [...people.values()]
  }
  // 変更履歴の無い古い記録は、初めて入れた順（1人ぶん）
  const entry = (Array.isArray(s.entryLog) ? s.entryLog : []).filter(keep)
  return entry.length ? [{ who: '', items: [...new Set(entry)] }] : []
}

/**
 * 直近の棚卸（数えた順が取れるもの）を探す。
 * snapshots は新しい順
 */
export function latestCountOrder(snapshots: readonly unknown[] | null | undefined, known: Set<string> | null = null): { snap: unknown, seqs: CountSeq[] } | null {
  for (const snap of snapshots ?? []) {
    if (isRec(snap) && snap.importBatchId) continue           // 過去データの取込は数えた順を持たない
    const seqs = countSequences(snap, known)
    if (seqs.some(s => s.items.length >= 2)) return { snap, seqs }
  }
  return null
}

/**
 * 並び替え（軸）の品目の並びを数えた順に並べ直す（品目全体の並び＝ジャンル順の元は触らない）。
 * 数えた品目を先に（初めて出てきた順）、数えていない品目は今の順のまま後ろへ。
 * 割り当ては触らないので「各場所の中が数えた順・数えていない品目は各場所の末尾」になる。
 */
export function orderByCount(order: string[], seqs: CountSeq[]): string[] {
  const counted: string[] = []
  const seen = new Set<string>()
  for (const s of seqs) for (const it of s.items) {
    if (!seen.has(it) && order.includes(it)) { seen.add(it); counted.push(it) }
  }
  return [...counted, ...order.filter(n => !seen.has(n))]
}

/** 数えた順の行（場所を作る画面用）。人の切れ目の位置も返す */
export function countRows(seqs: CountSeq[]): { rows: CountRow[], personCuts: number[] } {
  const rows: CountRow[] = []
  const personCuts: number[] = []
  const times = new Map<string, number>()
  for (const s of seqs) {
    if (rows.length) personCuts.push(rows.length)
    for (const it of s.items) { rows.push({ item: it, who: s.who }); times.set(it, (times.get(it) || 0) + 1) }
  }
  for (const r of rows) r.multi = (times.get(r.item) ?? 0) > 1
  return { rows, personCuts }
}

/** 区切り位置（行の番号）で行を場所に分ける */
export function splitRows(rows: CountRow[], cuts: Set<number>): { at: number, rows: (CountRow & { i: number })[] }[] {
  const places: { at: number, rows: (CountRow & { i: number })[] }[] = []
  rows.forEach((r, i) => {
    let last = places[places.length - 1]
    if (!last || cuts.has(i)) { last = { at: i, rows: [] }; places.push(last) }
    last.rows.push({ ...r, i })
  })
  return places
}
