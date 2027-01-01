// 棚卸の同期のでたらめ操作テスト。端末3台・タブを、乱数の順の操作（入力・消す・切断・再読み込み・タブ・休止）で動かし、
// 全部がつながって落ち着いたときに「守ること」が崩れていないかを見る。操作の列は種から決まり、縮めて再現できる。
//   守ること1（揃う）  : 全員の画面とルームの在庫が同じ
//   守ること2（消えない）: 残った数が「それを見た上で誰かが直した、古い数」ではない（黙って前の数へ戻らない）
//   守ること3（居る）  : 誰もルームから外れたままにならない
//   守ること4（触れる）: 競合で止めた品目が、解決した後も止まったままにならない
import { World, loadCode, rng } from './world.mjs'

const ITEMS = ['トマト', 'なす', '卵']
const BULK = Array.from({ length: 24 }, (_, i) => `品${i}`)
/** 操作の種類と出やすさ。deliver は1つ届ける、wait は時間が経つ */
export const OPS = { set: 6, add: 2, remove: 2, deliver: 14, wait: 5, cut: 2, stall: 1, restore: 4, reload: 1, openTab: 1, closeTab: 1, resolve: 3, wake: 1, bulk: 0.5 }

export function makeOps(seed, n, allow = Object.keys(OPS)) {
  const r = rng(seed), kinds = allow.flatMap((k) => Array(Math.ceil(OPS[k] * 2)).fill(k))
  return Array.from({ length: n }, () => ({ k: kinds[Math.floor(r() * kinds.length)], a: r(), b: r(), c: r() }))
}

/**
 * 今守れている範囲（関門と毎晩で回す）。範囲の外は今は崩れる → KNOWN。
 * who = その操作をしてよい端末。不具合を直したら KNOWN から外し、ここの範囲を広げる
 */
export const GUARDED = [
  { name: 'つながったまま3人で入れる・消す', ops: ['set', 'add', 'remove', 'wait', 'wake'] },
  { name: 'まとめ役以外が切れて戻る', ops: ['set', 'add', 'wait', 'wake', 'resolve', 'cut', 'restore'], who: { cut: ['スタッフ', 'ゲスト'] } },
  { name: '誰でも2つのタブで開く・閉じる・再読み込み（入れるのは店の端末だけ）', ops: ['set', 'add', 'remove', 'wait', 'wake', 'openTab', 'closeTab', 'reload'],
    who: Object.fromEntries(['set', 'add', 'remove'].map((k) => [k, ['オーナー', 'スタッフ']])) },
  { name: '1人が2つのタブで、切れている間も入れて片方を閉じる', ops: ['set', 'add', 'wait', 'closeTab', 'cut', 'restore'],
    who: Object.fromEntries(['set', 'add', 'cut'].map((k) => [k, ['スタッフ']])), start: [{ k: 'openTab', who: 'スタッフ' }] },
  { name: '電波が死ぬ・圏外・再読み込みをまたいで、店の2人が入れる', ops: ['set', 'add', 'wait', 'wake', 'resolve', 'cut', 'restore', 'stall', 'reload'],
    who: Object.fromEntries(['set', 'add'].map((k) => [k, ['オーナー', 'スタッフ']])) },
  { name: '電波が死ぬ・圏外・再読み込みをまたいで、ゲストが入れる・消す', ops: ['set', 'add', 'remove', 'bulk', 'wait', 'wake', 'cut', 'restore', 'stall', 'reload'],
    who: Object.fromEntries(['set', 'add', 'remove', 'bulk', 'cut', 'stall'].map((k) => [k, ['ゲスト']])) },
  { name: '1人が続けて20件を超えて入れる・消す（切れても、再読み込みしても）', ops: ['set', 'remove', 'bulk', 'wait', 'cut', 'restore', 'stall', 'reload'],
    who: Object.fromEntries(['set', 'remove', 'bulk', 'cut', 'stall', 'reload'].map((k) => [k, ['スタッフ']])) },
  { name: '全部の操作を3人で', ops: Object.keys(OPS).filter((k) => k !== 'deliver') },
  { name: '送った物が行き違う', ops: ['set', 'add', 'remove', 'deliver', 'wait', 'resolve', 'wake'], calm: false },
]

/** 前に崩れていた手順（SYNC-006）。もう崩れないことを関門で確かめる */
export const FIXED = [
  { name: '電波が死んだことに気づく前の入力が、ルームに届かないまま', rule: '消えない', ops: [{ k: 'stall', who: 'スタッフ', b: 0 }, { k: 'set', who: 'スタッフ', item: '卵' }] },
  { name: '圏外で直してから再読み込みすると、つながったときに古い数へ戻る', rule: '消えない', ops: [
    { k: 'set', who: 'スタッフ', item: '卵' }, { k: 'deliver', all: true }, { k: 'cut', who: 'スタッフ', b: 1 }, { k: 'set', who: 'スタッフ', item: '卵' }, { k: 'reload', who: 'スタッフ' }] },
  { name: '20件を超えて続けて送ると、超えた分をルームが黙って捨てる', rule: '消えない', ops: [{ k: 'bulk', who: 'オーナー' }] },
  { name: '切れている間に未入力へ戻した品目が、つながると元の数に戻る', rule: '消えない', ops: [{ k: 'set', who: 'スタッフ', item: '卵' }, { k: 'deliver', all: true }, { k: 'cut', who: 'スタッフ', b: 1 }, { k: 'remove', who: 'スタッフ', item: '卵' }] },
  { name: '数の変更と「未入力に戻す」が行き違うと、消した人の画面にだけ数が残る', rule: '揃う', ops: [{ k: 'set', who: 'スタッフ', item: '卵' }, { k: 'wait', ms: 5000, c: 0 }, { k: 'set', who: 'オーナー', item: '卵' }, { k: 'remove', who: 'スタッフ', item: '卵' }] },
  { name: '店の2人が同時に入れると、選んだ答えがまた競合になり終わらない・揃わない', rule: '揃う', ops: [{ k: 'set', who: 'オーナー', item: '卵' }, { k: 'set', who: 'スタッフ', item: '卵' }, { k: 'wait', ms: 1499, c: 0 }, { k: 'wait', ms: 1800, c: 0 }] },
  { name: '開いた直後（つながる前）に入れて閉じたタブの数が、もう片方のタブからルームへ送られない', rule: '消えない', ops: [{ k: 'openTab', who: 'スタッフ' }, { k: 'set', who: 'スタッフ#2', item: '卵' }, { k: 'closeTab', who: 'スタッフ#2' }] },
  { name: 'ゲストが圏外で再読み込みして入れた数', rule: '消えない', ops: [{ k: 'cut', who: 'ゲスト', b: 1 }, { k: 'reload', who: 'ゲスト' }, { k: 'set', who: 'ゲスト', item: '卵' }] },
  { name: '切れている間に他の人が未入力へ戻した品目が、手元に残る', rule: '揃う', ops: [{ k: 'set', who: 'スタッフ', item: '卵' }, { k: 'deliver', all: true }, { k: 'cut', who: 'ゲスト', b: 1 }, { k: 'remove', who: 'スタッフ', item: '卵' }] },
  { name: 'まとめ役が切れている・再読み込み中に届いた競合の知らせが消え、ゲストだけ違う数のまま', rule: '揃う', ops: [
    { k: 'cut', who: 'ゲスト', b: 1 }, { k: 'set', who: 'スタッフ', item: '卵' }, { k: 'deliver', all: true }, { k: 'cut', who: 'スタッフ', b: 1 }, { k: 'cut', who: 'オーナー', b: 1 },
    { k: 'set', who: 'ゲスト', item: '卵' }, { k: 'deliver', all: true }, { k: 'restore', who: 'ゲスト' }, { k: 'wait', ms: 6000, c: 0 }] },
  { name: 'ゲストと店の人が同時に20件を超えて入れると、競合の知らせが制限で捨てられ、ゲストだけ違う数のまま', rule: '揃う', ops: [{ k: 'stall', who: 'スタッフ', b: 0 }, { k: 'bulk', who: 'ゲスト' }, { k: 'deliver', all: true }, { k: 'bulk', who: 'オーナー' }] },
]

/** 今は崩れる手順（未対応）。見つけたら足す。直ったらテストが落ちて知らせる */
export const KNOWN = []

/** 入力のつながり。どの入力が、どの数を見た上で行われたか */
class Edits {
  constructor() { this.byItem = {} }
  _list(item) { return this.byItem[item] ??= [{ qty: null, parents: [] }] }
  latest(item, qty, inputOnly = false) { return this._list(item).findLast((e) => e.qty === qty && !(inputOnly && e.chosen)) }
  /** このタブがいま見ている入力 */
  seen(tab, item) {
    const qty = tab.app.view()[item] ?? null, last = tab.seen[item]
    if (last && last.qty === qty) return last
    return tab.seen[item] = (qty === null && !last ? this._list(item)[0] : this.latest(item, qty, true) ?? this.latest(item, qty)) ?? { qty, parents: [], unknown: true }
  }
  add(tab, item, qty, parents, chosen = false) { const e = { qty, parents, chosen }; this._list(item).push(e); tab.seen[item] = e }
  /** この数は、見た上で直されて古くなった数か */
  stale(item, qty) {
    const all = this._list(item), old = new Set(all.flatMap((e) => e.parents))
    const same = all.filter((e) => e.qty === qty)
    return !same.length || same.every((e) => old.has(e))
  }
}

const at = (list, x) => list[Math.floor(x * list.length)]
/** 操作の相手のタブ。手で書いた手順は who（'スタッフ' か、2つ目のタブなら 'スタッフ#2'）、乱数の手順は a で選ぶ */
function pickTab(w, op) {
  if (!op.who) return at(w.tabs, op.a ?? 0)
  const [name, n = '1'] = op.who.split('#')
  return w.tabs.filter((t) => t.device.name === name)[Number(n) - 1]
}

/** 1つの操作。できない場面なら何もしない。戻り値 = 人が読む説明 */
async function step(w, edits, op, nextQty) {
  const tab = pickTab(w, op), mine = w.tabs.filter((t) => t.device === tab.device), who = `${tab.device.name}#${mine.indexOf(tab) + 1}`
  const put = (item, add) => {
    const before = edits.seen(tab, item), shown = add ? Number(tab.app.view()[item] ?? 0) : 0
    let qty = nextQty()
    while (edits.latest(item, shown + qty)) qty = nextQty()   // 同じ数が2回出ると、どの入力が残ったか分からない
    const final = tab.app.set(item, qty, add)
    if (final !== false) edits.add(tab, item, final, [before])
    return final
  }
  const item = op.item ?? at(ITEMS, op.b)
  switch (op.k) {
    case 'set': { const q = put(item, false); return q !== false && `${who} が ${item} を ${q} にする` }
    case 'add': { const q = put(item, true); return q !== false && `${who} が ${item} に足して ${q} にする` }
    case 'bulk': { for (const i of BULK) put(i, false); return `${who} が ${BULK.length}品目を続けて入れる` }
    case 'remove': {
      const before = edits.seen(tab, item)
      if (!tab.app.remove(item)) return false
      edits.add(tab, item, null, [before])
      return `${who} が ${item} を未入力に戻す`
    }
    case 'deliver': if (op.all) { await w.deliverAll(); return '全部届く' } else { const q = w.waiting(); if (!q.length) return false; await at(q, op.b)(); return '1つ届く' }
    case 'wait': { const ms = op.ms ?? Math.floor(op.b ** 3 * 20_000); await w.pass(ms, op.c); return `${ms}ms 経つ` }
    // 回線は端末のもの。同じ端末のタブはいっしょに切れて、いっしょに戻る
    case 'cut': { let n = 0; for (const t of mine) n += await w.cut(t, op.b); return n > 0 && `${tab.device.name} が切れる` }
    case 'stall': { let n = 0; for (const t of mine) n += w.stall(t, op.b); return n > 0 && `${tab.device.name} の電波が死ぬ（端末は気づかない）` }
    case 'restore': { let n = 0; for (const t of mine) n += await w.restore(t); return n > 0 && `${tab.device.name} の回線が戻る` }
    case 'reload': { const { online } = tab; w.closeTab(tab); await w.openTab(tab.device, { online }); return `${who} を再読み込み${online ? '' : '（圏外）'}` }
    case 'openTab': { if (mine.length > 1) return false; await w.openTab(tab.device, { online: tab.online }); return `${tab.device.name} が2つ目のタブを開く${tab.online ? '' : '（圏外）'}` }
    case 'closeTab': { if (mine.length < 2) return false; w.closeTab(tab); return `${who} のタブを閉じる` }
    case 'resolve': return resolve(w, edits, tab, op.b, op.c) && `${who} が競合を1つ選んで解決する`
    case 'wake': w.wake(); return 'ルームが休止から戻る'
  }
}

function resolve(w, edits, tab, x, y) {
  const c = at(tab.app.pendingConflicts(), x)
  if (!c) return false
  // 選んだ答えは元の数と同じ値になる。見ていない他の人の答えを、見たことにしない
  const parents = [edits.seen(tab, c.ingredient), edits.latest(c.ingredient, c.local.qty, true), edits.latest(c.ingredient, c.remoteQty, true)].filter(Boolean)
  edits.add(tab, c.ingredient, tab.app.resolve(c, at(['mine', 'theirs', 'sum'], y)), parents, true)
  return true
}

/** 全員がつながり、届く物が尽き、競合が無くなるまで進める */
async function settle(w, edits) {
  for (const t of w.tabs) await w.restore(t)
  for (let round = 0; round < 120; round++) {
    await w.deliverAll()
    let busy = false
    for (const t of w.tabs) {
      if (!t.app.state.isConnected && t.app.state.mode !== 'idle') { busy = true; await w.visible(t) }
      if (t.app.unsent() || t.app.locked().length) busy = true
      if (resolve(w, edits, t, 0, 0.5)) { busy = true; await w.deliverAll() }
    }
    await w.advance(4000)
    if (!busy && !w.waiting().length) return
  }
  throw new Error('落ち着かない（つなぎ直しか競合が終わらない）')
}

function problems(w, edits) {
  const out = [], room = w.roomInventory()
  const views = w.tabs.map((t) => [t.device.name, t.app.view(), t.app.state])
  for (const [name, , state] of views) if (!state.isConnected) out.push({ rule: '居る', text: `${name} がルームから外れたまま（${state.error ?? '理由なし'}）` })
  for (const t of w.tabs) if (t.app.locked().length) out.push({ rule: '触れる', text: `${t.device.name} の ${t.app.locked().join('・')} が止まったまま` })
  for (const item of [...ITEMS, ...BULK]) {
    const all = [['ルーム', room[item] ?? null], ...views.map(([n, v]) => [n, v[item] ?? null])]
    if (new Set(all.map(([, q]) => q)).size > 1) out.push({ rule: '揃う', item, text: `${item} が揃わない: ${all.map(([n, q]) => `${n}=${q ?? '未入力'}`).join(' ')}` })
    if (edits.stale(item, room[item] ?? null)) out.push({ rule: '消えない', item, text: `${item} がルームで古い数 ${room[item] ?? '未入力'} のまま・戻った（最後の入力 ${edits._list(item).at(-1).qty ?? '未入力'}）` })
  }
  return out
}

/** 操作の列を1回流す。calm = 操作のたびに全部届く（行き違いを起こさない）。戻り値 { problems, log } */
export async function run(ops, seed = 1, { calm = false, who = {}, start = [] } = {}) {
  const w = new World(await loadCode(), seed), edits = new Edits(), log = []
  let q = 0
  const nextQty = () => (q += 1 + (q % 3)) // 数は毎回違うので、どの入力が残ったかが分かる
  try {
    await w.openTab(w.device('host', 'オーナー'), { first: true }); await w.deliverAll()
    await w.openTab(w.device('host', 'スタッフ')); await w.deliverAll()
    await w.openTab(w.device('guest', 'ゲスト')); await w.deliverAll()
    for (const op of start) await step(w, edits, op, nextQty)
    for (const op of ops) { if (calm) await w.deliverAll(); const tab = pickTab(w, op); if (who[op.k] && !who[op.k].includes(tab.device.name)) continue; const did = await step(w, edits, op, nextQty); w.now++; if (did) log.push(did) }
    await settle(w, edits)
    return { problems: problems(w, edits), log }
  } catch (e) {
    return { problems: [{ rule: '止まる', text: String(e?.message ?? e) }], log }
  }
}

/** 同じ決まりが崩れたまま、操作を減らせるだけ減らす */
export async function shrink(ops, seed, rule, opts) {
  const bad = async (list) => (await run(list, seed, opts)).problems.some((p) => p.rule === rule)
  let cur = ops
  for (let size = Math.ceil(cur.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
    for (let i = 0; i < cur.length;) { const less = [...cur.slice(0, i), ...cur.slice(i + size)]; if (await bad(less)) cur = less; else i += size }
  }
  return cur
}
