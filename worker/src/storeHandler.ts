// ── 店舗コード方式 データ永続化 API（Cloudflare D1）────────────────────────────

import { applyConfigPatch } from '../../shared/configPatch.js'
import { readConfig, configWritePlan, configSplitMode } from './configStore.js'
import { batchWithLog } from './changeLog.js'
import { _now } from './workerUtils.js'
import { MAX_CONFIG_TOTAL_BYTES, ROUTE_KEYS } from './constants.js'
import { jsonByteLength } from './validate.js'
import { entitlement } from './entitlements.js'
import { _configTooLarge } from './storeLimits.js'
import { getField, dotField, spreadOf, entriesOf } from './unknownField.js'
import type { ConfigRead } from './configStore.js'
import type { StoreRow, StoreConfigRow } from './d1Rows.js'
export { setDebugErrors } from './storeLimits.js'
export {
  TASK_ASSIGN, TASK_PROGRESS, TASK_CATEGORY,
  handleTasksGet, handleTaskUpsert, handleTaskMark, handleTaskNoteAdd, handleTaskNotesGet,
} from './taskStore.js'
export { handleRoomResult } from './resultView.js'
export {
  handleHistoryGet, handleHistoryGetOne, historySnapshotStatement, sessionSnapshotStatement, completionClaimGuard,
  completionClaimExists, historyStampStatement, readStampResult, handleHistoryPost, handleHistoryDelete,
} from './historyStore.js'
export { handleInventoryGet, mergeInventoryPayload, clampInventoryTimes, handleInventoryPut } from './inventoryStore.js'
export { handleOrdersGet, handleOrderCreate, handleOrderDelete } from './orderStore.js'
export { handleMovementsGet, handleMovementCreate, handleMovementDelete } from './movementStore.js'
export {
  handleSessionsGet, handleSessionCreate, handleSessionDelete, DISCARD_KEEP_MS, purgeExpiredDiscarded,
  handlePurgeUnfinished, handleDiscardedList, handleSessionRestore, handleSessionLinesGet, handleSessionUpdate,
} from './sessionStore.js'
export { auditInsertStatements, auditRowFromEntry, handleAuditAppend, handleAuditGet } from './auditStore.js'
export { handleSessionComplete } from './sessionComplete.js'

type Obj = Record<string, unknown>
/** 書けたときだけ効かせる条件（同じ batch の記録の文へ渡す） */
type WriteGuard = { sql: string, binds: readonly unknown[] }
/** 設定の変更の記録の文を作る（index.js の _configLogFor） */
type ConfigLogFor = (prev: unknown, next: unknown, guard: WriteGuard) => D1PreparedStatement[]

// GET /store/:code
export async function handleStoreGet(db: D1Database, code: string) {
  const row = await db.prepare(
    'SELECT shop_code, active_room, created_at, plan FROM stores WHERE shop_code = ? AND deleted_at IS NULL AND deletion_pending_at IS NULL'
  ).bind(code).first<Pick<StoreRow, 'shop_code' | 'active_room' | 'created_at' | 'plan'>>()
  if (!row) return null
  return { shopCode: row.shop_code, activeRoom: row.active_room ?? null, createdAt: row.created_at, ...entitlement(row) }
}

// GET /store/:code/config
// 塊と品目ごとの行は configStore.js が組み立てる（CAP-001 段2）
export async function handleConfigGet(db: D1Database, code: string): Promise<unknown> {
  return (await readConfig(db, code)).config
}

/** 設定と版番号（SYNC-1b）。版の列が無い（マイグレーション前の）D1 では 0 */
export async function handleConfigGetVersioned(db: D1Database, code: string) {
  const { config, version, split } = await readConfig(db, code)
  return { config, version, split }
}

/**
 * 設定の行を書く文。初めてなら足し、あれば読んだ版のときだけ直す。
 * 列（write_id・items_split）が無い古い D1 では、その列を書かない
 */
function _configWrite(
  db: D1Database, { code, first, writeId, schema, version, now }: { code: string, first: boolean, writeId: string | null, schema: boolean, version: number, now: string },
  plan: { json: string, split: number },
): D1PreparedStatement {
  if (first) {
    if (writeId) {
      return db.prepare('INSERT INTO store_configs (shop_code, config_json, updated_at, version, items_split, write_id) VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(shop_code) DO NOTHING')
        .bind(code, plan.json, now, plan.split, writeId)
    }
    return schema
      ? db.prepare('INSERT INTO store_configs (shop_code, config_json, updated_at, version, items_split) VALUES (?, ?, ?, 1, ?) ON CONFLICT(shop_code) DO NOTHING')
        .bind(code, plan.json, now, plan.split)
      : db.prepare('INSERT INTO store_configs (shop_code, config_json, updated_at, version) VALUES (?, ?, ?, 1) ON CONFLICT(shop_code) DO NOTHING')
        .bind(code, plan.json, now)
  }
  if (writeId) {
    return db.prepare('UPDATE store_configs SET config_json = ?, updated_at = ?, version = version + 1, items_split = ?, write_id = ? WHERE shop_code = ? AND version = ?')
      .bind(plan.json, now, plan.split, writeId, code, version)
  }
  return schema
    ? db.prepare('UPDATE store_configs SET config_json = ?, updated_at = ?, version = version + 1, items_split = ? WHERE shop_code = ? AND version = ?')
      .bind(plan.json, now, plan.split, code, version)
    : db.prepare('UPDATE store_configs SET config_json = ?, updated_at = ?, version = version + 1 WHERE shop_code = ? AND version = ?')
      .bind(plan.json, now, code, version)
}

/** この保存が書けたかを確かめる文（write_id があればそれ、無ければ版＋時刻） */
const _configGuard = (code: string, writeId: string | null, version: number, now: string): WriteGuard => (writeId
  ? { sql: 'SELECT 1 FROM store_configs WHERE shop_code = ? AND write_id = ?', binds: [code, writeId] }
  : { sql: 'SELECT 1 FROM store_configs WHERE shop_code = ? AND version = ? AND updated_at = ?', binds: [code, version + 1, now] })

/** 今の設定に差分を重ねる。品目の ID は消さない（丸ごとの保存と同じ・ITEM-001） */
function _patched(prev: unknown, patch: unknown): Obj {
  const patched = applyConfigPatch(prev, patch)
  if (getField(prev, 'itemIds') && patched.itemIds) patched.itemIds = mergeItemIds(getField(prev, 'itemIds'), patched.itemIds)
  return patched
}

/**
 * PUT /store/:code/config（差分・SYNC-1b）。今の設定に差分を重ね、版を1つ進める。
 * 同時に2つ来ても片方を消さないよう、読んだ版のままのときだけ書く（違えば読み直して重ね直す）。
 * check は権限・金額の確かめ（next を直して返す。断るときは { _deny: Response }）
 */
let _writeIdCol = true   // store_configs.write_id（migration 0048）があるか。無いと分かったら版＋時刻で確かめる
export async function handleConfigPatch(
  db: D1Database, code: string, patch: unknown, check: (prev: unknown, next: Obj) => Promise<unknown>,
  { logFor = null }: { logFor?: ConfigLogFor | null } = {},
) {
  if (jsonByteLength(patch) > MAX_CONFIG_TOTAL_BYTES) return { _status: 413, code: 'config_too_large', error: 'データサイズが大きすぎます' }
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await readConfig(db, code, { forWrite: true })
    const { config, version } = current
    const prev = config ?? {}
    const checked = await check(prev, _patched(prev, patch))
    const deny = getField(checked, '_deny')
    if (deny) return { _deny: deny }
    const next = checked
    const now = _now()
    // この保存が書けたときだけ、品目ごとの行と変更の記録を書く（同じ batch・DATA-001）。
    // 書けたかは、この保存だけの印（write_id・migration 0048）で確かめる。版＋時刻だと、同じミリ秒に重なった
    // 負けた保存の行まで書いてしまう（2026-12-03 に見つけた）。0048 の前の D1 では版＋時刻のまま
    const writeId = current.schema && _writeIdCol ? crypto.randomUUID() : null
    const guard = _configGuard(code, writeId, version, now)
    const plan = configWritePlan(db, code, next, current, guard)
    const big = _configTooLarge(plan.json, plan.split ? next : undefined)
    if (big) return big
    const write = _configWrite(db, { code, first: config === null, writeId, schema: !!current.schema, version, now }, plan)
    const logs = logFor ? logFor(prev, next, guard) : []
    let res: D1Result | undefined
    try {
      [res] = await batchWithLog(db, [write, ...plan.stmts], logs)
    } catch (e) {
      // 0048 の前の D1（write_id の列が無い）: 版＋時刻の確かめ方で書き直す
      if (writeId && /write_id/i.test(String(getField(e, 'message') ?? e))) { _writeIdCol = false; continue }
      throw e
    }
    if ((res?.meta?.changes ?? 0) > 0) return { ok: true, version: version + 1, prevVersion: version, config: next, prevConfig: prev }
  }
  return { _status: 409, code: 'config_busy', error: '設定の保存が重なりました。少ししてからもう一度保存してください' }
}

/**
 * 毎時の定期処理: 設定の置き方を今のモード（CONFIG_SPLIT）へ少しずつそろえる（CAP-001 段2）。
 * on なら塊の店を行へ移し、dual・off なら行へ移した店を塊へ戻す（古い Worker へ戻せるように）。
 * 中身は変えずに書き直すだけ（版は進む。端末は次の保存で最新に重ね直す）。
 */
export async function moveConfigSplit(db: D1Database, { limit = 50 }: { limit?: number } = {}): Promise<{ moved: number }> {
  const want = configSplitMode() === 'on' ? 1 : 0
  let rows: Pick<StoreConfigRow, 'shop_code'>[]
  try {
    rows = (await db.prepare('SELECT shop_code FROM store_configs WHERE items_split = ? LIMIT ?').bind(1 - want, limit).all<Pick<StoreConfigRow, 'shop_code'>>()).results ?? []
  } catch { return { moved: 0 } }   // 0046 の前
  let moved = 0
  for (const { shop_code: code } of rows) {
    try {
      const r = await handleConfigPatch(db, code, {}, async (prev, next) => next)
      if ('ok' in r && r.ok) moved++
    } catch (e) {
      console.warn(JSON.stringify({ event: 'config-split-move-failed', error: String(getField(e, 'message') ?? e) }))
    }
  }
  return { moved }
}

// 品目の ID の表を重ねる（ITEM-001）。送られた対応を正とし、前の対応は残す。
// ただし名前を変えて ID が別の名前へ移ったものは、古い名前の対応を落とす（同じ名前で作り直した品目に古い ID を渡さない）
export function mergeItemIds(prev: unknown, next: unknown): Obj {
  const moved = new Set(entriesOf(next).map(([, id]) => id))
  const keep = entriesOf(prev).filter(([n, id]) => !moved.has(id) || getField(next, n) === id)
  return { ...Object.fromEntries(keep), ...spreadOf(next) }
}

const _isMap = (v: unknown): boolean => !!v && typeof v === 'object' && !Array.isArray(v)

/** 知らない古い端末の保存で、前の値（写真・品目の ID・統合・包装・導線）を消さない */
function _keepUnknownKeys(body: unknown, prev: unknown, { lacksImages, lacksRoute, hasIds }: { lacksImages: boolean, lacksRoute: boolean, hasIds: boolean }): unknown {
  const prevImages = getField(prev, 'images')
  if (lacksImages && prevImages && typeof prevImages === 'object' && !Array.isArray(prevImages)) body = { ...spreadOf(body), images: prevImages }
  const prevItemIds = getField(prev, 'itemIds')
  const prevIds = prevItemIds && typeof prevItemIds === 'object' && !Array.isArray(prevItemIds) ? prevItemIds : null
  if (prevIds) body = { ...spreadOf(body), itemIds: hasIds ? mergeItemIds(prevIds, getField(body, 'itemIds')) : prevIds }
  // 統合の付け替え・「別の品目」の組（ITEM-001 I-5）: 知らない古い端末の保存では前の値を残す。知っている端末の値が正（元に戻すで消えるため重ねない）
  if (getField(body, 'itemAliases') === undefined && getField(prev, 'itemAliases') !== undefined) body = { ...spreadOf(body), itemAliases: getField(prev, 'itemAliases') }
  if (getField(body, 'notDuplicates') === undefined && getField(prev, 'notDuplicates') !== undefined) body = { ...spreadOf(body), notDuplicates: getField(prev, 'notDuplicates') }
  // 包装（ケース・間の単位・＋−の増え方・D-050）: 知らない古い端末の保存では前の値を残す
  if (getField(body, 'packs') === undefined && getField(prev, 'packs') !== undefined) body = { ...spreadOf(body), packs: getField(prev, 'packs') }
  if (lacksRoute && Array.isArray(getField(prev, 'axisGroupsR'))) {
    const withRoute = spreadOf(body)
    for (const k of ROUTE_KEYS) if (getField(prev, k) !== undefined) withRoute[k] = getField(prev, k)
    body = withRoute
  }
  return body
}

// PUT /store/:code/config
export async function handleConfigPut(db: D1Database, code: string, body: unknown, { logFor = null }: { logFor?: ConfigLogFor | null } = {}) {
  let prevSaved: unknown = null
  let current: Pick<ConfigRead, 'schema' | 'rows'> = { schema: false, rows: null }
  if (jsonByteLength(body) > MAX_CONFIG_TOTAL_BYTES) return { _status: 413, code: 'config_too_large', error: 'データサイズが大きすぎます' }
  // 写真（images）を知らない古い端末（更新前の PWA）の保存で、写真の割り当てを消さない。
  // 新しい端末は写真が0枚でも `images: {}` を送るので、キーが無いときだけ前の値を引き継ぐ。
  // 導線（axisGroupsR ほか・2026-10-30）も同じ。導線を知らない端末の保存で消さない。
  const lacksImages = getField(body, 'images') === undefined, lacksRoute = !Array.isArray(getField(body, 'axisGroupsR'))
  const hasIds = _isMap(getField(body, 'itemIds'))
  // 品目の ID（ITEM-001）は消さない: 知らない古い端末の保存では前の値を残し、知っている端末の保存は前の値に重ねる
  // （消した品目の ID も残すため、送られてこなかった対応を落とさない）
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    try {
      const read = await readConfig(db, code, { forWrite: true })
      current = read
      const prev = read.config
      prevSaved = prev
      body = _keepUnknownKeys(body, prev, { lacksImages, lacksRoute, hasIds })
    } catch { /* 前の値が読めなければそのまま保存する */ }
  }
  const now = _now()
  if (body && typeof body === 'object' && '_version' in body) { const rest = spreadOf(body); delete rest._version; body = rest }
  // 品目ごとの行と変更の記録は、この保存が書けたときだけ（同じ batch・DATA-001・CAP-001 段2）
  const guard: WriteGuard = { sql: 'SELECT 1 FROM store_configs WHERE shop_code = ? AND updated_at = ?', binds: [code, now] }
  const plan = configWritePlan(db, code, body, current, guard)
  const big = _configTooLarge(plan.json, plan.split ? body : undefined)
  if (big) return big
  try {
    // 丸ごとの保存（古い端末）も版を進める（差分で保存する端末が、置き換わったことに気づけるように）
    const write = current.schema
      ? db.prepare(`
        INSERT INTO store_configs (shop_code, config_json, updated_at, version, items_split) VALUES (?, ?, ?, 1, ?)
        ON CONFLICT(shop_code) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at, version = store_configs.version + 1, items_split = excluded.items_split
      `).bind(code, plan.json, now, plan.split)
      : db.prepare(`
        INSERT INTO store_configs (shop_code, config_json, updated_at, version) VALUES (?, ?, ?, 1)
        ON CONFLICT(shop_code) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at, version = store_configs.version + 1
      `).bind(code, plan.json, now)
    const logs = logFor ? logFor(prevSaved ?? {}, body, guard) : []
    await batchWithLog(db, [write, ...plan.stmts], logs)
  } catch (e) {
    if (!/version/i.test(String(getField(e, 'message') ?? e))) throw e
    // 版の列が無い（マイグレーション前）D1
    await db.prepare(`
      INSERT INTO store_configs (shop_code, config_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(shop_code) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at
    `).bind(code, JSON.stringify(body), now).run()
  }
  return { ok: true }
}

// PUT /store/:code/room  body: { roomCode: string | null }
export async function handleRoomUpdate(db: D1Database, code: string, body: unknown) {
  await db.prepare(
    'UPDATE stores SET active_room = ?, updated_at = ? WHERE shop_code = ? AND deleted_at IS NULL AND deletion_pending_at IS NULL'
  )
    .bind(dotField(body, 'roomCode') ?? null, _now(), code).run()
  return { ok: true }
}
