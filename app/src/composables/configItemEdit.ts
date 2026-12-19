// 品目の編集: 足す・名前や値を変える・統合する・消す・棚卸の最中に足した品目を外して戻す。
// 状態は useConfig の品目リスト（config）。保存・設定の読み書き・品目の ID は useConfig から受け取る（REF-001 で useConfig から移した）。
import { serverIso } from '../utils/clock.js'
import { canAddItem } from '../utils/planLimits.js'
import { renameItemId } from '../services/itemId.js'
import type { ItemConfig, ItemAdded, ItemPack } from './configTypes.js'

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

export function createItemEditOps({ config, save: _save, serialize: _serializeConfigData, assign: _assignConfigData, itemIdOf, addingSession }: ItemEditDeps) {
  /**
   * 1品目を品目リストの決まった位置へ置き直す（手で追加・編集したとき。User指示 2026-10-02）。
   * - 同じジャンルの中で、商品コードがあればコード順の位置（コードの無い品目より前）
   * - コードが無ければ、そのジャンルの末尾
   * - ジャンルが無い（またはまだそのジャンルの品目が無い）ときは一番下
   * ファイル取込はこれを使わない（ファイルの並びをそのまま再現する）。
   */
  function _placeItem(n: string): void {
    const i = config.order.indexOf(n)
    if (i < 0) return
    config.order.splice(i, 1)
    const cat = config.categories[n]
    const code = config.codes[n]
    const same = cat ? config.order.filter(x => config.categories[x] === cat) : []
    const last = same[same.length - 1]
    if (last === undefined) { config.order.push(n); return }
    let before: string | null = null
    if (code != null && code !== '') {
      before = same.find(x => {
        const c = config.codes[x]
        if (c == null || c === '') return true          // コード無しより前
        return String(c).localeCompare(String(code), 'ja', { numeric: true }) > 0
      }) ?? null
    }
    if (before) config.order.splice(config.order.indexOf(before), 0, n)
    else config.order.splice(config.order.indexOf(last) + 1, 0, n)
  }

  function addItem(name: string, price?: number | null, category?: string | null, unit?: string | null, code?: string | null): boolean {
    const n = name.trim()
    if (!n || config.order.includes(n)) return false
    if (!canAddItem(config.order.length)) return false
    config.order.push(n)
    config.deletedItems = (config.deletedItems ?? []).filter(x => x !== n)   // 手で入れ直したら「削除した」から外す
    if (price != null && !isNaN(price) && price > 0) config.prices[n] = price
    if (category?.trim()) config.categories[n] = category.trim()
    if (unit?.trim())     config.units[n]       = unit.trim()
    if (code?.trim())     config.codes[n]        = code.trim()
    if (!config.manualItems.includes(n)) config.manualItems.push(n)
    const session = addingSession()
    config.itemAdded[n] = { at: serverIso(), ...(session ? { session } : {}) }
    _placeItem(n)
    // 同名品目が過去に振り分けられていれば復元（削除→再追加・個人利用の積み上げに対応）
    const archA = config.tagsArchiveA[n], archB = config.tagsArchiveB[n], archR = config.tagsArchiveR[n]
    if (config.tagsA[n] === undefined && Array.isArray(archA)) config.tagsA[n] = [...archA]
    if (config.tagsB[n] === undefined && Array.isArray(archB)) config.tagsB[n] = [...archB]
    if (config.tagsR[n] === undefined && Array.isArray(archR)) config.tagsR[n] = [...archR]
    _save()
    return true
  }

  // ── 品目の統合（ITEM-001 I-5・User 決定 2026-11-28・モック https://claude.ai/artifact/TARkmMdMB8v7Ucxut732oq）──
  // drop を keep にまとめる。記録の行は書き換えない: drop の ID → keep の ID の付け替え（itemAliases）を足すだけ。
  // keep に無い値（単価・写真・発注点など）は drop から引き継ぐ。drop は品目の一覧から外れる（消した品目の扱いにはしない）。
  // 音声の辞書は drop の名前でも keep が出るようにする。単位が違えば止める。
  // 戻り値: { ok: true, undo } ／ { ok: false, reason: 'missing' | 'same' | 'unit' | 'name' }
  const MERGE_FILL = ['units', 'prices', 'categories', 'codes', 'lotSizes', 'packs', 'images', 'prevMonths', 'reorderPoints', 'replenishTargets', 'tagsA', 'tagsB', 'tagsR'] as const
  const MERGE_DROP_ARRAYS = ['manualItems', 'hiddenItems', 'hiddenAuto', 'axisItemOrderA', 'axisItemOrderB', 'axisItemOrderR', 'routeMore'] as const
  function mergeItems({ keep, drop, name = null }: { keep: string, drop: string, name?: string | null }): MergeResult {
    if (!config.order.includes(keep) || !config.order.includes(drop)) return { ok: false, reason: 'missing' }
    if (keep === drop) return { ok: false, reason: 'same' }
    const uK = String(config.units[keep] ?? '').trim(), uD = String(config.units[drop] ?? '').trim()
    if (uK && uD && uK !== uD) return { ok: false, reason: 'unit' }
    const newName = (name ?? keep).trim()
    if (!newName) return { ok: false, reason: 'name' }
    if (newName !== keep && newName !== drop && config.order.includes(newName)) return { ok: false, reason: 'name' }
    const before: unknown = JSON.parse(JSON.stringify({ ..._serializeConfigData(), manualItems: config.manualItems }))
    const keepId = itemIdOf(keep), dropId = itemIdOf(drop)
    for (const k of MERGE_FILL) {
      const m: Record<string, unknown> = config[k]
      if (!m) continue
      const empty = (v: unknown) => v == null || v === '' || (Array.isArray(v) && !v.length)
      if (empty(m[keep]) && !empty(m[drop])) m[keep] = m[drop]
      delete m[drop]
    }
    for (const k of MERGE_DROP_ARRAYS) if (Array.isArray(config[k])) config[k] = config[k].filter(n => n !== drop)
    delete config.hiddenAt[drop]
    delete config.hideCandidates[drop]
    delete config.itemAdded[drop]
    for (const [alias, target] of Object.entries(config.dictionary)) if (target === drop) config.dictionary[alias] = keep
    if (!config.dictionary[drop]) config.dictionary[drop] = keep
    // 付け替え: drop の ID と、drop へ付け替えていた ID を keep へ
    const aliases = { ...(config.itemAliases ?? {}) }
    for (const [from, to] of Object.entries(aliases)) if (to === dropId) aliases[from] = keepId
    if (dropId !== keepId) aliases[dropId] = keepId
    config.itemAliases = aliases
    config.order = config.order.filter(n => n !== drop)
    if (newName !== keep) updateConfigItem(keep, newName === drop ? drop : newName, _priceArg(config.prices[keep]), _textArg(config.categories[keep]) ?? '', undefined)
    _save()
    return { ok: true, keep: newName, undo: before }
  }
  /** 統合を元に戻す（mergeItems の undo をそのまま渡す）。記録は書き換えていないので、付け替えを外せば元の2つに分かれる */
  function undoMerge(before: unknown): boolean {
    if (!before || typeof before !== 'object') return false
    _assignConfigData(before)
    if ('manualItems' in before && Array.isArray(before.manualItems)) config.manualItems = before.manualItems
    _save()
    return true
  }
  /** 重複の候補で「別の品目」と答えた組を覚える（次から出さない） */
  function markNotDuplicate(a: string, b: string): void {
    const key = [itemIdOf(a), itemIdOf(b)].sort().join('|')
    if (!(config.notDuplicates ?? []).includes(key)) config.notDuplicates = [...(config.notDuplicates ?? []), key]
    _save()
  }

  // unit を渡すと単位も更新する（undefined のときは触らない＝後方互換）
  function updateConfigItem(oldName: string, newName: string, price: number | null | undefined, category: string | null | undefined, unit: string | null | undefined): string | false {
    const idx = config.order.indexOf(oldName)
    if (idx < 0) return false
    const n = newName.trim()
    if (!n) return false
    if (n !== oldName && config.order.includes(n)) return false
    if (n !== oldName) {
      config.order[idx] = n
      const maps: Record<string, unknown>[] = [config.units, config.prices, config.categories, config.codes, config.prevMonths, config.lotSizes, config.packs, config.reorderPoints, config.replenishTargets, config.images, config.tagsA, config.tagsB, config.tagsR, config.hideCandidates]
      for (const obj of maps) {
        if (obj[oldName] !== undefined) { obj[n] = obj[oldName]; delete obj[oldName] }
      }
      for (const k of ['axisItemOrderA', 'axisItemOrderB', 'axisItemOrderR', 'routeMore'] as const) {
        const i = (config[k] ?? []).indexOf(oldName)
        if (i >= 0) config[k][i] = n
      }
      for (const [alias, target] of Object.entries(config.dictionary)) {
        if (target === oldName) config.dictionary[alias] = n
      }
      const mi = config.manualItems.indexOf(oldName)
      if (mi >= 0) config.manualItems[mi] = n
      const added = config.itemAdded[oldName]
      if (added) { config.itemAdded[n] = added; delete config.itemAdded[oldName] }
      config.itemIds = renameItemId(config.itemIds, oldName, n)   // 名前を変えても ID は変えない（ITEM-001）
    }
    if (price != null && !isNaN(price) && price > 0) config.prices[n] = price
    else delete config.prices[n]
    const prevCat = config.categories[n]
    if (category?.trim()) config.categories[n] = category.trim()
    else delete config.categories[n]
    if (config.categories[n] !== prevCat) _placeItem(n)   // ジャンルが変わったら移った先の位置へ
    if (unit !== undefined) {
      const u = (unit ?? '').trim()
      if (u) config.units[n] = u
      else   delete config.units[n]
    }
    _save()
    return n
  }

  /**
   * 品目の画像を付け替える（ref = '<店舗コード>/<id>'、null で外す）。
   * 前の参照を返す（呼び出し側が R2 から消す）。
   */
  function setItemImage(name: string, ref: string | null): unknown {
    if (!config.order.includes(name)) return undefined
    const prev = config.images[name] ?? null
    if (ref) config.images[name] = ref
    else delete config.images[name]
    _save()
    return prev
  }

  // 発注点（この理論在庫以下で「要補充」）を設定。空/不正なら解除。
  function setReorderPoint(name: string, value: unknown): boolean {
    if (!config.order.includes(name)) return false
    const v = Number(value)
    if (value !== '' && value != null && Number.isFinite(v) && v >= 0) config.reorderPoints[name] = v
    else delete config.reorderPoints[name]
    _save()
    return true
  }

  // 補充目標（発注してここまで戻す水準）を設定。空/不正なら解除＝自動算出へ戻す。
  // 発注点とは別概念。発注点へ戻すと補充直後にまた発注点を割るため、目標は別に持つ。
  function setReplenishTarget(name: string, value: unknown): boolean {
    if (!config.order.includes(name)) return false
    const v = Number(value)
    if (value !== '' && value != null && Number.isFinite(v) && v >= 0) config.replenishTargets[name] = v
    else delete config.replenishTargets[name]
    _save()
    return true
  }

  // 包装（D-050）: ケース入数と、間の単位・ケースの名前・＋−の増え方。渡した欄だけ変える
  // lotSize: ケース入数（在庫の単位で）／inner: { name, size } か null（外す）／caseName／step: 'case'|'inner'|'unit'|null
  function setItemPack(name: string, { lotSize, inner, caseName, step }: {
    lotSize?: unknown, inner?: { name?: string, size?: unknown } | null, caseName?: string | null, step?: string | null,
  } = {}): boolean {
    if (!config.order.includes(name)) return false
    if (lotSize !== undefined) {
      const l = Number(lotSize)
      if (Number.isFinite(l) && l > 0) config.lotSizes[name] = String(l); else delete config.lotSizes[name]
    }
    const cur: ItemPack = { ...(config.packs?.[name] ?? {}) }
    if (inner !== undefined) {
      const sz = Number(inner?.size)
      if (inner && Number.isFinite(sz) && sz > 0) cur.inner = { name: String(inner.name || '袋').trim().slice(0, 8) || '袋', size: sz }
      else delete cur.inner
    }
    if (caseName !== undefined) { const c = String(caseName ?? '').trim().slice(0, 8); if (c && c !== 'ケース') cur.caseName = c; else delete cur.caseName }
    if (step !== undefined) { if (_isPackStep(step)) cur.step = step; else delete cur.step }
    if (!config.packs) config.packs = {}
    if (Object.keys(cur).length) config.packs[name] = cur; else delete config.packs[name]
    _save()
    return true
  }

  // 品目の点検から、空欄だけを埋める。渡した欄だけ変える（undefined は触らない）。
  function patchItem(name: string, { unit, price, category, lotSize, code }: {
    unit?: unknown, price?: unknown, category?: unknown, lotSize?: unknown, code?: unknown,
  } = {}): boolean {
    if (!config.order.includes(name)) return false
    const put = (obj: Record<string, unknown>, v: unknown) => { const t = String(v ?? '').trim(); if (t) obj[name] = t; else delete obj[name] }
    if (unit !== undefined)     put(config.units, unit)
    if (category !== undefined) {
      const prevCat = config.categories[name]
      put(config.categories, category)
      if (config.categories[name] !== prevCat) _placeItem(name)
    }
    if (lotSize !== undefined)  put(config.lotSizes, lotSize)
    if (code !== undefined)     put(config.codes, code)
    if (price !== undefined) {
      const v = Number(price)
      if (price !== '' && price != null && Number.isFinite(v) && v > 0) config.prices[name] = v
      else delete config.prices[name]
    }
    _save()
    return true
  }

  // 取込で除外した行を1つ記録から外す（品目にした・もう要らない）
  function dropImportExcluded(index: number): boolean {
    const rec = config.importExcluded
    if (!rec || !rec.rows?.[index]) return false
    const rows = rec.rows.filter((_, i) => i !== index)
    config.importExcluded = { ...rec, rows, total: Math.max(0, Number(rec.total ?? rows.length + 1) - 1) }
    _save()
    return true
  }

  // 復元時などに入数・前月実績をまとめて設定する
  function setItemExtras(name: string, { lotSize, prevMonth }: { lotSize?: string | null, prevMonth?: string | null } = {}): boolean {
    if (!config.order.includes(name)) return false
    if (lotSize !== undefined) {
      const l = (lotSize ?? '').trim()
      if (l) config.lotSizes[name] = l; else delete config.lotSizes[name]
    }
    if (prevMonth !== undefined) {
      const p = (prevMonth ?? '').trim()
      if (p) config.prevMonths[name] = p; else delete config.prevMonths[name]
    }
    _save()
    return true
  }

  // 数量入力モーダルからジャンルだけを設定する（単価・並びは変えない）
  function setItemCategory(name: string, category: string | null | undefined): boolean {
    if (!config.order.includes(name)) return false
    const c = (category ?? '').trim()
    if (c) config.categories[name] = c
    else   delete config.categories[name]
    _save()
    return true
  }

  function removeConfigItem(name: string): boolean {
    const idx = config.order.indexOf(name)
    if (idx < 0) return false
    config.order.splice(idx, 1)
    const maps: Record<string, unknown>[] = [config.units, config.prices, config.categories, config.codes, config.prevMonths, config.lotSizes, config.packs, config.reorderPoints, config.replenishTargets, config.images, config.tagsA, config.tagsB, config.tagsR, config.hiddenAt, config.hideCandidates]
    for (const obj of maps) {
      delete obj[name]
    }
    { const i = (config.routeMore ?? []).indexOf(name); if (i >= 0) config.routeMore.splice(i, 1) }
    const mi = config.manualItems.indexOf(name)
    if (mi >= 0) config.manualItems.splice(mi, 1)
    delete config.itemAdded[name]
    for (const k of ['hiddenItems', 'hiddenAuto'] as const) {
      const i = (config[k] ?? []).indexOf(name)
      if (i >= 0) config[k].splice(i, 1)
    }
    // 別名（辞書）でこの品目を指していたものも外す
    for (const [alias, target] of Object.entries(config.dictionary ?? {})) if (target === name) delete config.dictionary[alias]
    config.deletedItems = [name, ...(config.deletedItems ?? []).filter(n => n !== name)].slice(0, DELETED_CAP)
    _save()
    return true
  }
  /**
   * そのセッションの最中に手で足した品目を外す（セッションを破棄したとき・User決定 2026-10-27）。
   * 破棄は24時間なら元に戻せるので、戻すための中身を返す。「削除した品目」には入れない（次の取込で訊かない）。
   */
  function removeItemsAddedIn(sessionId: string | null | undefined): AddedItemBackup[] {
    if (!sessionId) return []
    const names = Object.entries(config.itemAdded ?? {}).filter(([n, v]) => v?.session === sessionId && config.order.includes(n)).map(([n]) => n)
    const out = names.map(n => ({
      name: n, added: config.itemAdded[n], unit: config.units[n] ?? null, price: config.prices[n] ?? null,
      category: config.categories[n] ?? null, code: config.codes[n] ?? null, lot: config.lotSizes[n] ?? null,
      image: config.images[n] ?? null, tagsA: config.tagsA[n] ?? null, tagsB: config.tagsB[n] ?? null, tagsR: config.tagsR[n] ?? null,
    }))
    for (const n of names) {
      removeConfigItem(n)
      config.deletedItems = config.deletedItems.filter(x => x !== n)
    }
    if (names.length) _save()
    return out
  }
  /** removeItemsAddedIn で外した品目を戻す（破棄を元に戻したとき） */
  function restoreAddedItems(list: (AddedItemBackup | null | undefined)[] | null | undefined): number {
    let n = 0
    for (const r of list ?? []) {
      if (!r?.name || config.order.includes(r.name)) continue
      if (!addItem(r.name, _priceArg(r.price), _textArg(r.category), _textArg(r.unit), _textArg(r.code))) continue
      if (r.lot != null) config.lotSizes[r.name] = r.lot
      if (r.image) config.images[r.name] = r.image
      if (r.tagsA) config.tagsA[r.name] = r.tagsA
      if (r.tagsB) config.tagsB[r.name] = r.tagsB
      if (r.tagsR) config.tagsR[r.name] = r.tagsR
      if (r.added) config.itemAdded[r.name] = r.added
      n++
    }
    if (n) _save()
    return n
  }

  // 変更の記録から前の値へ戻す（「この変更を戻す」・services/changeUndo.js の計画）。保存は1回
  // fields: { units|prices|categories|codes|lotSizes|reorderPoints|replenishTargets: 前の値（null は外す） }
  const REVERT_NUM = ['prices', 'reorderPoints', 'replenishTargets'] as const
  const REVERT_KEYS = ['units', 'categories', 'codes', 'lotSizes', ...REVERT_NUM] as const
  const _isRevertKey = (k: string): k is typeof REVERT_KEYS[number] => REVERT_KEYS.some(x => x === k)
  const _isRevertNum = (k: string): k is typeof REVERT_NUM[number] => REVERT_NUM.some(x => x === k)
  function revertItemFields(name: string, fields: Record<string, unknown> = {}, hidden?: boolean): boolean {
    if (!config.order.includes(name)) return false
    for (const [k, v] of Object.entries(fields)) {
      if (!_isRevertKey(k)) continue
      if (!config[k] || typeof config[k] !== 'object') config[k] = {}
      const m: Record<string, unknown> = config[k]
      const n = Number(v)
      if (v === null || v === undefined || v === '') delete m[name]
      else if (_isRevertNum(k)) { if (Number.isFinite(n)) m[name] = n; else continue }
      else m[name] = k === 'lotSizes' ? String(v) : v
      if (k === 'categories') _placeItem(name)
    }
    if (hidden === true && !config.hiddenItems.includes(name)) { config.hiddenItems.push(name); config.hiddenAt[name] = serverIso() }
    if (hidden === false) {
      config.hiddenItems = config.hiddenItems.filter(n => n !== name)
      config.hiddenAuto = config.hiddenAuto.filter(n => n !== name)
      delete config.hiddenAt[name]
    }
    _save()
    return true
  }

  return {
    addItem, mergeItems, undoMerge, markNotDuplicate, updateConfigItem,
    setItemImage, setReorderPoint, setReplenishTarget, setItemPack, patchItem, dropImportExcluded, setItemExtras, setItemCategory,
    removeConfigItem, removeItemsAddedIn, restoreAddedItems, revertItemFields,
  }
}
