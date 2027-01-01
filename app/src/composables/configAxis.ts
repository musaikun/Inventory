// 並び替え（軸 0・1）と棚卸の導線（ROUTE）の操作: 名前・分類先（場所）・品目の割り当て・品目の並び・割り当ての記憶。
// 状態は useConfig の品目リスト（config）。保存と記憶の上限は useConfig から受け取る（REF-001 で useConfig から移した）。

export const AXIS_NAME_MAX = 10   // 分類名の文字数上限
export const ROUTE = 2             // 棚卸の導線の axisIndex（並び替えの 0・1 とは別の枠）

/** 品目 → 分類先（場所）の名前の配列 */
type Tags = Record<string, string[]>

/** 軸の操作が読み書きする品目リストの項目 */
export interface AxisConfig {
  order: string[]
  /** 読み込みで中の値は確かめない（configTypes.ts） */
  categories: Record<string, unknown>
  categoryCodes: Record<string, unknown>
  axisNames: string[]
  axisGroupsA: string[]
  axisGroupsB: string[]
  axisGroupsR: string[]
  tagsA: Tags
  tagsB: Tags
  tagsR: Tags
  tagsArchiveA: Tags
  tagsArchiveB: Tags
  tagsArchiveR: Tags
  axisItemOrderA: string[]
  axisItemOrderB: string[]
  axisItemOrderR: string[]
  routeMore: string[]
}

/** 並び替え1つ分の今の状態（元に戻す用） */
export interface AxisLayout {
  axisIndex: number
  itemOrder: string[]
  groups: string[]
  tags: Tags
}

/** 数えた順で作った場所（上から歩く順） */
export interface CountPlace {
  name?: string
  items: string[]
}

export interface AxisDeps {
  config: AxisConfig
  /** 品目リストを保存する */
  save: () => void
  /** 割り当ての記憶を上限まで減らす */
  pruneArchive: () => void
}

// 汎用軸の名前を設定する（index: 0=軸A, 1=軸B）。空文字で未使用に戻す
// もう一方の軸と同じ名前は受け付けない（false を返す）。分類は名前でしか
// 見分けられず、同名だと並べ替えタブも振り分けページもどちらか分からなくなる
function setAxisName(ax: AxisDeps, index: number, name: string): boolean {
  if (index !== 0 && index !== 1) return false
  const arr = Array.isArray(ax.config.axisNames) ? [...ax.config.axisNames] : ['', '']
  const n = (name ?? '').trim().slice(0, AXIS_NAME_MAX)
  const other = (arr[index === 0 ? 1 : 0] ?? '').trim()
  if (n && n === other) return false
  arr[index] = n
  ax.config.axisNames = [arr[0] ?? '', arr[1] ?? '']
  ax.save()
  return true
}

// 品目に軸の値を設定する（axisIndex: 0=軸A, 1=軸B）。空で削除
function setItemTag(ax: AxisDeps, name: string, axisIndex: number, value: string): boolean {
  if (!ax.config.order.includes(name)) return false
  const map = axisIndex === 0 ? ax.config.tagsA : axisIndex === 1 ? ax.config.tagsB : null
  if (!map) return false
  const v = (value ?? '').trim()
  if (v) map[name] = [v]   // 編集モーダルは主グループを1つ設定（配列化）
  else   delete map[name]
  _syncArchive(ax, axisIndex, name)
  ax.save()
  return true
}

// 並び替え（軸）を丸ごと削除: 名前・グループ・割り当てをすべて消す
function clearAxis(ax: AxisDeps, axisIndex: number): boolean {
  if (axisIndex === ROUTE) {
    ax.config.tagsR = {}; ax.config.axisGroupsR = []; ax.config.tagsArchiveR = {}; ax.config.axisItemOrderR = []; ax.config.routeMore = []
    ax.save()
    return true
  }
  if (axisIndex !== 0 && axisIndex !== 1) return false
  const names = Array.isArray(ax.config.axisNames) ? [...ax.config.axisNames] : ['', '']
  names[axisIndex] = ''
  ax.config.axisNames = [names[0] ?? '', names[1] ?? '']
  if (axisIndex === 0) { ax.config.tagsA = {}; ax.config.axisGroupsA = []; ax.config.tagsArchiveA = {}; ax.config.axisItemOrderA = [] }
  else                 { ax.config.tagsB = {}; ax.config.axisGroupsB = []; ax.config.tagsArchiveB = {}; ax.config.axisItemOrderB = [] }
  ax.save()
  return true
}

// ── 汎用軸のグループ（場所・仕入先など）管理 ────────────────────────────────
function _axisList(ax: AxisDeps, axisIndex: number | undefined): string[] | null {
  return axisIndex === 0 ? ax.config.axisGroupsA : axisIndex === 1 ? ax.config.axisGroupsB : axisIndex === ROUTE ? ax.config.axisGroupsR : null
}
function _axisMap(ax: AxisDeps, axisIndex: number | undefined): Tags | null {
  return axisIndex === 0 ? ax.config.tagsA : axisIndex === 1 ? ax.config.tagsB : axisIndex === ROUTE ? ax.config.tagsR : null
}
function _archiveMap(ax: AxisDeps, axisIndex: number): Tags | null {
  return axisIndex === 0 ? ax.config.tagsArchiveA : axisIndex === 1 ? ax.config.tagsArchiveB : axisIndex === ROUTE ? ax.config.tagsArchiveR : null
}

// 割り当ての変更をアーカイブへ反映（品目名キーで永続記憶）
function _syncArchive(ax: AxisDeps, axisIndex: number, item: string): void {
  const map = _axisMap(ax, axisIndex), arch = _archiveMap(ax, axisIndex)
  if (!map || !arch) return
  const cur = map[item]
  if (Array.isArray(cur) && cur.length) arch[item] = [...cur]
  else delete arch[item]
  ax.pruneArchive()
}

// グループを追加（重複は無視）
function addAxisGroup(ax: AxisDeps, axisIndex: number, name: string): boolean {
  const n = (name ?? '').trim()
  const list = _axisList(ax, axisIndex)
  if (!n || !list) return false
  if (!list.includes(n)) { list.push(n); ax.save() }
  return true
}

// グループをリネーム（所属品目の配列も追従）
function renameAxisGroup(ax: AxisDeps, axisIndex: number, oldName: string, newName: string): boolean {
  const nn = (newName ?? '').trim()
  const list = _axisList(ax, axisIndex), map = _axisMap(ax, axisIndex)
  if (!nn || !list || !map) return false
  const idx = list.indexOf(oldName)
  if (idx < 0) return false
  if (nn !== oldName && list.includes(nn)) return false
  list[idx] = nn
  for (const item of Object.keys(map)) {
    const cur = map[item]
    if (Array.isArray(cur) && cur.includes(oldName)) {
      map[item] = [...new Set(cur.map(x => (x === oldName ? nn : x)))]
    }
  }
  ax.save()
  return true
}

// グループを削除（所属品目からそのグループを外す。空になれば「その他」）
function removeAxisGroup(ax: AxisDeps, axisIndex: number, name: string): boolean {
  const list = _axisList(ax, axisIndex), map = _axisMap(ax, axisIndex)
  if (!list || !map) return false
  const idx = list.indexOf(name)
  if (idx >= 0) list.splice(idx, 1)
  for (const item of Object.keys(map)) {
    const cur = map[item]
    if (!Array.isArray(cur)) continue
    const arr = cur.filter(x => x !== name)
    if (arr.length) map[item] = arr
    else            delete map[item]
  }
  ax.save()
  return true
}

// 削除したグループを元に戻す（Undo）。
// 名前・一覧での位置・所属していた品目の割り当てを、削除直前の状態へまとめて戻す。
// 追加的に動く: 同名グループが既にあれば作り直さず、割り当てだけを戻す。
// （消したあとに同じ名前を作り直した端末でも、Undo が二重のカードを生まないため）
function restoreAxisGroup(ax: AxisDeps, axisIndex: number, name: string, index = -1, items: string[] = []): boolean {
  const n = (name ?? '').trim()
  const list = _axisList(ax, axisIndex), map = _axisMap(ax, axisIndex)
  if (!n || !list || !map) return false
  if (!list.includes(n)) {
    const i = Number.isInteger(index) && index >= 0 ? Math.min(index, list.length) : list.length
    list.splice(i, 0, n)
  }
  for (const item of Array.isArray(items) ? items : []) {
    if (!ax.config.order.includes(item)) continue      // 削除後に消えた品目は戻さない
    const cur = map[item]
    const arr = Array.isArray(cur) ? [...cur] : []
    if (!arr.includes(n)) arr.push(n)
    map[item] = arr
    _syncArchive(ax, axisIndex, item)
  }
  ax.save()
  return true
}

// グループの並び順を上下に移動（dir: -1=上, +1=下）
function moveAxisGroup(ax: AxisDeps, axisIndex: number, name: string, dir: number): boolean {
  const list = _axisList(ax, axisIndex)
  if (!list) return false
  const i = list.indexOf(name)
  if (i < 0) return false
  const j = i + dir
  if (j < 0 || j >= list.length) return false
  list.splice(i, 1)
  list.splice(j, 0, name)
  ax.save()
  return true
}

// 1ジャンルをこの軸へコピー（同名グループを作り、そのジャンルの品目を割り当て）
// 追加的・冪等。戻り値=割り当てた品目数
function copyCategoryToAxis(ax: AxisDeps, axisIndex: number, category: string): number {
  const list = _axisList(ax, axisIndex), map = _axisMap(ax, axisIndex)
  const c = (category ?? '').trim()
  if (!list || !map || !c) return 0
  if (!list.includes(c)) list.push(c)
  let n = 0
  for (const item of ax.config.order) {
    if ((ax.config.categories?.[item] ?? '') !== c) continue
    const cur = map[item]
    const arr = Array.isArray(cur) ? [...cur] : []
    if (!arr.includes(c)) { arr.push(c); map[item] = arr }
    n++
  }
  ax.save()
  return n
}

// 現在のジャンル構成をこの軸へコピー（ジャンルと同名グループを作り、品目を割り当て）
// 追加的（既存の割り当ては消さない）・冪等
// 分類の名前（読み込みで中の値を確かめないので、数の分類は文字にする。分類先の名前は文字）
function _categoryOf(ax: AxisDeps, item: string): string { const c = ax.config.categories?.[item]; return c ? String(c) : '' }
function copyCategoriesToAxis(ax: AxisDeps, axisIndex: number): number | false {
  const list = _axisList(ax, axisIndex), map = _axisMap(ax, axisIndex)
  if (!list || !map) return false
  const cats = [...new Set(ax.config.order.map(it => _categoryOf(ax, it)).filter(Boolean))]
  cats.sort((a, b) => {
    const ca = ax.config.categoryCodes?.[a], cb = ax.config.categoryCodes?.[b]
    if (ca != null && cb != null) return Number(ca) - Number(cb)
    if (ca != null) return -1
    if (cb != null) return  1
    return a.localeCompare(b, 'ja')
  })
  for (const c of cats) if (!list.includes(c)) list.push(c)
  for (const item of ax.config.order) {
    const c = _categoryOf(ax, item)
    if (!c) continue
    const cur = map[item]
    const arr = Array.isArray(cur) ? [...cur] : []
    if (!arr.includes(c)) { arr.push(c); map[item] = arr }
  }
  ax.save()
  return cats.length
}

// 定義済みグループの並び順を指定配列で置き換える（ドラッグ確定用）
// names は displayGroups（定義済み＋孤立値）を許容し、定義済みの並び替えのみ反映。
// 定義済みを過不足なく含まない場合は拒否。
/**
 * 並び替え（軸）の品目の並び。軸の並び → 残りは order の順。今ある品目だけ
 */
function axisItemSequence(ax: AxisDeps, axisIndex: number): string[] {
  const own = (axisIndex === 0 ? ax.config.axisItemOrderA : axisIndex === 1 ? ax.config.axisItemOrderB : axisIndex === ROUTE ? ax.config.axisItemOrderR : null) ?? []
  const known = new Set(ax.config.order)
  const seq = [...new Set(own.filter(n => known.has(n)))]
  const inSeq = new Set(seq)
  for (const n of ax.config.order) if (!inSeq.has(n)) seq.push(n)
  return seq
}
function _setAxisItemOrder(ax: AxisDeps, axisIndex: number, seq: string[]): void {
  if (axisIndex === 0) ax.config.axisItemOrderA = seq
  else if (axisIndex === 1) ax.config.axisItemOrderB = seq
  else if (axisIndex === ROUTE) ax.config.axisItemOrderR = seq
}

/**
 * 分類先の中の並びを変える。渡した品目が軸の並びで今いる位置の集合へ、新しい順で置き直す
 * （他の分類先の並びは動かない）。品目全体の並び（order・ジャンル順の元）は触らない。
 *
 * @param names 並べ替えたい品目を、新しい順で
 */
function reorderAxisItems(ax: AxisDeps, axisIndex: number, names: string[]): boolean {
  if (axisIndex !== 0 && axisIndex !== 1 && axisIndex !== ROUTE) return false
  if (!Array.isArray(names) || names.length < 2) return false
  const seq = axisItemSequence(ax, axisIndex)
  const known = new Set(seq)
  const next = names.filter(n => known.has(n))
  if (next.length !== names.length || new Set(next).size !== next.length) return false
  const want = new Set(next)
  const slots: number[] = []
  for (const [i, n] of seq.entries()) if (want.has(n)) slots.push(i)
  for (const [i, slot] of slots.entries()) { const n = next[i]; if (n !== undefined) seq[slot] = n }
  _setAxisItemOrder(ax, axisIndex, seq)
  ax.save()
  return true
}

/** 並び替え（軸）の品目の並びを置き換える（今ある品目だけ。足りない品目は order の順で後ろ） */
function setAxisItemOrder(ax: AxisDeps, axisIndex: number, names: string[]): boolean {
  if (axisIndex !== 0 && axisIndex !== 1 && axisIndex !== ROUTE) return false
  if (!Array.isArray(names)) return false
  const known = new Set(ax.config.order)
  const seq = [...new Set(names.filter(n => known.has(n)))]
  const inSeq = new Set(seq)
  for (const n of ax.config.order) if (!inSeq.has(n)) seq.push(n)
  _setAxisItemOrder(ax, axisIndex, seq)
  ax.save()
  return true
}

/** 並び替え1つ分の今の状態（元に戻す用） */
function axisLayoutSnapshot(ax: AxisDeps, axisIndex: number): AxisLayout | null {
  const list = _axisList(ax, axisIndex), map = _axisMap(ax, axisIndex)
  if (!list || !map) return null
  return {
    axisIndex,
    itemOrder: axisItemSequence(ax, axisIndex),
    groups: [...list],
    tags: Object.fromEntries(Object.entries(map).map(([k, v]) => [k, [...v]])),
  }
}
function restoreAxisLayout(ax: AxisDeps, snap: AxisLayout | null | undefined): boolean {
  const list = _axisList(ax, snap?.axisIndex), map = _axisMap(ax, snap?.axisIndex)
  if (!snap || !list || !map) return false
  const cur = new Set(ax.config.order)
  _setAxisItemOrder(ax, snap.axisIndex, [...snap.itemOrder])
  list.splice(0, list.length, ...snap.groups)
  for (const k of Object.keys(map)) delete map[k]
  for (const [k, v] of Object.entries(snap.tags)) if (cur.has(k)) map[k] = [...v]
  for (const n of ax.config.order) _syncArchive(ax, snap.axisIndex, n)
  ax.save()
  return true
}

/**
 * 数えた順で作った場所を、並び替え1つへまとめて入れる。
 * places = [{ name, items }]（上から歩く順）。同じ品目が複数の場所にあれば両方に入れる。
 * 場所の順は places の順、既にあった分類先はその後ろに残す。
 */
function applyCountPlaces(ax: AxisDeps, axisIndex: number, places: CountPlace[]): boolean {
  const list = _axisList(ax, axisIndex), map = _axisMap(ax, axisIndex)
  if (!list || !map || !Array.isArray(places)) return false
  const cur = new Set(ax.config.order)
  const names = [...new Set(places.map(p => (p.name ?? '').trim()).filter(Boolean))]
  list.splice(0, list.length, ...names, ...list.filter(g => !names.includes(g)))
  const next: Tags = {}
  for (const p of places) {
    const g = (p.name ?? '').trim()
    if (!g) continue
    for (const it of p.items) {
      if (!cur.has(it)) continue
      const gs = next[it] ?? []
      next[it] = gs
      if (!gs.includes(g)) gs.push(g)
    }
  }
  for (const [it, gs] of Object.entries(next)) { map[it] = gs; _syncArchive(ax, axisIndex, it) }
  ax.save()
  return true
}

function setAxisGroupOrder(ax: AxisDeps, axisIndex: number, names: string[]): boolean {
  const list = _axisList(ax, axisIndex)
  if (!list || !Array.isArray(names)) return false
  const cur  = new Set(list)
  const next = names.filter(n => cur.has(n))
  if (next.length !== list.length || new Set(next).size !== list.length) return false
  list.splice(0, list.length, ...next)
  ax.save()
  return true
}

// グループを先頭へ移動
function moveAxisGroupToTop(ax: AxisDeps, axisIndex: number, name: string): boolean {
  const list = _axisList(ax, axisIndex)
  if (!list) return false
  const i = list.indexOf(name)
  if (i <= 0) return false
  list.splice(i, 1)
  list.unshift(name)
  ax.save()
  return true
}

// 1品目を1グループへ追加（多ロケーション・重複は無視）
function addItemToGroup(ax: AxisDeps, axisIndex: number, item: string, group: string): boolean {
  const map = _axisMap(ax, axisIndex)
  const g = (group ?? '').trim()
  if (!map || !g || !ax.config.order.includes(item)) return false
  const cur = map[item]
  const arr = Array.isArray(cur) ? [...cur] : []
  if (!arr.includes(g)) { arr.push(g); map[item] = arr; _syncArchive(ax, axisIndex, item); ax.save() }
  return true
}

// 何品目もまとめて1グループへ入れる（保存は1回。1件ずつだと600品目で数秒固まる・User報告 2026-10-10）
function addItemsToGroup(ax: AxisDeps, axisIndex: number, items: string[], group: string): number {
  const map = _axisMap(ax, axisIndex), arch = _archiveMap(ax, axisIndex)
  const g = (group ?? '').trim()
  if (!map || !arch || !g || !Array.isArray(items)) return 0
  const known = new Set(ax.config.order)
  let n = 0
  for (const item of items) {
    if (!known.has(item)) continue
    const cur = map[item]
    const arr = Array.isArray(cur) ? [...cur] : []
    if (arr.includes(g)) continue
    arr.push(g); map[item] = arr; arch[item] = [...arr]; n++
  }
  if (n) { ax.pruneArchive(); ax.save() }
  return n
}

// 1品目を1グループから外す（空になれば「その他」）
function removeItemFromGroup(ax: AxisDeps, axisIndex: number, item: string, group: string): boolean {
  const map = _axisMap(ax, axisIndex)
  const cur = map?.[item]
  if (!map || !Array.isArray(cur)) return false
  const g = (group ?? '').trim()
  const arr = cur.filter(x => x !== g)
  if (arr.length) map[item] = arr
  else            delete map[item]
  _syncArchive(ax, axisIndex, item)
  // 導線: どの場所にも無くなったら「まだ他にある」も外す（未振り分けに戻るので印は要らない）
  if (axisIndex === ROUTE && !arr.length) ax.config.routeMore = (ax.config.routeMore ?? []).filter(n => n !== item)
  ax.save()
  return true
}

// ── 導線の「まだ他の場所にもある」（User決定 2026-10-30）────────────────
// 1か所目に入れたら済み。2か所以上にある品目だけ「まだ」にすると、場所があっても未振り分けに残る
function setRouteMore(ax: AxisDeps, item: string, more: boolean): boolean {
  if (!ax.config.order.includes(item)) return false
  const cur = ax.config.routeMore ?? []
  const has = cur.includes(item)
  if (more && !has) ax.config.routeMore = [...cur, item]
  else if (!more && has) ax.config.routeMore = cur.filter(n => n !== item)
  else return true
  ax.save()
  return true
}

/**
 * 並び替え（0・1）を導線へ移す（「保管場所」などを作っていた店・1回だけ訊く）。
 * 場所・割り当て・並び・記憶をそのまま導線へ写し、並び替えからは消す。導線が既にあれば何もしない
 */
function moveAxisToRoute(ax: AxisDeps, axisIndex: number): boolean {
  if (axisIndex !== 0 && axisIndex !== 1) return false
  if ((ax.config.axisGroupsR ?? []).length) return false
  const A = axisIndex === 0
  const tags = A ? ax.config.tagsA : ax.config.tagsB
  const list = [...(A ? ax.config.axisGroupsA : ax.config.axisGroupsB)]
  for (const gs of Object.values(tags)) for (const g of gs ?? []) if (!list.includes(g)) list.push(g)   // 一覧に無い割り当ても場所にする
  ax.config.axisGroupsR    = list
  ax.config.tagsR          = Object.fromEntries(Object.entries(tags).map(([k, v]) => [k, [...v]]))
  ax.config.axisItemOrderR = [...(A ? ax.config.axisItemOrderA : ax.config.axisItemOrderB)]
  ax.config.tagsArchiveR   = Object.fromEntries(Object.entries(A ? ax.config.tagsArchiveA : ax.config.tagsArchiveB).map(([k, v]) => [k, [...v]]))
  ax.config.routeMore      = []
  return clearAxis(ax, axisIndex)
}

// 複数品目をグループへ一括追加（group が空なら各品目の割り当てを全解除＝その他）
function assignItemsToGroup(ax: AxisDeps, axisIndex: number, items: string[], group: string): boolean {
  const map = _axisMap(ax, axisIndex)
  if (!map || !Array.isArray(items)) return false
  const g = (group ?? '').trim()
  for (const item of items) {
    if (!ax.config.order.includes(item)) continue
    if (!g) { delete map[item]; _syncArchive(ax, axisIndex, item); continue }
    const cur = map[item]
    const arr = Array.isArray(cur) ? [...cur] : []
    if (!arr.includes(g)) arr.push(g)
    map[item] = arr
    _syncArchive(ax, axisIndex, item)
  }
  ax.save()
  return true
}

/** 品目リストの状態と保存を束ねた操作（返す関数はどれも config を書き換えて保存する） */
export function createAxisOps(deps: AxisDeps) {
  const bind = <A extends unknown[], R>(f: (ax: AxisDeps, ...a: A) => R) => (...a: A): R => f(deps, ...a)
  return {
    setAxisName: bind(setAxisName), setItemTag: bind(setItemTag), clearAxis: bind(clearAxis),
    addAxisGroup: bind(addAxisGroup), renameAxisGroup: bind(renameAxisGroup), removeAxisGroup: bind(removeAxisGroup), restoreAxisGroup: bind(restoreAxisGroup), moveAxisGroup: bind(moveAxisGroup), moveAxisGroupToTop: bind(moveAxisGroupToTop), setAxisGroupOrder: bind(setAxisGroupOrder),
    copyCategoryToAxis: bind(copyCategoryToAxis), copyCategoriesToAxis: bind(copyCategoriesToAxis),
    axisItemSequence: bind(axisItemSequence), reorderAxisItems: bind(reorderAxisItems), setAxisItemOrder: bind(setAxisItemOrder), axisLayoutSnapshot: bind(axisLayoutSnapshot), restoreAxisLayout: bind(restoreAxisLayout), applyCountPlaces: bind(applyCountPlaces),
    addItemToGroup: bind(addItemToGroup), addItemsToGroup: bind(addItemsToGroup), removeItemFromGroup: bind(removeItemFromGroup), assignItemsToGroup: bind(assignItemsToGroup),
    setRouteMore: bind(setRouteMore), moveAxisToRoute: bind(moveAxisToRoute),
  }
}
