// 品目の編集: 足す・名前や値を変える・統合する・消す・棚卸の最中に足した品目を外して戻す。
// 状態は useConfig の品目リスト（config）。保存・設定の読み書き・品目の ID は useConfig から受け取る（REF-001 で useConfig から移した）。
import { serverIso } from '../utils/clock.js'
import { canAddItem } from '../utils/planLimits.js'
import { renameItemId } from '../services/itemId.js'
import type { ItemConfig,  ItemPack } from './configTypes.js'

// 削除した品目名を覚える上限（古い方から忘れる）
export const DELETED_CAP = 500

const PACK_STEPS = ['case', 'inner', 'unit'] as const
function _isPackStep(v: unknown): v is NonNullable<ItemPack['step']> {
  return PACK_STEPS.some(s => s === v)
}

/** 棚卸を破棄したときに外した品目（戻すための中身） */
export interface AddedItemBackup {
  name: string
  // 表の値をそのまま写す（読み込みで中の値を確かめないので unknown）
  added?: Record<string, unknown>
  unit?: unknown
  price?: unknown
  category?: unknown
  code?: unknown
  lot?: unknown
  image?: unknown
  tagsA?: string[] | null
  tagsB?: string[] | null
  tagsR?: string[] | null
}

export type MergeResult =
  | { ok: true, keep: string, undo: unknown }
  | { ok: false, reason: 'missing' | 'same' | 'unit' | 'name' }

export interface ItemEditDeps {
  config: ItemConfig
  save: () => void
  /** 保存・同期する品目リストの項目 */
  serialize: () => object
  /** 保存した形の品目リストを読み込む */
  assign: (src: unknown) => void
  itemIdOf: (name: string) => string
  /** 今いる棚卸・発注のセッション（この間に足した品目に印を付ける） */
  addingSession: () => string | null
}

// 表の値を品目の追加・名前の変更へ渡すときの形。古いデータの値（数の分類・文字の単価など）は確かめずに入っているので、
// 文字は文字に、単価は数にしてから渡す（そのまま渡すと .trim() で落ちる）
function _priceArg(v: unknown): number | null { return v == null ? null : Number(v) }
function _textArg(v: unknown): string | null { return v == null ? null : String(v) }

/**
 * 1品目を品目リストの決まった位置へ置き直す（手で追加・編集したとき。User指示 2026-10-02）。
 * - 同じジャンルの中で、商品コードがあればコード順の位置（コードの無い品目より前）
 * - コードが無ければ、そのジャンルの末尾
 * - ジャンルが無い（またはまだそのジャンルの品目が無い）ときは一番下
 * ファイル取込はこれを使わない（ファイルの並びをそのまま再現する）。
 */
function _placeItem(ax: ItemEditDeps, n: string): void {
  const i = ax.config.order.indexOf(n)
  if (i < 0) return
  ax.config.order.splice(i, 1)
  const cat = ax.config.categories[n]
  const code = ax.config.codes[n]
  const same = cat ? ax.config.order.filter(x => ax.config.categories[x] === cat) : []
  const last = same[same.length - 1]
  if (last === undefined) { ax.config.order.push(n); return }
  let before: string | null = null
  if (code != null && code !== '') {
    before = same.find(x => {
      const c = ax.config.codes[x]
      if (c == null || c === '') return true          // コード無しより前
      return String(c).localeCompare(String(code), 'ja', { numeric: true }) > 0
    }) ?? null
  }
  if (before) ax.config.order.splice(ax.config.order.indexOf(before), 0, n)
  else ax.config.order.splice(ax.config.order.indexOf(last) + 1, 0, n)
}

/** 足す品目の欄（書いてあるものだけ入れる） */
interface NewItemFields { price?: number | null, category?: string | null, unit?: string | null, code?: string | null }

function _newItemFields(ax: ItemEditDeps, n: string, { price, category, unit, code }: NewItemFields): void {
  if (price != null && !isNaN(price) && price > 0) ax.config.prices[n] = price
  if (category?.trim()) ax.config.categories[n] = category.trim()
  if (unit?.trim())     ax.config.units[n]       = unit.trim()
  if (code?.trim())     ax.config.codes[n]        = code.trim()
}

/** 同名品目が過去に振り分けられていれば復元（削除→再追加・個人利用の積み上げに対応） */
function _restoreTags(ax: ItemEditDeps, n: string): void {
  const pairs = [[ax.config.tagsA, ax.config.tagsArchiveA], [ax.config.tagsB, ax.config.tagsArchiveB], [ax.config.tagsR, ax.config.tagsArchiveR]] as const
  for (const [tags, arch] of pairs) {
    const a = arch[n]
    if (tags[n] === undefined && Array.isArray(a)) tags[n] = [...a]
  }
}

function addItem(ax: ItemEditDeps, name: string, fields: NewItemFields): boolean {
  const n = name.trim()
  if (!n || ax.config.order.includes(n)) return false
  if (!canAddItem(ax.config.order.length)) return false
  ax.config.order.push(n)
  ax.config.deletedItems = (ax.config.deletedItems ?? []).filter(x => x !== n)   // 手で入れ直したら「削除した」から外す
  _newItemFields(ax, n, fields)
  if (!ax.config.manualItems.includes(n)) ax.config.manualItems.push(n)
  const session = ax.addingSession()
  ax.config.itemAdded[n] = { at: serverIso(), ...(session ? { session } : {}) }
  _placeItem(ax, n)
  _restoreTags(ax, n)
  ax.save()
  return true
}

// ── 品目の統合（ITEM-001 I-5・User 決定 2026-11-28・モック https://claude.ai/artifact/TARkmMdMB8v7Ucxut732oq）──
// drop を keep にまとめる。記録の行は書き換えない: drop の ID → keep の ID の付け替え（itemAliases）を足すだけ。
// keep に無い値（単価・写真・発注点など）は drop から引き継ぐ。drop は品目の一覧から外れる（消した品目の扱いにはしない）。
// 音声の辞書は drop の名前でも keep が出るようにする。単位が違えば止める。
// 戻り値: { ok: true, undo } ／ { ok: false, reason: 'missing' | 'same' | 'unit' | 'name' }
const MERGE_FILL = ['units', 'prices', 'categories', 'codes', 'lotSizes', 'packs', 'images', 'prevMonths', 'reorderPoints', 'replenishTargets', 'tagsA', 'tagsB', 'tagsR'] as const
const MERGE_DROP_ARRAYS = ['manualItems', 'hiddenItems', 'hiddenAuto', 'axisItemOrderA', 'axisItemOrderB', 'axisItemOrderR', 'routeMore'] as const
/** まとめられないわけ（まとめられるなら新しい名前） */
function _mergeCheck(ax: ItemEditDeps, keep: string, drop: string, name: string | null): { reason: 'missing' | 'same' | 'unit' | 'name' } | { newName: string } {
  if (!ax.config.order.includes(keep) || !ax.config.order.includes(drop)) return { reason: 'missing' }
  if (keep === drop) return { reason: 'same' }
  const uK = String(ax.config.units[keep] ?? '').trim(), uD = String(ax.config.units[drop] ?? '').trim()
  if (uK && uD && uK !== uD) return { reason: 'unit' }
  const newName = (name ?? keep).trim()
  if (!newName) return { reason: 'name' }
  if (newName !== keep && newName !== drop && ax.config.order.includes(newName)) return { reason: 'name' }
  return { newName }
}

/** keep に無い値を drop から引き継ぎ、drop の値と印を外す */
function _mergeFill(ax: ItemEditDeps, keep: string, drop: string): void {
  for (const k of MERGE_FILL) {
    const m: Record<string, unknown> = ax.config[k]
    if (!m) continue
    const empty = (v: unknown) => v == null || v === '' || (Array.isArray(v) && !v.length)
    if (empty(m[keep]) && !empty(m[drop])) m[keep] = m[drop]
    delete m[drop]
  }
  for (const k of MERGE_DROP_ARRAYS) if (Array.isArray(ax.config[k])) ax.config[k] = ax.config[k].filter(n => n !== drop)
  delete ax.config.hiddenAt[drop]
  delete ax.config.hideCandidates[drop]
  delete ax.config.itemAdded[drop]
}

function mergeItems(ax: ItemEditDeps, { keep, drop, name = null }: { keep: string, drop: string, name?: string | null }): MergeResult {
  const check = _mergeCheck(ax, keep, drop, name)
  if ('reason' in check) return { ok: false, reason: check.reason }
  const { newName } = check
  const before: unknown = JSON.parse(JSON.stringify({ ...ax.serialize(), manualItems: ax.config.manualItems }))
  const keepId = ax.itemIdOf(keep), dropId = ax.itemIdOf(drop)
  _mergeFill(ax, keep, drop)
  for (const [alias, target] of Object.entries(ax.config.dictionary)) if (target === drop) ax.config.dictionary[alias] = keep
  if (!ax.config.dictionary[drop]) ax.config.dictionary[drop] = keep
  // 付け替え: drop の ID と、drop へ付け替えていた ID を keep へ
  const aliases = { ...(ax.config.itemAliases ?? {}) }
  for (const [from, to] of Object.entries(aliases)) if (to === dropId) aliases[from] = keepId
  if (dropId !== keepId) aliases[dropId] = keepId
  ax.config.itemAliases = aliases
  ax.config.order = ax.config.order.filter(n => n !== drop)
  if (newName !== keep) updateConfigItem(ax, keep, newName === drop ? drop : newName, { price: _priceArg(ax.config.prices[keep]), category: _textArg(ax.config.categories[keep]) ?? '', unit: undefined })
  ax.save()
  return { ok: true, keep: newName, undo: before }
}
/** 統合を元に戻す（mergeItems の undo をそのまま渡す）。記録は書き換えていないので、付け替えを外せば元の2つに分かれる */
function undoMerge(ax: ItemEditDeps, before: unknown): boolean {
  if (!before || typeof before !== 'object') return false
  ax.assign(before)
  if ('manualItems' in before && Array.isArray(before.manualItems)) ax.config.manualItems = before.manualItems
  ax.save()
  return true
}
/** 重複の候補で「別の品目」と答えた組を覚える（次から出さない） */
function markNotDuplicate(ax: ItemEditDeps, a: string, b: string): void {
  const key = [ax.itemIdOf(a), ax.itemIdOf(b)].sort().join('|')
  if (!(ax.config.notDuplicates ?? []).includes(key)) ax.config.notDuplicates = [...(ax.config.notDuplicates ?? []), key]
  ax.save()
}

// unit を渡すと単位も更新する（undefined のときは触らない＝後方互換）
interface ItemEditFields { price: number | null | undefined, category: string | null | undefined, unit: string | null | undefined }

/** 品目の名前を、品目ごとの表・並び・辞書・印のすべてで付け替える（ID は変えない） */
function _renameEverywhere(ax: ItemEditDeps, idx: number, oldName: string, n: string): void {
  ax.config.order[idx] = n
  const maps: Record<string, unknown>[] = [ax.config.units, ax.config.prices, ax.config.categories, ax.config.codes, ax.config.prevMonths, ax.config.lotSizes, ax.config.packs, ax.config.reorderPoints, ax.config.replenishTargets, ax.config.images, ax.config.tagsA, ax.config.tagsB, ax.config.tagsR, ax.config.hideCandidates]
  for (const obj of maps) {
    if (obj[oldName] !== undefined) { obj[n] = obj[oldName]; delete obj[oldName] }
  }
  for (const k of ['axisItemOrderA', 'axisItemOrderB', 'axisItemOrderR', 'routeMore'] as const) {
    const i = (ax.config[k] ?? []).indexOf(oldName)
    if (i >= 0) ax.config[k][i] = n
  }
  for (const [alias, target] of Object.entries(ax.config.dictionary)) {
    if (target === oldName) ax.config.dictionary[alias] = n
  }
  const mi = ax.config.manualItems.indexOf(oldName)
  if (mi >= 0) ax.config.manualItems[mi] = n
  const added = ax.config.itemAdded[oldName]
  if (added) { ax.config.itemAdded[n] = added; delete ax.config.itemAdded[oldName] }
  ax.config.itemIds = renameItemId(ax.config.itemIds, oldName, n)   // 名前を変えても ID は変えない（ITEM-001）
}

function updateConfigItem(ax: ItemEditDeps, oldName: string, newName: string, { price, category, unit }: ItemEditFields): string | false {
  const idx = ax.config.order.indexOf(oldName)
  if (idx < 0) return false
  const n = newName.trim()
  if (!n) return false
  if (n !== oldName && ax.config.order.includes(n)) return false
  if (n !== oldName) _renameEverywhere(ax, idx, oldName, n)
  _setPriceCategory(ax, n, price, category)
  if (unit !== undefined) {
    const u = (unit ?? '').trim()
    if (u) ax.config.units[n] = u
    else   delete ax.config.units[n]
  }
  ax.save()
  return n
}

/** 単価とジャンル（空なら外す）。ジャンルが変わったら移った先の位置へ */
function _setPriceCategory(ax: ItemEditDeps, n: string, price: number | null | undefined, category: string | null | undefined): void {
  if (price != null && !isNaN(price) && price > 0) ax.config.prices[n] = price
  else delete ax.config.prices[n]
  const prevCat = ax.config.categories[n]
  if (category?.trim()) ax.config.categories[n] = category.trim()
  else delete ax.config.categories[n]
  if (ax.config.categories[n] !== prevCat) _placeItem(ax, n)   // ジャンルが変わったら移った先の位置へ
}

/**
 * 品目の画像を付け替える（ref = '<店舗コード>/<id>'、null で外す）。
 * 前の参照を返す（呼び出し側が R2 から消す）。
 */
function setItemImage(ax: ItemEditDeps, name: string, ref: string | null): unknown {
  if (!ax.config.order.includes(name)) return undefined
  const prev = ax.config.images[name] ?? null
  if (ref) ax.config.images[name] = ref
  else delete ax.config.images[name]
  ax.save()
  return prev
}

// 発注点（この理論在庫以下で「要補充」）を設定。空/不正なら解除。
function setReorderPoint(ax: ItemEditDeps, name: string, value: unknown): boolean {
  if (!ax.config.order.includes(name)) return false
  const v = Number(value)
  if (value !== '' && value != null && Number.isFinite(v) && v >= 0) ax.config.reorderPoints[name] = v
  else delete ax.config.reorderPoints[name]
  ax.save()
  return true
}

// 補充目標（発注してここまで戻す水準）を設定。空/不正なら解除＝自動算出へ戻す。
// 発注点とは別概念。発注点へ戻すと補充直後にまた発注点を割るため、目標は別に持つ。
function setReplenishTarget(ax: ItemEditDeps, name: string, value: unknown): boolean {
  if (!ax.config.order.includes(name)) return false
  const v = Number(value)
  if (value !== '' && value != null && Number.isFinite(v) && v >= 0) ax.config.replenishTargets[name] = v
  else delete ax.config.replenishTargets[name]
  ax.save()
  return true
}

/** 間の単位（大きさが 0 より大きい数のときだけ。名前は 8 文字まで・無ければ「袋」） */
function _setInner(cur: ItemPack, inner: { name?: string, size?: unknown } | null): void {
  const sz = Number(inner?.size)
  if (inner && Number.isFinite(sz) && sz > 0) cur.inner = { name: String(inner.name || '袋').trim().slice(0, 8) || '袋', size: sz }
  else delete cur.inner
}

// 包装（D-050）: ケース入数と、間の単位・ケースの名前・＋−の増え方。渡した欄だけ変える
// lotSize: ケース入数（在庫の単位で）／inner: { name, size } か null（外す）／caseName／step: 'case'|'inner'|'unit'|null
function setItemPack(ax: ItemEditDeps, name: string, { lotSize, inner, caseName, step }: {
  lotSize?: unknown, inner?: { name?: string, size?: unknown } | null, caseName?: string | null, step?: string | null,
} = {}): boolean {
  if (!ax.config.order.includes(name)) return false
  if (lotSize !== undefined) {
    const l = Number(lotSize)
    if (Number.isFinite(l) && l > 0) ax.config.lotSizes[name] = String(l); else delete ax.config.lotSizes[name]
  }
  const cur: ItemPack = { ...(ax.config.packs?.[name] ?? {}) }
  if (inner !== undefined) _setInner(cur, inner)
  if (caseName !== undefined) { const c = String(caseName ?? '').trim().slice(0, 8); if (c && c !== 'ケース') cur.caseName = c; else delete cur.caseName }
  if (step !== undefined) { if (_isPackStep(step)) cur.step = step; else delete cur.step }
  if (!ax.config.packs) ax.config.packs = {}
  if (Object.keys(cur).length) ax.config.packs[name] = cur; else delete ax.config.packs[name]
  ax.save()
  return true
}

// 品目の点検から、空欄だけを埋める。渡した欄だけ変える（undefined は触らない）。
function patchItem(ax: ItemEditDeps, name: string, { unit, price, category, lotSize, code }: {
  unit?: unknown, price?: unknown, category?: unknown, lotSize?: unknown, code?: unknown,
} = {}): boolean {
  if (!ax.config.order.includes(name)) return false
  const put = (obj: Record<string, unknown>, v: unknown) => { const t = String(v ?? '').trim(); if (t) obj[name] = t; else delete obj[name] }
  if (unit !== undefined)     put(ax.config.units, unit)
  if (category !== undefined) {
    const prevCat = ax.config.categories[name]
    put(ax.config.categories, category)
    if (ax.config.categories[name] !== prevCat) _placeItem(ax, name)
  }
  if (lotSize !== undefined)  put(ax.config.lotSizes, lotSize)
  if (code !== undefined)     put(ax.config.codes, code)
  if (price !== undefined) {
    const v = Number(price)
    if (price !== '' && price != null && Number.isFinite(v) && v > 0) ax.config.prices[name] = v
    else delete ax.config.prices[name]
  }
  ax.save()
  return true
}

// 取込で除外した行を1つ記録から外す（品目にした・もう要らない）
function dropImportExcluded(ax: ItemEditDeps, index: number): boolean {
  const rec = ax.config.importExcluded
  if (!rec || !rec.rows?.[index]) return false
  const rows = rec.rows.filter((_, i) => i !== index)
  ax.config.importExcluded = { ...rec, rows, total: Math.max(0, Number(rec.total ?? rows.length + 1) - 1) }
  ax.save()
  return true
}

// 復元時などに入数・前月実績をまとめて設定する
function setItemExtras(ax: ItemEditDeps, name: string, { lotSize, prevMonth }: { lotSize?: string | null, prevMonth?: string | null } = {}): boolean {
  if (!ax.config.order.includes(name)) return false
  if (lotSize !== undefined) {
    const l = (lotSize ?? '').trim()
    if (l) ax.config.lotSizes[name] = l; else delete ax.config.lotSizes[name]
  }
  if (prevMonth !== undefined) {
    const p = (prevMonth ?? '').trim()
    if (p) ax.config.prevMonths[name] = p; else delete ax.config.prevMonths[name]
  }
  ax.save()
  return true
}

// 数量入力モーダルからジャンルだけを設定する（単価・並びは変えない）
function setItemCategory(ax: ItemEditDeps, name: string, category: string | null | undefined): boolean {
  if (!ax.config.order.includes(name)) return false
  const c = (category ?? '').trim()
  if (c) ax.config.categories[name] = c
  else   delete ax.config.categories[name]
  ax.save()
  return true
}

function removeConfigItem(ax: ItemEditDeps, name: string): boolean {
  const idx = ax.config.order.indexOf(name)
  if (idx < 0) return false
  ax.config.order.splice(idx, 1)
  const maps: Record<string, unknown>[] = [ax.config.units, ax.config.prices, ax.config.categories, ax.config.codes, ax.config.prevMonths, ax.config.lotSizes, ax.config.packs, ax.config.reorderPoints, ax.config.replenishTargets, ax.config.images, ax.config.tagsA, ax.config.tagsB, ax.config.tagsR, ax.config.hiddenAt, ax.config.hideCandidates]
  for (const obj of maps) {
    delete obj[name]
  }
  { const i = (ax.config.routeMore ?? []).indexOf(name); if (i >= 0) ax.config.routeMore.splice(i, 1) }
  const mi = ax.config.manualItems.indexOf(name)
  if (mi >= 0) ax.config.manualItems.splice(mi, 1)
  delete ax.config.itemAdded[name]
  for (const k of ['hiddenItems', 'hiddenAuto'] as const) {
    const i = (ax.config[k] ?? []).indexOf(name)
    if (i >= 0) ax.config[k].splice(i, 1)
  }
  // 別名（辞書）でこの品目を指していたものも外す
  for (const [alias, target] of Object.entries(ax.config.dictionary ?? {})) if (target === name) delete ax.config.dictionary[alias]
  ax.config.deletedItems = [name, ...(ax.config.deletedItems ?? []).filter(n => n !== name)].slice(0, DELETED_CAP)
  ax.save()
  return true
}
/**
 * そのセッションの最中に手で足した品目を外す（セッションを破棄したとき・User決定 2026-10-27）。
 * 破棄は24時間なら元に戻せるので、戻すための中身を返す。「削除した品目」には入れない（次の取込で訊かない）。
 */
function removeItemsAddedIn(ax: ItemEditDeps, sessionId: string | null | undefined): AddedItemBackup[] {
  if (!sessionId) return []
  const names = Object.entries(ax.config.itemAdded ?? {}).filter(([n, v]) => v?.session === sessionId && ax.config.order.includes(n)).map(([n]) => n)
  const out = names.map(n => ({
    name: n, added: ax.config.itemAdded[n], unit: ax.config.units[n] ?? null, price: ax.config.prices[n] ?? null,
    category: ax.config.categories[n] ?? null, code: ax.config.codes[n] ?? null, lot: ax.config.lotSizes[n] ?? null,
    image: ax.config.images[n] ?? null, tagsA: ax.config.tagsA[n] ?? null, tagsB: ax.config.tagsB[n] ?? null, tagsR: ax.config.tagsR[n] ?? null,
  }))
  for (const n of names) {
    removeConfigItem(ax, n)
    ax.config.deletedItems = ax.config.deletedItems.filter(x => x !== n)
  }
  if (names.length) ax.save()
  return out
}
/** removeItemsAddedIn で外した品目を戻す（破棄を元に戻したとき） */
function restoreAddedItems(ax: ItemEditDeps, list: (AddedItemBackup | null | undefined)[] | null | undefined): number {
  let n = 0
  for (const r of list ?? []) {
    if (!r?.name || ax.config.order.includes(r.name)) continue
    if (!addItem(ax, r.name, { price: _priceArg(r.price), category: _textArg(r.category), unit: _textArg(r.unit), code: _textArg(r.code) })) continue
    if (r.lot != null) ax.config.lotSizes[r.name] = r.lot
    if (r.image) ax.config.images[r.name] = r.image
    if (r.tagsA) ax.config.tagsA[r.name] = r.tagsA
    if (r.tagsB) ax.config.tagsB[r.name] = r.tagsB
    if (r.tagsR) ax.config.tagsR[r.name] = r.tagsR
    if (r.added) ax.config.itemAdded[r.name] = r.added
    n++
  }
  if (n) ax.save()
  return n
}

// 変更の記録から前の値へ戻す（「この変更を戻す」・services/changeUndo.js の計画）。保存は1回
// fields: { units|prices|categories|codes|lotSizes|reorderPoints|replenishTargets: 前の値（null は外す） }
const REVERT_NUM = ['prices', 'reorderPoints', 'replenishTargets'] as const
const REVERT_KEYS = ['units', 'categories', 'codes', 'lotSizes', ...REVERT_NUM] as const
const _isRevertKey = (k: string): k is typeof REVERT_KEYS[number] => REVERT_KEYS.some(x => x === k)
const _isRevertNum = (k: string): k is typeof REVERT_NUM[number] => REVERT_NUM.some(x => x === k)
function revertItemFields(ax: ItemEditDeps, name: string, fields: Record<string, unknown> = {}, hidden?: boolean): boolean {
  if (!ax.config.order.includes(name)) return false
  for (const [k, v] of Object.entries(fields)) {
    if (!_isRevertKey(k)) continue
    if (!ax.config[k] || typeof ax.config[k] !== 'object') ax.config[k] = {}
    const m: Record<string, unknown> = ax.config[k]
    const n = Number(v)
    if (v === null || v === undefined || v === '') delete m[name]
    else if (_isRevertNum(k)) { if (Number.isFinite(n)) m[name] = n; else continue }
    else m[name] = k === 'lotSizes' ? String(v) : v
    if (k === 'categories') _placeItem(ax, name)
  }
  if (hidden === true && !ax.config.hiddenItems.includes(name)) { ax.config.hiddenItems.push(name); ax.config.hiddenAt[name] = serverIso() }
  if (hidden === false) {
    ax.config.hiddenItems = ax.config.hiddenItems.filter(n => n !== name)
    ax.config.hiddenAuto = ax.config.hiddenAuto.filter(n => n !== name)
    delete ax.config.hiddenAt[name]
  }
  ax.save()
  return true
}

export function createItemEditOps(deps: ItemEditDeps) {
  const bind = <A extends unknown[], R>(f: (ax: ItemEditDeps, ...a: A) => R) => (...a: A): R => f(deps, ...a)
  return {
    addItem: (name: string, price?: number | null, category?: string | null, unit?: string | null, code?: string | null): boolean => addItem(deps, name, { price, category, unit, code }),
    mergeItems: bind(mergeItems), undoMerge: bind(undoMerge), markNotDuplicate: bind(markNotDuplicate),
    updateConfigItem: (oldName: string, newName: string, price: number | null | undefined, category: string | null | undefined, unit: string | null | undefined): string | false =>
      updateConfigItem(deps, oldName, newName, { price, category, unit }),
    setItemImage: bind(setItemImage), setReorderPoint: bind(setReorderPoint),
    setReplenishTarget: bind(setReplenishTarget), setItemPack: bind(setItemPack), patchItem: bind(patchItem),
    dropImportExcluded: bind(dropImportExcluded), setItemExtras: bind(setItemExtras), setItemCategory: bind(setItemCategory),
    removeConfigItem: bind(removeConfigItem), removeItemsAddedIn: bind(removeItemsAddedIn), restoreAddedItems: bind(restoreAddedItems),
    revertItemFields: bind(revertItemFields),
  }
}
