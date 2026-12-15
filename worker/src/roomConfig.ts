// ルーム（RoomDO）が保存・中継する値の形をそろえる純粋な関数（品目リストの設定・発注の予定・品目の備考・ホストの判定）
import { MAX_INGREDIENT_LEN, MAX_DEVICE_NAME_LEN, ROUTE_KEYS } from './constants.js'
import { clampClientMs } from './workerUtils.js'   // 端末の時刻は未来すぎれば今（CLOCK-001）
import { getField, dotField, setField, entriesOf } from './unknownField.js'

// 品目の備考（棚卸・発注とも、そのセッションの中だけ）の上限
export const MAX_NOTE_LEN = 200

export interface RoomNote { text: string, by: string, at: number }

// 備考の正規化 { [item]: { text, by, at } }。壊れた値・長すぎる値は落とす
export function normNotes(src: unknown, now: number = Date.now()): Record<string, RoomNote> {
  // 品目名をキーにする表なので原型を持たせない（__proto__ の備考も残す・BUG-008）
  const out: Record<string, RoomNote> = {}
  Object.setPrototypeOf(out, null)
  if (!src || typeof src !== 'object') return out
  for (const [k, v] of entriesOf(src)) {
    const raw = getField(v, 'text')
    if (String(k).length > MAX_INGREDIENT_LEN || typeof raw !== 'string') continue
    const text = raw.trim().slice(0, MAX_NOTE_LEN)
    if (!text) continue
    out[k] = { text, by: String(getField(v, 'by') ?? '').slice(0, MAX_DEVICE_NAME_LEN), at: clampClientMs(getField(v, 'at'), now) }
  }
  return out
}

// 発注スケジュールの正規化（client services/orderScheduleUtil の normalizeSchedules と
// 一致させること）。仕入先ごとに曜日・締切が違うため配列で持つ。
//   [{ id, name, days: 0..6 の整数配列, deadline: 'HH:MM' }]、最大 MAX_ORDER_SCHEDULES 件。
// 曜日が空の行は捨てる。legacy = 旧・単一形式 { days, deadline }。
const MAX_ORDER_SCHEDULES = 5
const SCHEDULE_NAME_MAX = 20

export interface OrderSchedule { id: string, name: string, days: number[], deadline: unknown }

function _normSchedule(s: unknown, index: number): OrderSchedule {
  const rawDays = getField(s, 'days')
  const days = Array.isArray(rawDays)
    ? [...new Set(rawDays.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b)
    : []
  const rawDeadline = getField(s, 'deadline')
  // test は文字にしてから見る（JS と同じ）。通ったら元の値をそのまま持つ
  const deadline = /^\d{1,2}:\d{2}$/.test(String(rawDeadline || '')) ? rawDeadline : ''
  const name = String(getField(s, 'name') ?? '').trim().slice(0, SCHEDULE_NAME_MAX)
  const rawId = getField(s, 'id')
  const id = typeof rawId === 'string' && rawId ? rawId : `sch_${index}`
  return { id, name, days, deadline }
}

function _normSchedules(list: unknown, legacy: unknown): OrderSchedule[] {
  const legacyDays = legacy ? getField(legacy, 'days') : undefined
  const src: unknown[] = Array.isArray(list) && list.length ? list
    : (legacy && Array.isArray(legacyDays) && legacyDays.length ? [legacy] : [])
  const out: OrderSchedule[] = []
  const seen = new Set<string>()
  for (const s of src) {
    const n = _normSchedule(s, out.length)
    if (!n.days.length) continue
    if (seen.has(n.id)) n.id = `sch_${out.length}`
    seen.add(n.id)
    out.push(n)
    if (out.length >= MAX_ORDER_SCHEDULES) break
  }
  return out
}

// ホスト権限を（再）発行してよいかの判定。純関数・テスト容易化のため抽出。
// protectedStore = PIN設定済み店舗（D1認証で守る）。この場合トポロジ（空室・同端末・
// 他ホスト不在）は信用せず、D1トークンの検証結果 authOk のみで判断する。
// レガシー店舗（PIN未設定）は後方互換で従来のトポロジ判定を維持する。
//   ① 空室（再初期化） ② 同一 deviceId のホスト残存（本人のオフライン復帰）
//   ③ 他にホスト権限を持つ接続が無い（ホスト不在ルームの引き継ぎ）
export function canGrantHost({ protectedStore, authOk, isEmpty, sameDeviceHost, anyVerifiedHost }: {
  protectedStore: unknown, authOk: unknown, isEmpty: unknown, sameDeviceHost: unknown, anyVerifiedHost: unknown,
}): unknown {
  if (protectedStore) return authOk === true
  return isEmpty || sameDeviceHost || !anyVerifiedHost
}

const _isPlainObj = (v: unknown): boolean => !!v && typeof v === 'object' && !Array.isArray(v)

// 品目リスト設定として保存・中継する全フィールドを一箇所で正規化する。
// App.vue の getter（registerConfigGetter）が送る全フィールドと1:1で対応させること。
// ここに列挙漏れがあると、ホストの品目更新でゲスト側の軸/非表示等が消える。
// src は端末から来た値。src.x と同じく読む（null なら JS と同じく投げる）
export function normalizeConfig(src: unknown = {}): Record<string, unknown> {
  const g = (k: string): unknown => dotField(src, k)
  const images = g('images'), orderAssumptions = g('orderAssumptions'), importExcluded = g('importExcluded')
  const itemAdded = g('itemAdded'), itemIds = g('itemIds'), itemAliases = g('itemAliases'), packs = g('packs')
  const axisGroupsR = g('axisGroupsR'), hideCandidates = g('hideCandidates')
  return {
    order:         Array.isArray(g('order')) ? g('order') : [],
    isCustom:      !!g('isCustom'),
    units:         g('units')         ?? {},
    prices:        g('prices')        ?? {},
    categories:    g('categories')    ?? {},
    codes:         g('codes')         ?? {},
    categoryCodes: g('categoryCodes') ?? {},
    prevMonths:    g('prevMonths')    ?? {},
    lotSizes:      g('lotSizes')      ?? {},
    reorderPoints: g('reorderPoints') ?? {},
    replenishTargets: g('replenishTargets') ?? {},
    images:        images && typeof images === 'object' && !Array.isArray(images) ? images : {},
    orderSchedules: _normSchedules(g('orderSchedules'), g('orderSchedule')),
    // 値の検証は受け取った端末（normalizeAssumptions）が行う。ここは形だけ守って中継する。
    orderAssumptions: _isPlainObj(orderAssumptions) ? orderAssumptions : null,
    importExcluded: importExcluded && typeof importExcluded === 'object' && Array.isArray(getField(importExcluded, 'rows'))
      ? importExcluded : null,
    dictionary:    g('dictionary')    ?? {},
    manualItems:   Array.isArray(g('manualItems')) ? g('manualItems') : [],
    // 手で足した品目の記録（いつ・どのセッションで）。無い（古い端末）なら送らない＝受けた端末が手元の記録を残す
    ...(_isPlainObj(itemAdded) ? { itemAdded } : {}),
    // 品目名 → 変わらない ID（ITEM-001）。無い（古い端末）なら送らない＝受けた端末が手元の対応を残す
    ...(_isPlainObj(itemIds) ? { itemIds } : {}),
    // 統合の付け替え・「別の品目」の組（ITEM-001 I-5）。無い（古い端末）なら送らない
    ...(_isPlainObj(itemAliases) ? { itemAliases } : {}),
    ...(Array.isArray(g('notDuplicates')) ? { notDuplicates: g('notDuplicates') } : {}),
    // 包装（ケース・間の単位・＋−の増え方・D-050）。無い（古い端末）なら送らない＝受けた端末が手元の値を残す
    ...(_isPlainObj(packs) ? { packs } : {}),
    axisNames:     Array.isArray(g('axisNames')) ? g('axisNames') : ['', ''],
    tagsA:         g('tagsA')         ?? {},
    tagsB:         g('tagsB')         ?? {},
    axisGroupsA:   Array.isArray(g('axisGroupsA')) ? g('axisGroupsA') : [],
    axisGroupsB:   Array.isArray(g('axisGroupsB')) ? g('axisGroupsB') : [],
    // 並び替え（軸）ごとの品目の並び。無い（古い端末）なら送らない＝受けた端末が今の並びから作る
    ...(Array.isArray(g('axisItemOrderA')) ? { axisItemOrderA: g('axisItemOrderA') } : {}),
    ...(Array.isArray(g('axisItemOrderB')) ? { axisItemOrderB: g('axisItemOrderB') } : {}),
    // 棚卸の導線（3つ目の枠・2026-10-30）。無い（古い端末）なら送らない＝前の値を keepImagesFromPrevious で引き継ぐ
    ...(Array.isArray(axisGroupsR) ? {
      axisGroupsR,
      tagsR: _isPlainObj(g('tagsR')) ? g('tagsR') : {},
      axisItemOrderR: Array.isArray(g('axisItemOrderR')) ? g('axisItemOrderR') : [],
      tagsArchiveR: _isPlainObj(g('tagsArchiveR')) ? g('tagsArchiveR') : {},
      routeMore: Array.isArray(g('routeMore')) ? g('routeMore') : [],
    } : {}),
    // 削除した品目名（次の取込で聞くため）。無い（古い端末）なら送らない
    ...(Array.isArray(g('deletedItems')) ? { deletedItems: g('deletedItems') } : {}),
    hiddenItems:   Array.isArray(g('hiddenItems')) ? g('hiddenItems') : [],
    hiddenAuto:    Array.isArray(g('hiddenAuto')) ? g('hiddenAuto') : [],
    hiddenAt:      g('hiddenAt')      ?? {},
    // 非表示の候補（D-067）。無い（古い端末）なら送らない
    ...(_isPlainObj(hideCandidates) ? { hideCandidates } : {}),
    tagsArchiveA:  g('tagsArchiveA') ?? {},
    tagsArchiveB:  g('tagsArchiveB') ?? {},
  }
}

/**
 * 写真（images）を知らない古い端末が送った config で、写真の割り当てを消さない。
 * 新しい端末は写真を全部外しても `images: {}` を送るので、キーが無いのは古い端末だけ。
 * 導線（axisGroupsR ほか）も同じ。新しい端末は導線が無くても `axisGroupsR: []` を送る。
 */
export function keepImagesFromPrevious<T>(next: T, src: unknown, prev: unknown): T {
  const srcImages = src ? getField(src, 'images') : undefined
  const has = src && typeof srcImages === 'object' && srcImages !== null && !Array.isArray(srcImages)
  const prevImages = prev ? getField(prev, 'images') : undefined
  if (!has && prev && typeof prevImages === 'object' && prevImages && !Array.isArray(prevImages)) {
    setField(next, 'images', prevImages)
  }
  if (!Array.isArray(getField(src, 'axisGroupsR')) && prev && Array.isArray(getField(prev, 'axisGroupsR'))) {
    for (const k of ROUTE_KEYS) if (getField(prev, k) !== undefined) setField(next, k, getField(prev, k))
  }
  return next
}
