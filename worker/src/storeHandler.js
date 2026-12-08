// ── 店舗コード方式 データ永続化 API（Cloudflare D1）────────────────────────────

import { applyConfigPatch } from '../../shared/configPatch.js'
import { readConfig, configWritePlan, configSplitMode } from './configStore.js'
import { batchWithLog, logStatements } from './changeLog.js'
import { itemIdMapJson, itemIdFromMapSql } from './itemId.js'
import { canUnmark } from '../../shared/taskRights.js'
import { dayJst } from './taskWrite.js'
import { inventoryLineStatements } from './inventoryLines.js'
import { _now, clampClientMs, clampClientIso } from './workerUtils.js'
import { securityEvent } from './securityLog.js'
import {
  MAX_PAYLOAD_BYTES, MAX_CONFIG_BYTES, MAX_CONFIG_TOTAL_BYTES, RESULT_WINDOW_DAYS, MAX_SESSION_LINES, MAX_LINES_PER_REQUEST,
  MAX_INGREDIENT_LEN, MAX_UNIT_LEN, MAX_NOTE_LEN, MAX_SUPPLIER_LEN, MAX_MOVEMENT_BY_LEN, MOVEMENT_RESTORE_WINDOW_MS,
  MAX_ORDER_QTY, MAX_MOVEMENT_QTY, MAX_INVENTORY_QTY, MAX_UNIT_PRICE,
  MAX_ID_LEN, MAX_DEVICE_NAME_LEN, MAX_DEVICE_ID_LEN,
  MAX_SNAPSHOT_ITEMS, MAX_SNAPSHOT_LOG_ENTRIES, MAX_SNAPSHOT_PARTICIPANTS, MAX_SNAPSHOT_LABELS, MAX_ENTRY_AT_MS,
  AUDIT_ROWS_PER_STATEMENT, MAX_AUDIT_PER_REQUEST,
  ORDER_ROWS_PER_STATEMENT, MOVEMENT_ROWS_PER_STATEMENT, ROUTE_KEYS,
} from './constants.js'
import {
  parseClientId, parseDate, parseQty, parseOptionalNumber, parseEnum, parseCount,
  text, chunk, valueRows, isValidDate, jsonByteLength,
} from './validate.js'
import { entitlement } from './entitlements.js'

/**
 * 検証環境だけ、サーバー側エラーの要約を応答へ載せるためのスイッチ（`DEBUG_ERRORS`）。
 *
 * スマホ（とくにPWA）は DevTools が使えず Worker のログも見られないため、
 * 利用者からは「503 でした」までしか分からず切り分けが止まる。
 * **本番では立てない**（DBのエラー文面はスキーマの手掛かりを含む）。
 * 値は deploy ごとに固定なので、isolate をまたいで持ち回っても取り違えない。
 */
let _debugErrors = false
export function setDebugErrors(on) { _debugErrors = !!on }

/** 失敗応答へ足す原因の要約。無効なら undefined（応答に鍵ごと出さない） */
function _errDetail(e) {
  if (!_debugErrors) return undefined
  return String(e?.message ?? e).slice(0, 200)
}

/**
 * `too many terms in compound SELECT` の切り分け用プローブ（検証環境のみ・**読み取りだけ**）。
 *
 * **2026-08-28 に Pro Review の実D1で計測済み**:
 *
 *     s19=NG  b10=NG  v500=ok  v1000=ok
 *
 * = compound SELECT の上限は SQLite 既定の 500 ではなく **19 未満**まで絞られている。
 * 一方で複数行 VALUES は 1000 行でも通る（SQLite は VALUES を項数制限から外す）。
 * この結果を受けて、明細のまとめ書きは全経路 VALUES 形式へ移した
 * （validate.js の valueRows / test/compoundSelectFree.sqlite.test.js）。
 *
 * 残してあるのは、同じエラーがまた出たときに「上限がさらに変わったのか、
 * 別の文が原因なのか」を現地で1往復で切り分けるため。手元の実SQLiteは既定の
 * 500 で動くので、**実際のD1に聞く**しかない。
 *
 * テーブルには一切触らない定数だけの SELECT なので、失敗した完了要求の後に
 * 実行しても書き込みへ影響しない（再実行による部分適用が起きない）。
 * 消費するクエリ本数は 5 + 10 + 27 + 2 = 44 で、Free の 50/invocation にも収まる。
 */
function _compoundSelect(db, terms) {
  return db.prepare(Array.from({ length: terms }, (_, i) => `SELECT ${i} AS n`).join(' UNION ALL '))
}

async function _probeCompound(db) {
  const out = []
  try {
    // ① 1文あたりの上限（既定は 500）
    for (const n of [19, 100, 250, 500, 501]) {
      try { await _compoundSelect(db, n).all(); out.push(`s${n}=ok`) }
      catch { out.push(`s${n}=NG`); break }
    }
    // ② batch 全体で累計されているか（19項 × k文）
    for (const k of [10, 27]) {
      try { await db.batch(Array.from({ length: k }, () => _compoundSelect(db, 19))); out.push(`b${k}=ok`) }
      catch { out.push(`b${k}=NG`); break }
    }
    // ③ 代替案（VALUES 形式）が同じ上限を持つか
    for (const n of [500, 1000]) {
      const rows = Array.from({ length: n }, () => '(1)').join(',')
      try { await db.prepare(`SELECT count(*) AS c FROM (VALUES ${rows})`).all(); out.push(`v${n}=ok`) }
      catch { out.push(`v${n}=NG`); break }
    }
  } catch (e) {
    out.push(`probe_error=${String(e?.message ?? e).slice(0, 60)}`)
  }
  return out.join(' ')
}

// payload 上限は UTF-8 バイト数で判定する（第2セッション §5）。
// JSON.stringify().length は UTF-16 code unit 数で、日本語では実バイト数の約1/3を返す。
function _tooLarge(body) {
  return jsonByteLength(body) > MAX_PAYLOAD_BYTES
}

// 品目の設定は塊のまま1行に入る（CAP-001 段1）。上限を超える保存は、D1 の1行の上限（2MB）で落ちる前に止める
const _utf8 = new TextEncoder()
const _tooLargeError = '品目の情報が多すぎて保存できません。使わない品目を消すか、写真・並び替えを減らしてください'
/**
 * 塊（行へ分けた店では品目ごとの表を除いた残り）は MAX_CONFIG_BYTES まで、
 * 組み立てた設定全体は MAX_CONFIG_TOTAL_BYTES まで（端末が丸ごと持つため・CAP-001 段2）
 */
function _configTooLarge(blobJson, next) {
  const bytes = _utf8.encode(blobJson).length
  if (bytes > MAX_CONFIG_BYTES) return { _status: 413, code: 'config_too_large', bytes, limit: MAX_CONFIG_BYTES, error: _tooLargeError }
  const total = next === undefined ? bytes : jsonByteLength(next)
  if (total > MAX_CONFIG_TOTAL_BYTES) return { _status: 413, code: 'config_too_large', bytes: total, limit: MAX_CONFIG_TOTAL_BYTES, error: _tooLargeError }
  return null
}

// GET /store/:code
export async function handleStoreGet(db, code) {
  const row = await db.prepare(
    'SELECT shop_code, active_room, created_at, plan FROM stores WHERE shop_code = ? AND deleted_at IS NULL AND deletion_pending_at IS NULL'
  ).bind(code).first()
  if (!row) return null
  return { shopCode: row.shop_code, activeRoom: row.active_room ?? null, createdAt: row.created_at, ...entitlement(row) }
}

// GET /store/:code/config
// 塊と品目ごとの行は configStore.js が組み立てる（CAP-001 段2）
export async function handleConfigGet(db, code) {
  return (await readConfig(db, code)).config
}

/** 設定と版番号（SYNC-1b）。版の列が無い（マイグレーション前の）D1 では 0 */
export async function handleConfigGetVersioned(db, code) {
  const { config, version, split } = await readConfig(db, code)
  return { config, version, split }
}

/**
 * PUT /store/:code/config（差分・SYNC-1b）。今の設定に差分を重ね、版を1つ進める。
 * 同時に2つ来ても片方を消さないよう、読んだ版のままのときだけ書く（違えば読み直して重ね直す）。
 * @param {(prev: object, next: object) => Promise<object|{ _deny: Response }>} check 権限・金額の確かめ（next を直して返す）
 * @returns {{ ok: true, version: number, prevVersion: number, config: object } | { _deny: Response } | { _status: number, error: string }}
 */
let _writeIdCol = true   // store_configs.write_id（migration 0048）があるか。無いと分かったら版＋時刻で確かめる
export async function handleConfigPatch(db, code, patch, check, { logFor = null } = {}) {
  if (jsonByteLength(patch) > MAX_CONFIG_TOTAL_BYTES) return { _status: 413, code: 'config_too_large', error: 'データサイズが大きすぎます' }
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await readConfig(db, code, { forWrite: true })
    const { config, version } = current
    const prev = config ?? {}
    let next = applyConfigPatch(prev, patch)
    // 品目の ID は消さない（丸ごとの保存と同じ・ITEM-001）
    if (prev.itemIds && next.itemIds) next.itemIds = mergeItemIds(prev.itemIds, next.itemIds)
    const checked = await check(prev, next)
    if (checked?._deny) return checked
    next = checked
    const now = _now()
    // この保存が書けたときだけ、品目ごとの行と変更の記録を書く（同じ batch・DATA-001）。
    // 書けたかは、この保存だけの印（write_id・migration 0048）で確かめる。版＋時刻だと、同じミリ秒に重なった
    // 負けた保存の行まで書いてしまう（2026-12-03 に見つけた）。0048 の前の D1 では版＋時刻のまま
    const writeId = current.schema && _writeIdCol ? crypto.randomUUID() : null
    const guard = writeId
      ? { sql: 'SELECT 1 FROM store_configs WHERE shop_code = ? AND write_id = ?', binds: [code, writeId] }
      : { sql: 'SELECT 1 FROM store_configs WHERE shop_code = ? AND version = ? AND updated_at = ?', binds: [code, version + 1, now] }
    const plan = configWritePlan(db, code, next, current, guard)
    const big = _configTooLarge(plan.json, plan.split ? next : undefined)
    if (big) return big
    const write = config === null
      ? (writeId
        ? db.prepare('INSERT INTO store_configs (shop_code, config_json, updated_at, version, items_split, write_id) VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(shop_code) DO NOTHING')
          .bind(code, plan.json, now, plan.split, writeId)
        : current.schema
          ? db.prepare('INSERT INTO store_configs (shop_code, config_json, updated_at, version, items_split) VALUES (?, ?, ?, 1, ?) ON CONFLICT(shop_code) DO NOTHING')
            .bind(code, plan.json, now, plan.split)
          : db.prepare('INSERT INTO store_configs (shop_code, config_json, updated_at, version) VALUES (?, ?, ?, 1) ON CONFLICT(shop_code) DO NOTHING')
            .bind(code, plan.json, now))
      : (writeId
        ? db.prepare('UPDATE store_configs SET config_json = ?, updated_at = ?, version = version + 1, items_split = ?, write_id = ? WHERE shop_code = ? AND version = ?')
          .bind(plan.json, now, plan.split, writeId, code, version)
        : current.schema
          ? db.prepare('UPDATE store_configs SET config_json = ?, updated_at = ?, version = version + 1, items_split = ? WHERE shop_code = ? AND version = ?')
            .bind(plan.json, now, plan.split, code, version)
          : db.prepare('UPDATE store_configs SET config_json = ?, updated_at = ?, version = version + 1 WHERE shop_code = ? AND version = ?')
            .bind(plan.json, now, code, version))
    const logs = logFor ? logFor(prev, next, guard) : []
    let res
    try {
      [res] = await batchWithLog(db, [write, ...plan.stmts], logs)
    } catch (e) {
      // 0048 の前の D1（write_id の列が無い）: 版＋時刻の確かめ方で書き直す
      if (writeId && /write_id/i.test(String(e?.message ?? e))) { _writeIdCol = false; continue }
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
 * @returns {Promise<{ moved: number }>}
 */
export async function moveConfigSplit(db, { limit = 50 } = {}) {
  const want = configSplitMode() === 'on' ? 1 : 0
  let rows
  try {
    rows = (await db.prepare('SELECT shop_code FROM store_configs WHERE items_split = ? LIMIT ?').bind(1 - want, limit).all()).results ?? []
  } catch (_) { return { moved: 0 } }   // 0046 の前
  let moved = 0
  for (const { shop_code: code } of rows) {
    try {
      const r = await handleConfigPatch(db, code, {}, async (prev, next) => next)
      if (r.ok) moved++
    } catch (e) {
      console.warn(JSON.stringify({ event: 'config-split-move-failed', error: String(e?.message ?? e) }))
    }
  }
  return { moved }
}

// 品目の ID の表を重ねる（ITEM-001）。送られた対応を正とし、前の対応は残す。
// ただし名前を変えて ID が別の名前へ移ったものは、古い名前の対応を落とす（同じ名前で作り直した品目に古い ID を渡さない）
export function mergeItemIds(prev, next) {
  const moved = new Set(Object.values(next))
  const keep = Object.entries(prev).filter(([n, id]) => !moved.has(id) || next[n] === id)
  return { ...Object.fromEntries(keep), ...next }
}

// PUT /store/:code/config
export async function handleConfigPut(db, code, body, { logFor = null } = {}) {
  let prevSaved = null
  let current = { schema: false, rows: null }
  if (jsonByteLength(body) > MAX_CONFIG_TOTAL_BYTES) return { _status: 413, code: 'config_too_large', error: 'データサイズが大きすぎます' }
  // 写真（images）を知らない古い端末（更新前の PWA）の保存で、写真の割り当てを消さない。
  // 新しい端末は写真が0枚でも `images: {}` を送るので、キーが無いときだけ前の値を引き継ぐ。
  // 導線（axisGroupsR ほか・2026-10-30）も同じ。導線を知らない端末の保存で消さない。
  const lacksImages = body?.images === undefined, lacksRoute = !Array.isArray(body?.axisGroupsR)
  const hasIds = body?.itemIds && typeof body.itemIds === 'object' && !Array.isArray(body.itemIds)
  // 品目の ID（ITEM-001）は消さない: 知らない古い端末の保存では前の値を残し、知っている端末の保存は前の値に重ねる
  // （消した品目の ID も残すため、送られてこなかった対応を落とさない）
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    try {
      current = await readConfig(db, code, { forWrite: true })
      const prev = current.config
      prevSaved = prev
      const prevImages = prev?.images
      if (lacksImages && prevImages && typeof prevImages === 'object' && !Array.isArray(prevImages)) body = { ...body, images: prevImages }
      const prevIds = prev?.itemIds && typeof prev.itemIds === 'object' && !Array.isArray(prev.itemIds) ? prev.itemIds : null
      if (prevIds) body = { ...body, itemIds: hasIds ? mergeItemIds(prevIds, body.itemIds) : prevIds }
      // 統合の付け替え・「別の品目」の組（ITEM-001 I-5）: 知らない古い端末の保存では前の値を残す。知っている端末の値が正（元に戻すで消えるため重ねない）
      if (body.itemAliases === undefined && prev?.itemAliases !== undefined) body = { ...body, itemAliases: prev.itemAliases }
      if (body.notDuplicates === undefined && prev?.notDuplicates !== undefined) body = { ...body, notDuplicates: prev.notDuplicates }
      // 包装（ケース・間の単位・＋−の増え方・D-050）: 知らない古い端末の保存では前の値を残す
      if (body.packs === undefined && prev?.packs !== undefined) body = { ...body, packs: prev.packs }
      if (lacksRoute && Array.isArray(prev?.axisGroupsR)) {
        body = { ...body }
        for (const k of ROUTE_KEYS) if (prev[k] !== undefined) body[k] = prev[k]
      }
    } catch (_) { /* 前の値が読めなければそのまま保存する */ }
  }
  const now = _now()
  if (body && typeof body === 'object' && '_version' in body) { body = { ...body }; delete body._version }
  // 品目ごとの行と変更の記録は、この保存が書けたときだけ（同じ batch・DATA-001・CAP-001 段2）
  const guard = { sql: 'SELECT 1 FROM store_configs WHERE shop_code = ? AND updated_at = ?', binds: [code, now] }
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
    if (!/version/i.test(String(e?.message ?? e))) throw e
    // 版の列が無い（マイグレーション前）D1
    await db.prepare(`
      INSERT INTO store_configs (shop_code, config_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(shop_code) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at
    `).bind(code, JSON.stringify(body), now).run()
  }
  return { ok: true }
}

// GET /store/:code/inventory
export async function handleInventoryGet(db, code) {
  const row = await db.prepare('SELECT inventory_json FROM store_inventory WHERE shop_code = ?').bind(code).first()
  return row ? JSON.parse(row.inventory_json) : null
}

/**
 * 同じセッションの進行中在庫を品目ごとに合わせる（純粋関数）。
 *
 * 同じ店にログインしたブラウザ（同じ人の LINE のアプリ内ブラウザと Safari 等）は、
 * それぞれ自分の手元の在庫を送ってくる。以前は後から来たものが丸ごと置き換え、
 * 別のブラウザで入れた品目が D1 から消えていた（2026-10-30 実使用）。
 * 品目は updatedAt の新しい方を採る。removedAt（未入力に戻した時刻）より古い品目は落とす。
 * 別のセッション・セッション不明のときは従来どおり置き換える。
 */
export function mergeInventoryPayload(prev, next, now = Date.now()) {
  next = clampInventoryTimes(next, now)
  prev = clampInventoryTimes(prev, now)   // 以前に入った未来の時刻も、ここで今に戻す
  if (!prev || !next?.sessionId || prev.sessionId !== next.sessionId) return next
  const removedAt = { ...(prev.removedAt ?? {}) }
  for (const [k, at] of Object.entries(next.removedAt ?? {})) {
    if (typeof at === 'number' && at > (removedAt[k] ?? 0)) removedAt[k] = at
  }
  const inventory = {}
  for (const src of [prev.inventory ?? {}, next.inventory ?? {}]) {
    for (const [k, v] of Object.entries(src)) {
      if (!v || typeof v.qty !== 'number') continue
      if (inventory[k] && (inventory[k].updatedAt ?? 0) > (v.updatedAt ?? 0)) continue
      inventory[k] = v
    }
  }
  for (const [k, at] of Object.entries(removedAt)) {
    if (inventory[k] && (inventory[k].updatedAt ?? 0) < at) delete inventory[k]
  }
  // 品目の備考も品目ごとに新しい方（空にした備考は at つきの空文字で届く）
  const notes = { ...(prev.notes ?? {}) }
  for (const [k, v] of Object.entries(next.notes ?? {})) {
    if (!v || typeof v.text !== 'string') continue
    if (notes[k] && (notes[k].at ?? 0) > (v.at ?? 0)) continue
    notes[k] = v
  }
  return {
    ...next,
    inventory,
    removedAt,
    notes,
    savedAt: Math.max(prev.savedAt ?? 0, next.savedAt ?? 0),
  }
}

/** 端末から来た時刻（品目ごとの updatedAt・removedAt・備考の at）の未来すぎる値を今に丸める（CLOCK-001） */
export function clampInventoryTimes(p, now = Date.now()) {
  if (!p || typeof p !== 'object') return p
  const out = { ...p }
  if (p.inventory && typeof p.inventory === 'object') {
    out.inventory = {}
    for (const [k, v] of Object.entries(p.inventory)) out.inventory[k] = v && typeof v === 'object' && 'updatedAt' in v ? { ...v, updatedAt: clampClientMs(v.updatedAt, now) } : v
  }
  if (p.removedAt && typeof p.removedAt === 'object') {
    out.removedAt = {}
    for (const [k, at] of Object.entries(p.removedAt)) out.removedAt[k] = typeof at === 'number' ? clampClientMs(at, now) : at
  }
  if (p.notes && typeof p.notes === 'object') {
    out.notes = {}
    for (const [k, v] of Object.entries(p.notes)) out.notes[k] = v && typeof v === 'object' && typeof v.at === 'number' ? { ...v, at: clampClientMs(v.at, now) } : v
  }
  if (typeof p.savedAt === 'number') out.savedAt = clampClientMs(p.savedAt, now)
  return out
}

// PUT /store/:code/inventory
// 読んで重ねて書く間に別の端末が書いたら、その分を消さないよう読み直して重ね直す（前に読んだ updated_at のままのときだけ書く）
export async function handleInventoryPut(db, code, body) {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await db.prepare('SELECT inventory_json, updated_at FROM store_inventory WHERE shop_code = ?').bind(code).first().catch(() => null)
    let prev = null
    try { prev = row ? JSON.parse(row.inventory_json) : null } catch (_) { prev = null }
    const merged = mergeInventoryPayload(prev, body)
    const now = _now()
    const res = row
      ? await db.prepare('UPDATE store_inventory SET inventory_json = ?, updated_at = ? WHERE shop_code = ? AND updated_at = ?')
        .bind(JSON.stringify(merged), now, code, row.updated_at).run()
      : await db.prepare('INSERT INTO store_inventory (shop_code, inventory_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(shop_code) DO NOTHING')
        .bind(code, JSON.stringify(merged), now).run()
    if ((res?.meta?.changes ?? 0) > 0) return { ok: true }
  }
  return { _status: 409, code: 'inventory_busy', error: '保存が重なりました。少ししてからもう一度保存してください' }
}

// GET /store/:code/history
//
// serverRevision / serverSavedAt はサーバーが採番・記録した値。
// client の updatedAt / savedAt は端末時計に依存し、時計がずれた端末が古い版を
// 「新しい」と主張できるため、新旧判定には使わない（第2セッション §2）。
export async function handleHistoryGet(db, code) {
  const rows = await db.prepare(`
    SELECT session_id, snapshot_json, created_at, updated_at, revision FROM store_history
    WHERE shop_code = ? ORDER BY snapshot_date DESC, id DESC LIMIT 50
  `).bind(code).all()
  return rows.results.map(r => {
    const snap = JSON.parse(r.snapshot_json)
    return {
      ...snap,
      sessionId:      r.session_id ?? snap.sessionId ?? null,
      serverRevision: r.revision ?? 0,
      serverSavedAt:  r.updated_at ?? r.created_at,
    }
  })
}

// POST /history で上書きされる1件（同じ鍵の行）を読む。無ければ null。
// 鍵は historySnapshotStatement と同じ（sessionId があれば session_id、無ければ日付の legacy 行）。
export async function handleHistoryGetOne(db, code, snapshot) {
  const sessionId = parseClientId(snapshot?.sessionId) ?? null
  const row = sessionId
    ? await db.prepare('SELECT snapshot_json FROM store_history WHERE shop_code = ? AND session_id = ?').bind(code, sessionId).first()
    : await db.prepare('SELECT snapshot_json FROM store_history WHERE shop_code = ? AND snapshot_date = ? AND session_id IS NULL')
      .bind(code, snapshot?.date || _now().slice(0, 10)).first()
  if (!row?.snapshot_json) return null
  try { return JSON.parse(row.snapshot_json) } catch (_) { return null }
}

// store_history の revision は「同じ店舗の最大値 + 1」。
// upsert のたびに採番し直すので、同じ行を上書きしても必ず増える。
// D1 の書き込みは1データベース1直列なので、この式で採番の衝突は起きない。
const _NEXT_REVISION = `COALESCE((SELECT MAX(h2.revision) FROM store_history h2 WHERE h2.shop_code = ?), 0) + 1`

/**
 * スナップショットを1件書き込む文を返す（実行しない）。
 *
 * sessionId を持つ行は (shop_code, session_id) で一意。同じ日に2回棚卸しても
 * 別セッションなら共存する（migration 0012 / F-001）。
 * sessionId を持たない過去取込・旧データは従来どおり日付で一意。
 *
 * こちらは **セッション行の存在を確認しない**。PIN 未設定のレガシー店舗は
 * `/sessions`（strict Bearer）を使えず sessions 行を持たないため、ここで
 * 存在を要求すると履歴保存そのものができなくなる。
 * 棚卸完了・過去取込は sessionSnapshotStatement（存在確認つき）を使う。
 */
export function historySnapshotStatement(db, code, snapshot, now) {
  const date      = snapshot?.date || now.slice(0, 10)
  const sessionId = parseClientId(snapshot?.sessionId) ?? null
  const json      = JSON.stringify(snapshot)

  if (sessionId) {
    return db.prepare(`
      INSERT INTO store_history (shop_code, session_id, snapshot_date, snapshot_json, created_at, updated_at, revision)
      VALUES (?, ?, ?, ?, ?, ?, ${_NEXT_REVISION})
      ON CONFLICT(shop_code, session_id) WHERE session_id IS NOT NULL DO UPDATE
        SET snapshot_json = excluded.snapshot_json, snapshot_date = excluded.snapshot_date,
            updated_at = excluded.updated_at, revision = excluded.revision
        WHERE json_extract(store_history.snapshot_json, '$.locked') IS NOT 1
    `).bind(code, sessionId, date, json, now, now, code)
  }
  return db.prepare(`
    INSERT INTO store_history (shop_code, session_id, snapshot_date, snapshot_json, created_at, updated_at, revision)
    VALUES (?, NULL, ?, ?, ?, ?, ${_NEXT_REVISION})
    ON CONFLICT(shop_code, snapshot_date) WHERE session_id IS NULL DO UPDATE
      SET snapshot_json = excluded.snapshot_json,
          updated_at = excluded.updated_at, revision = excluded.revision
      WHERE json_extract(store_history.snapshot_json, '$.locked') IS NOT 1
  `).bind(code, date, json, now, now, code)
}

/**
 * 棚卸完了・過去取込用のスナップショット文（実行しない）。
 *
 * `INSERT ... SELECT ... FROM sessions WHERE id = ? AND shop_code = ?` にすることで、
 * **セッション行が同じトランザクション内に存在する場合しか行を作らない**。
 * VALUES 形式では、事前の存在確認と batch の間にセッションが消えても
 * snapshot だけが書き込まれ、一覧に出ない孤児スナップショットが残っていた
 * （本番D1で両方向の孤児を確認済み・DATA-002 / F-004）。
 * batch は途中で中断できないので、文ごとに存在条件を閉じておく必要がある。
 */
export function sessionSnapshotStatement(db, code, sessionId, snapshot, now, { claim = null } = {}) {
  const date = snapshot?.date || now.slice(0, 10)
  const json = JSON.stringify({ ...snapshot, sessionId, date })
  // claim を渡すと「**この要求が勝者である**ことを示す claim 行が存在する場合だけ」という
  // 条件が加わる（DATA-002 §3 / §4）。claim は同じ batch の先頭で、server が作った
  // fingerprint とともに排他的に INSERT される。
  //
  // 旧実装は `s.ended_at = <この要求の時刻>` を所有権 marker にしていたが、
  // ミリ秒精度の時刻は排他的 token にならない。同じミリ秒の別要求が同じ marker を
  // 満たしてしまい、409 を返した側の snapshot だけが残りうる。
  const claimSql   = claim ? ` AND ${claim.sql}` : ''
  const claimBinds = claim ? claim.binds : []
  return db.prepare(`
    INSERT INTO store_history (shop_code, session_id, snapshot_date, snapshot_json, created_at, updated_at, revision)
    SELECT s.shop_code, s.id, ?, ?, ?, ?, ${_NEXT_REVISION}
    FROM sessions s
    WHERE s.id = ? AND s.shop_code = ? AND s.deleted_at IS NULL${claimSql}
    ON CONFLICT(shop_code, session_id) WHERE session_id IS NOT NULL DO UPDATE
      SET snapshot_json = excluded.snapshot_json, snapshot_date = excluded.snapshot_date,
          updated_at = excluded.updated_at, revision = excluded.revision
  `).bind(date, json, now, now, code, sessionId, code, ...claimBinds)
}

/**
 * 「この要求が勝者である」ことを表す claim 条件（SQL 断片）。
 *
 * 完了は `session_completions`（migration 0016）、過去取込は `import_batch_requests`
 * （migration 0015）を claim table として使う。どちらも
 * **PRIMARY KEY で排他的**、かつ **server が作った fingerprint を持つ**。
 * 相関副問い合わせにして、shop_code / session_id は外側の `sessions s` から取る
 * （bound parameter を fingerprint の1個だけに抑えるため）。
 */
export function completionClaimGuard(fingerprint) {
  return {
    sql: `EXISTS (SELECT 1 FROM session_completions c
                   WHERE c.shop_code = s.shop_code AND c.session_id = s.id AND c.fingerprint = ?)`,
    binds: [fingerprint],
  }
}

/** 同上（非相関版）。`sessions s` を持たない文の WHERE へ埋める。 */
export function completionClaimExists(code, sessionId, fingerprint) {
  return {
    sql: `EXISTS (SELECT 1 FROM session_completions c
                   WHERE c.shop_code = ? AND c.session_id = ? AND c.fingerprint = ?)`,
    binds: [code, sessionId, fingerprint],
  }
}

/**
 * 保存した行の revision / 保存時刻を読み戻す **文** を返す（実行しない）。
 *
 * この SELECT は必ず **書き込みと同じ `db.batch()`** に載せる（DATA-002 §5）。
 * 以前は batch の後に独立した SELECT を撃っていたため、その隙間に別リクエストが
 * 同じ店舗の履歴を保存すると、**別要求が確定させた revision を自分の応答として返して**
 * いた。client はそれを「自分の版はサーバーに載った」と解釈し、実際には載っていない
 * 版を未送信キューから捨てる。
 *
 * D1 の batch は1トランザクションで、statement は順に実行・commit される
 * （2026-08-16 に公式資料で確認）。同じ batch の後方に置いた SELECT は、
 * 直前の自分の write を必ず見る。batch が落ちれば読み戻しごと巻き戻る。
 */
export function historyStampStatement(db, code, { sessionId = null, date = null } = {}) {
  return sessionId
    ? db.prepare(
        'SELECT revision, updated_at, created_at FROM store_history WHERE shop_code = ? AND session_id = ?'
      ).bind(code, sessionId)
    : db.prepare(
        'SELECT revision, updated_at, created_at FROM store_history WHERE shop_code = ? AND snapshot_date = ? AND session_id IS NULL'
      ).bind(code, date)
}

/**
 * `historyStampStatement` の結果（D1Result）から revision / 保存時刻を取り出す。
 * 行が無い＝書き込みが成立していないので、`serverRevision: null` で成功させず
 * 呼び出し側が retryable なエラーへ倒す。
 */
export function readStampResult(result) {
  const row = result?.results?.[0]
  if (!row) return null
  return { serverRevision: row.revision ?? 0, serverSavedAt: row.updated_at ?? row.created_at ?? null }
}

// 記録の中身（日付と、品目・数量・単位の並び）が同じか。金額は比べない
// （金額を見られない人の端末は金額を持たず、保存時にサーバーの値から戻している）。
function _sameRecord(a, b) {
  const core = s => JSON.stringify([
    s?.date ?? null,
    (Array.isArray(s?.items) ? s.items : []).map(it => [it?.item ?? null, it?.qty ?? null, it?.unit ?? '']),
  ])
  return core(a) === core(b)
}

// POST /store/:code/history
// 過去取込・訂正など、棚卸完了以外の経路から1件保存する。
// 棚卸完了は handleSessionComplete が同じ batch で書くので、こちらを使わない。
export async function handleHistoryPost(db, code, body) {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }
  const now   = _now()
  const today = now.slice(0, 10)

  const date = parseDate(body?.date, today)
  if (date === null) return { _status: 400, code: 'invalid_date', error: '日付の形式が不正です' }

  const sessionId = parseClientId(body?.sessionId)
  if (sessionId === undefined) return { _status: 400, code: 'invalid_id', error: 'セッションIDの形式が不正です' }

  // 恒久ロック済み（新しい棚卸の完了で確定した）記録は書き換えさせない。画面では止めているが、
  // API を直接呼べば数量も在庫金額も書き換えられた。正当に届くのは、ロックの送り直し（中身が同じ）だけ。
  // 中身が同じなら書かずに今の版を返す（参加者・変更履歴などを差し替えさせない）。
  // 下の upsert にも同じ条件を入れてあり、この確認と書き込みの間にロックされても上書きしない。
  const existing = await handleHistoryGetOne(db, code, { sessionId, date })
  if (existing?.locked === true) {
    if (!_sameRecord(existing, body)) {
      securityEvent('snapshot_locked', { shop: code })
      return { _status: 409, code: 'snapshot_locked', retryable: false, error: 'この棚卸は確定済みのため訂正できません' }
    }
    const stamp = readStampResult({ results: [await historyStampStatement(db, code, { sessionId, date }).first()].filter(Boolean) })
    if (stamp) return { ok: true, sessionId, date, ...stamp, unchanged: true }
  }

  // 保存と revision の読み戻しを同じ batch（=1トランザクション）へ入れる（§5）。
  let results
  try {
    results = await db.batch([
      historySnapshotStatement(db, code, body, now),
      historyStampStatement(db, code, { sessionId, date }),
    ])
  } catch (e) {
    console.error('[storeHandler] history save batch failed:', code, e?.message ?? e)
    return { _status: 503, code: 'history_save_failed', retryable: true, error: '保存できませんでした' }
  }

  const stamp = readStampResult(results?.[1])
  if (!stamp) {
    // 書けていれば必ず読める。読めない＝保存が成立していないので成功にしない。
    console.error('[storeHandler] history revision missing after write:', code, sessionId ?? date)
    return { _status: 503, code: 'history_save_failed', retryable: true, error: '保存を確認できませんでした' }
  }
  return { ok: true, sessionId, date, ...stamp }
}

// DELETE /store/:code/history/:key
// key は sessionId（現行）または日付（legacy行）。
// sessionId 形式なら session_id で消す。日付形式なら session_id を持たない行だけを消す。
// 日付で消したときに同日の別セッションまで巻き込まないため、条件を分ける（F-001）。
export async function handleHistoryDelete(db, code, key) {
  const isDate    = isValidDate(key)
  const sessionId = isDate ? null : parseClientId(key)
  if (!isDate && !sessionId) return { _status: 400, code: 'invalid_id', error: '削除対象が不正です' }

  try {
    if (isDate) {
      const res = await db.prepare(
        'DELETE FROM store_history WHERE shop_code = ? AND snapshot_date = ? AND session_id IS NULL'
      ).bind(code, key).run()
      return { ok: true, removed: res?.meta?.changes ?? 0 }
    }
    // sessionId 指定のときは取込台帳（0015）も同じトランザクションで消す
    // （DATA-002 再レビュー §5）。残すと、snapshot が無いのに replay が
    // `snapshotSaved: true` を返す「保存済みだと嘘をつく」状態になる。
    // 台帳が消えることで、同じ batchId + 日付での取り込み直しもできる。
    // 完了したセッションの記録（中身）は消さない（User指示 2026-09-30）。
    // 一覧に完了が残ったまま中身だけ消えると、詳細が開けない棚卸になる。
    // 消せるのはセッション行を持たない記録（孤児）だけ。判定と削除は同じ文で行う（原子的）。
    const done = await db.prepare("SELECT 1 AS x FROM sessions WHERE id = ? AND shop_code = ? AND (status = 'completed' OR reopened_at IS NOT NULL)")
      .bind(sessionId, code).first()
    if (done) {
      console.warn('[storeHandler] refused to delete history of completed session:', code, sessionId)
      return { _status: 409, code: 'session_completed', retryable: false, error: '完了した記録は削除できません' }
    }
    // 再開中（migration 0039）も完了の記録を持っているので同じ扱い
    const notCompleted = "AND NOT EXISTS (SELECT 1 FROM sessions c WHERE c.id = ? AND c.shop_code = ? AND (c.status = 'completed' OR c.reopened_at IS NOT NULL))"
    const results = await db.batch([
      db.prepare(`DELETE FROM store_history          WHERE shop_code = ? AND session_id = ? ${notCompleted}`).bind(code, sessionId, sessionId, code),
      db.prepare(`DELETE FROM import_batch_requests  WHERE shop_code = ? AND session_id = ? ${notCompleted}`).bind(code, sessionId, sessionId, code),
      db.prepare(`DELETE FROM session_audit          WHERE shop_code = ? AND session_id = ? ${notCompleted}`).bind(code, sessionId, sessionId, code),
    ])
    return { ok: true, removed: results?.[0]?.meta?.changes ?? 0 }
  } catch (e) {
    // 失敗を 200 で返すと、client は「消えた」と表示したまま再試行しない。
    console.error('[storeHandler] history delete failed:', code, key, e?.message ?? e)
    return { _status: 503, code: 'history_delete_failed', retryable: true, error: '削除できませんでした' }
  }
}

// PUT /store/:code/room  body: { roomCode: string | null }
export async function handleRoomUpdate(db, code, body) {
  await db.prepare(
    'UPDATE stores SET active_room = ?, updated_at = ? WHERE shop_code = ? AND deleted_at IS NULL AND deletion_pending_at IS NULL'
  )
    .bind(body.roomCode ?? null, _now(), code).run()
  return { ok: true }
}

// ── 完了後ゲスト閲覧（result）─────────────────────────────────────────────────
// 共有URLの閲覧画面に出すものだけを取り出す。
// 金額（単価・小計・在庫金額）も含める（User指示 2026-09-30：閲覧用のレポートを履歴のレポートと同等に）。
// 以前は金額を除いていた。リンクを受け取った人は店の在庫金額まで見られる。
function _sanitizeForGuest(snap) {
  const items = (snap.items ?? []).map(it => ({
    item:     it.item,
    qty:      it.qty ?? null,
    unit:     it.unit ?? '',
    code:     it.code ?? '',
    flagged:  !!it.flagged,
    category: it.category ?? null,
    unitPrice: it.unitPrice ?? null,
    subtotal:  it.subtotal ?? null,
    // 振り分け（保管場所など）
    tagA:     it.tagA ?? '',
    tagB:     it.tagB ?? '',
  }))
  const participants = (snap.participants ?? []).map(p => ({
    name:  p.name,
    // at = その品目を入力した時刻。金額ではないのでゲストにも出す（「誰が何をいつ」の“いつ”）
    items: (p.items ?? []).map(it => ({ item: it.item, qty: it.qty ?? null, unit: it.unit ?? '', subtotal: it.subtotal ?? null, at: it.at ?? null })),
    totalValue: p.totalValue ?? null,
  }))
  const auditLog = (snap.auditLog ?? []).map(e => ({
    id:        e.id,
    ingredient: e.ingredient,
    action:    e.action,
    delta:     e.delta ?? null,
    totalQty:  e.totalQty ?? null,
    unit:      e.unit ?? '',
    enteredBy: e.enteredBy ?? '',
    timestamp: e.timestamp ?? null,
  }))
  return {
    date: snap.date, sessionId: snap.sessionId ?? null, items, participants, auditLog,
    // レポート（在庫金額・要再確認・所要時間）に使う
    savedAt:      snap.savedAt ?? null,
    totalValue:   snap.totalValue ?? null,
    flaggedItems: Array.isArray(snap.flaggedItems) ? snap.flaggedItems : [],
    activeMs:     snap.activeMs ?? null,
    source:       snap.source ?? null,
    importBatchId: snap.importBatchId ?? null,
    // 並びと振り分けの名前（ホームと同じ順・同じ分け方で見せる）
    axisNames:     Array.isArray(snap.axisNames) ? snap.axisNames : ['', ''],
    categoryOrder: Array.isArray(snap.categoryOrder) ? snap.categoryOrder : [],
    axisGroupsA:   Array.isArray(snap.axisGroupsA) ? snap.axisGroupsA : [],
    axisGroupsB:   Array.isArray(snap.axisGroupsB) ? snap.axisGroupsB : [],
  }
}

// スナップショットの完了時刻（ms）。savedAt 優先、無ければ snapshot_date を 0時として扱う。
function _snapTs(s) {
  const raw = s.savedAt ? new Date(s.savedAt).getTime()
            : s.date    ? new Date(s.date + 'T00:00:00').getTime()
            : 0
  return Number.isFinite(raw) ? raw : 0
}

// GET /room/:code/result?s=<sessionId>
// 無認証・URL（店舗コード + セッションID）が鍵。
// データ源は store_history スナップショット（完了時のみ保存される＝存在＝完了済み）。
// sessions テーブルには依存しない（未ログイン店舗ではセッション行が無いため）。
export async function handleRoomResult(db, code, sessionId) {
  if (!sessionId) return { _status: 400, error: 'リンクが無効です' }

  // **該当の1件だけを引く**。以前は直近50件を読んで全部 JSON.parse し、その中から
  // sessionId で探していた。500品目のスナップショットは 200KB 前後あるので、
  // 1リクエストで最大10MB を parse することになる。ここは**無認証**で、成功した要求は
  // レート制限に数えない（recordIpFail は 400/404 のときだけ）ため、有効なリンクを1本
  // 持っているだけで Worker のCPUを好きなだけ使わせられた。
  // (shop_code, session_id) には UNIQUE index がある（migration 0012）ので直接引ける。
  const row = await db.prepare(
    'SELECT snapshot_json FROM store_history WHERE shop_code = ? AND session_id = ?'
  ).bind(code, sessionId).first()
  if (!row) return { _status: 404, error: 'この棚卸は閲覧できません' }

  let target = null
  try { target = JSON.parse(row.snapshot_json) } catch (_) { target = null }
  if (!target) return { _status: 404, error: 'この棚卸は閲覧できません' }

  const targetTs = _snapTs(target)

  // 期間チェックは **完了からの経過時間だけ**（RESULT_WINDOW_DAYS 日以内）。
  //
  // 以前は「より新しい完了スナップショットがあれば失効」も見ていたが、これを外した。
  // 同じ日に**やり直し**（棚卸を取り直す・複数回完了する）ことは普通にあり、その場合
  // 配ったばかりのリンクが即座に死ぬ。共有した側からは理由が分からず、
  // 「リンクが壊れている」としか見えない。閲覧の範囲は時間だけで決める。
  //
  // 個々のリンクは sessionId（UUID）を知っている相手にしか開けないので、
  // 古いリンクが生き続けても、その1回ぶんの結果が見えるだけで範囲は広がらない。
  if (!targetTs || Date.now() - targetTs > RESULT_WINDOW_DAYS * 86400_000) {
    return { _status: 410, error: '閲覧期間が終了しました' }
  }

  const result = _sanitizeForGuest(target)

  // ホーム（pantopsのトップ）と同じ並びで見せるため、店舗の**いまの**品目設定から並びを渡す
  // （User報告 2026-10-01：閲覧画面のジャンル順がトップと違った）。スナップショットに残した並びは
  // 完了した時点のもので、古い記録には無い（無いと品目リストの並び順で代用になり、ずれる）。
  try {
    const cfg = (await readConfig(db, code)).config   // ジャンルは品目ごとの行にある店もある（CAP-001 段2）
    if (cfg) result.homeLayout = _homeLayout(cfg)
  } catch (_) { /* 並びが取れなくても結果は見せる */ }

  // 所要時間（開始〜終了）はセッション行が持つ。無い店舗（未ログインの旧データ）もあるので任意
  try {
    const sess = await db.prepare('SELECT started_at, ended_at FROM sessions WHERE id = ? AND shop_code = ?')
      .bind(sessionId, code).first()
    if (sess) { result.startedAt = sess.started_at ?? null; result.endedAt = sess.ended_at ?? null }
  } catch (_) { /* 時刻が無くてもレポートは出せる */ }

  // 前回との比較に使う候補（直前に完了した棚卸）。どれを前回とするかは画面が決める
  // （履歴のレポートと同じ findPrevSnapshot）。**件数を絞る**：ここは無認証なので、
  // 全件を読んで parse させない（上のコメント参照）。同じ日の2回目に備えて数件だけ。
  result.prevCandidates = []
  try {
    const rows = (await db.prepare(`
      SELECT snapshot_json FROM store_history
      WHERE shop_code = ? AND snapshot_date <= ? AND (session_id IS NULL OR session_id <> ?)
      ORDER BY snapshot_date DESC, updated_at DESC LIMIT ?
    `).bind(code, target.date ?? '9999-12-31', sessionId, PREV_CANDIDATE_LIMIT).all()).results ?? []
    for (const r of rows) {
      let p = null
      try { p = JSON.parse(r.snapshot_json) } catch (_) { continue }
      if (!p) continue
      result.prevCandidates.push({
        sessionId: p.sessionId ?? null, date: p.date ?? null, savedAt: p.savedAt ?? null,
        source: p.source ?? null, importBatchId: p.importBatchId ?? null,
        totalValue: p.totalValue ?? null,
        items: (p.items ?? []).map(it => ({ item: it.item, qty: it.qty ?? null, unit: it.unit ?? '', subtotal: it.subtotal ?? null })),
      })
    }
  } catch (_) { /* 比較が出せないだけ */ }

  return { result }
}

/**
 * ホームの表と同じ並び（ジャンル＝分類コード順・コードの無いものは五十音順／振り分け＝定義したグループ順）。
 * 端末の InventoryTable・services/snapshotView.categoryOrderOf と同じ決め方。名前（ラベル）だけを返す。
 */
function _homeLayout(cfg) {
  const codes = cfg?.categoryCodes && typeof cfg.categoryCodes === 'object' ? cfg.categoryCodes : {}
  const cats = new Set()
  for (const c of Object.values(cfg?.categories ?? {})) if (typeof c === 'string' && c) cats.add(c)
  const categoryOrder = [...cats].sort((a, b) => {
    const ca = codes[a], cb = codes[b]
    const na = Number(ca), nb = Number(cb)
    const ha = ca != null && ca !== '' && Number.isFinite(na)
    const hb = cb != null && cb !== '' && Number.isFinite(nb)
    if (ha && hb && na !== nb) return na - nb
    if (ha && !hb) return -1
    if (hb && !ha) return 1
    return a.localeCompare(b, 'ja')
  }).slice(0, MAX_SNAPSHOT_LABELS)
  const list = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x).slice(0, MAX_SNAPSHOT_LABELS) : [])
  return { categoryOrder, axisGroupsA: list(cfg?.axisGroupsA), axisGroupsB: list(cfg?.axisGroupsB) }
}

/** 共有結果で前回比較の候補として読む履歴の件数（無認証の経路なので少なく） */
const PREV_CANDIDATE_LIMIT = 5

// ── セッション API ─────────────────────────────────────────────────────────────

// GET /store/:code/sessions
export async function handleSessionsGet(db, code) {
  const rows = await db.prepare(`
    SELECT id, shop_code, started_at, ended_at, status, item_count, type, import_batch_id, started_by, started_by_id, completed_by,
      reopened_at, reopen_as_of,
      (SELECT COUNT(*) FROM session_reopens r WHERE r.shop_code = sessions.shop_code AND r.session_id = sessions.id) AS reopen_count
    FROM sessions WHERE shop_code = ? AND deleted_at IS NULL ORDER BY started_at DESC LIMIT 50
  `).bind(code).all()
  return rows.results.map(r => ({
    id:        r.id,
    shopCode:  r.shop_code,
    startedAt: r.started_at,
    endedAt:   r.ended_at   ?? null,
    status:    r.status,
    itemCount: r.item_count,
    type:      r.type ?? 'stock',
    // 取込で作ったセッションだけが値を持つ。ended_at は「取り込んだ時刻」なので、
    // 履歴カレンダーはこれを見て started_at（実施日）のマスへ載せる。
    importBatchId: r.import_batch_id ?? null,
    // 始めた人・完了した人（段 2-2。0023 より前のセッションは null）
    startedBy:   r.started_by || null,
    startedById: r.started_by_id || null,   // 破棄できるのは始めた人と管理者以上（User 2026-12-08）
    completedBy: r.completed_by || null,
    // 完了を取り消して再開している（reopenedAt）・この時点の棚卸として直す（reopenAsOf）・再開した回数（migration 0039）
    reopenedAt:  r.reopened_at || null,
    reopenAsOf:  r.reopen_as_of || null,
    reopenCount: r.reopen_count || 0,
  }))
}

// POST /store/:code/sessions  body: { type? }
export async function handleSessionCreate(db, code, body = {}) {
  // 未指定は 'stock'。指定されていて 'stock' / 'order' 以外なら拒否する
  // （黙って 'stock' へ倒すと、発注セッションのつもりの行が棚卸として集計される）。
  const parsedType = parseEnum(body?.type, ['stock', 'order'])
  if (parsedType === undefined) return { _status: 400, code: 'invalid_type', error: 'セッション種別が不正です' }

  const id   = crypto.randomUUID()
  const now  = _now()
  const type = parsedType ?? 'stock'
  await db.prepare(
    "INSERT INTO sessions (id, shop_code, started_at, status, item_count, type) VALUES (?, ?, ?, 'active', 0, ?)"
  ).bind(id, code, now, type).run()
  return { id, shopCode: code, startedAt: now, status: 'active', itemCount: 0, type }
}

// DELETE /store/:code/sessions/:id
//
// セッションに属するものを**1 batch（=1トランザクション）でまとめて消す**
// （DATA-002 再レビュー §5）。旧実装は `sessions` の行だけを消しており、
//   - `inventory_lines` / `store_history` が孤児として残る（F-004）
//   - 取込台帳（0015）が残り、削除済みの取込を replay が「保存済み」と誤回答する
//   - 完了 claim（0016）が残り、同じセッションIDでの再完了を塞ぎ続ける
// という状態を作っていた。全 SQL を `shop_code` で絞るので他店舗には触れない。
export async function handleSessionDelete(db, code, sessionId, body = {}) {
  // ── 完了済みは消さない（User指示 2026-09-30）─────────────────────────────
  // 完了した棚卸が、別端末に残った古い「中断中」表示や履歴の🗑から消され、記録ごと失われた。
  // 端末の画面は古いことがあるので、判定はサーバーが持つ。消せるのは進行中（破棄）だけ。
  //
  // ── 破棄は24時間取り戻せる（User要望 2026-10-01・migration 0018）──────────
  // その場では消さず deleted_at を立て、取り戻すための下書きを discarded_sessions に残す。
  // 24時間を過ぎたものは purgeExpiredDiscarded が関連の行ごと消す。
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }
  const row = await db.prepare('SELECT status, deleted_at, reopened_at FROM sessions WHERE id = ? AND shop_code = ?')
    .bind(sessionId, code).first()
  if (!row) return { ok: true }   // 既に無い（冪等）。他店舗のIDも同じ扱いで存在を漏らさない
  // 再開中の棚卸（完了を取り消して続けている・migration 0039）は破棄しない。元の完了の記録ごと消えてしまう
  if (row.reopened_at) {
    return { _status: 409, code: 'session_reopened', retryable: false, error: '再開中の棚卸は破棄できません。完了して閉じてください' }
  }
  if (row.status === 'completed') {
    console.warn('[storeHandler] refused to delete completed session:', code, sessionId)
    return { _status: 409, code: 'session_completed', retryable: false, error: '完了した記録は削除できません' }
  }
  if (row.deleted_at) return { ok: true }   // 破棄済み（冪等）

  const now = _now()
  const payload = await _discardPayload(db, code, sessionId, body)
  let results
  try {
    // 判定と書き込みは同じ条件を各文に持たせる（確認の後に完了した場合は何も書かない）
    results = await db.batch([
      db.prepare(`
        INSERT OR REPLACE INTO discarded_sessions (shop_code, session_id, type, item_count, started_at, discarded_at, payload_json)
        SELECT shop_code, id, type, item_count, started_at, ?, ?
        FROM sessions WHERE id = ? AND shop_code = ? AND status <> 'completed' AND deleted_at IS NULL AND reopened_at IS NULL
      `).bind(now, payload, sessionId, code),
      db.prepare(`
        UPDATE sessions SET deleted_at = ?
        WHERE id = ? AND shop_code = ? AND status <> 'completed' AND deleted_at IS NULL AND reopened_at IS NULL
      `).bind(now, sessionId, code),
    ])
  } catch (e) {
    console.error('[storeHandler] session discard failed:', code, sessionId, e?.message ?? e)
    return { _status: 503, code: 'session_delete_failed', retryable: true, error: '削除できませんでした' }
  }
  if (results?.[1]?.meta?.changes !== 1) {
    const now2 = await db.prepare('SELECT status FROM sessions WHERE id = ? AND shop_code = ?').bind(sessionId, code).first()
    if (now2?.status === 'completed') {
      return { _status: 409, code: 'session_completed', retryable: false, error: '完了した記録は削除できません' }
    }
    return { ok: true }
  }
  // 誰がいつ何を消したかを Workers Logs に残す（後から「消えた」を辿れるように）
  console.warn('[storeHandler] session discarded (restorable 24h):', code, sessionId)
  await purgeExpiredDiscarded(db, code).catch(() => {})
  return { ok: true, restorableUntil: new Date(Date.parse(now) + DISCARD_KEEP_MS).toISOString() }
}

/** 破棄したセッションを取り戻せる時間 */
export const DISCARD_KEEP_MS = 24 * 3600_000

/**
 * 取り戻すときに数量を戻すための下書き。端末が送る下書き（inv / activeMs / audit）を優先し、
 * 無ければ店舗の進行中在庫（store_inventory）が**このセッションのものなら**それを残す
 * （別の端末から破棄したとき、その端末には下書きが無い）。
 */
async function _discardPayload(db, code, sessionId, body) {
  const draft = body?.draft && typeof body.draft === 'object' && !Array.isArray(body.draft) ? body.draft : null
  let storeInventory = null
  if (!draft) {
    try {
      const inv = await db.prepare('SELECT inventory_json FROM store_inventory WHERE shop_code = ?').bind(code).first()
      const parsed = inv ? JSON.parse(inv.inventory_json) : null
      if (parsed?.sessionId === sessionId) storeInventory = parsed
    } catch (_) { /* 下書きが無くてもセッションは取り戻せる */ }
  }
  return JSON.stringify({ draft, storeInventory })
}

/**
 * 24時間を過ぎた破棄を完全に消す（関連の行ごと・1トランザクション）。
 * 破棄のたび・一覧を読むたびに、その店舗の分だけ掃除する。
 */
export async function purgeExpiredDiscarded(db, code, nowMs = Date.now()) {
  const cutoff = new Date(nowMs - DISCARD_KEEP_MS).toISOString()
  const target = 'SELECT session_id FROM discarded_sessions WHERE shop_code = ? AND discarded_at < ?'
  await db.batch([
    db.prepare(`DELETE FROM inventory_lines       WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code, cutoff),
    db.prepare(`DELETE FROM store_history         WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code, cutoff),
    db.prepare(`DELETE FROM import_batch_requests WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code, cutoff),
    db.prepare(`DELETE FROM session_completions   WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code, cutoff),
    db.prepare(`DELETE FROM session_audit         WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code, cutoff),
    db.prepare(`DELETE FROM sessions WHERE shop_code = ? AND deleted_at IS NOT NULL AND status <> 'completed' AND id IN (${target})`).bind(code, code, cutoff),
    db.prepare('DELETE FROM discarded_sessions WHERE shop_code = ? AND discarded_at < ?').bind(code, cutoff),
  ])
}

/**
 * 品目マスタの一括削除に合わせて、完了していない棚卸・発注（中断中と、取り戻せる破棄）を完全に消す
 * （User決定 2026-10-03）。品目を消した後に古い数量のまま再開・取り戻しができると、
 * もう無い品目の数が残って何が正しいか分からなくなる。完了済みの記録には触れない。
 * @returns {{ ok: true, sessionIds: string[] }}
 */
export async function handlePurgeUnfinished(db, code) {
  const rows = (await db.prepare(
    "SELECT id FROM sessions WHERE shop_code = ? AND status <> 'completed' AND reopened_at IS NULL",
  ).bind(code).all()).results ?? []
  // 再開中の棚卸（migration 0039）は完了の記録を持つので消さない
  const target = "SELECT id FROM sessions WHERE shop_code = ? AND status <> 'completed' AND reopened_at IS NULL"
  try {
    await db.batch([
      db.prepare(`DELETE FROM inventory_lines       WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code),
      db.prepare(`DELETE FROM store_history         WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code),
      db.prepare(`DELETE FROM import_batch_requests WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code),
      db.prepare(`DELETE FROM session_completions   WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code),
      db.prepare(`DELETE FROM session_audit         WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code),
      db.prepare('DELETE FROM discarded_sessions WHERE shop_code = ?').bind(code),
      // 進行中の在庫（端末を変えて続きをするための控え）。完了していないものしか入らないので丸ごと消す
      db.prepare("DELETE FROM store_inventory WHERE shop_code = ? AND NOT EXISTS (SELECT 1 FROM sessions WHERE shop_code = ? AND reopened_at IS NOT NULL AND deleted_at IS NULL)").bind(code, code),
      db.prepare("DELETE FROM sessions WHERE shop_code = ? AND status <> 'completed' AND reopened_at IS NULL").bind(code),
    ])
  } catch (e) {
    console.error('[storeHandler] purge unfinished failed:', code, e?.message ?? e)
    return { _status: 503, code: 'purge_failed', retryable: true, error: '中断中・破棄したセッションを消せませんでした' }
  }
  console.warn('[storeHandler] purged unfinished sessions (master cleared):', code, rows.length)
  return { ok: true, sessionIds: rows.map(r => r.id) }
}

// GET /store/:code/sessions/discarded … 取り戻せる破棄（24時間以内・新しい順）
export async function handleDiscardedList(db, code) {
  await purgeExpiredDiscarded(db, code).catch(() => {})
  const cutoff = new Date(Date.now() - DISCARD_KEEP_MS).toISOString()
  const rows = (await db.prepare(`
    SELECT session_id, type, item_count, started_at, discarded_at FROM discarded_sessions
    WHERE shop_code = ? AND discarded_at >= ? ORDER BY discarded_at DESC
  `).bind(code, cutoff).all()).results ?? []
  return rows.map(r => ({
    id: r.session_id, type: r.type ?? 'stock', itemCount: r.item_count ?? 0,
    startedAt: r.started_at, discardedAt: r.discarded_at,
    restorableUntil: new Date(Date.parse(r.discarded_at) + DISCARD_KEEP_MS).toISOString(),
  }))
}

// POST /store/:code/sessions/:id/restore … 破棄を取り消して「中断中」に戻す
export async function handleSessionRestore(db, code, sessionId) {
  const row = await db.prepare(`
    SELECT d.type, d.discarded_at, d.payload_json, s.started_at, s.item_count, s.status
    FROM discarded_sessions d JOIN sessions s ON s.id = d.session_id AND s.shop_code = d.shop_code
    WHERE d.shop_code = ? AND d.session_id = ?
  `).bind(code, sessionId).first()
  if (!row || Date.now() - Date.parse(row.discarded_at) > DISCARD_KEEP_MS) {
    return { _status: 410, code: 'discard_expired', error: '取り戻せる期間（24時間）を過ぎています' }
  }
  const type = row.type === 'order' ? 'order' : 'stock'
  // 進行中は種類ごとに1つ。別の進行中があるまま戻すと、どちらが正か分からなくなる
  const other = await db.prepare(`
    SELECT id FROM sessions WHERE shop_code = ? AND type = ? AND status <> 'completed' AND deleted_at IS NULL AND id <> ?
  `).bind(code, type, sessionId).first()
  if (other) {
    return {
      _status: 409, code: 'active_exists',
      error: `進行中の${type === 'order' ? '発注' : '棚卸'}があります。完了するか破棄してから取り戻してください`,
    }
  }
  try {
    await db.batch([
      db.prepare('UPDATE sessions SET deleted_at = NULL WHERE id = ? AND shop_code = ? AND deleted_at IS NOT NULL').bind(sessionId, code),
      db.prepare('DELETE FROM discarded_sessions WHERE shop_code = ? AND session_id = ?').bind(code, sessionId),
    ])
  } catch (e) {
    console.error('[storeHandler] session restore failed:', code, sessionId, e?.message ?? e)
    return { _status: 503, code: 'restore_failed', retryable: true, error: '取り戻せませんでした' }
  }
  let payload = null
  try { payload = JSON.parse(row.payload_json) } catch (_) { payload = null }
  return {
    ok: true,
    session: { id: sessionId, type, status: row.status, itemCount: row.item_count ?? 0, startedAt: row.started_at, endedAt: null },
    payload,
  }
}

// GET /store/:code/sessions/:id/lines
//
// 完了済みセッションの明細を D1 から読む（DATA-002 Phase 1 / R-001）。
// 一覧は D1 sessions、詳細は localStorage + store_history という持ち主の違いがあり、
// 端末を変えると「一覧には出るのに詳細が開けない」状態になっていた。
// 完了時の明細は inventory_lines に残っているので、そこを読み出す経路を用意する。
// D1 への復旧書き込みは行わない（User判断 2026-07-28: 方式A）。
//
// 店舗境界: session_id だけで引くと、他店舗のセッションIDを渡された場合に
// その店舗の明細が読める。SEC-002 と同じく shop_code と session_id の両方で絞る。
export async function handleSessionLinesGet(db, code, sessionId) {
  // セッションが自店舗のものであることを先に確認する。
  // 「他店舗のID」と「存在しないID」は同じ 404 にして、IDの存在有無を漏らさない。
  const session = await db.prepare(`
    SELECT id, started_at, ended_at, status, item_count, total_value, type
    FROM sessions WHERE id = ? AND shop_code = ?
  `).bind(sessionId, code).first()
  if (!session) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }

  // rowid 順＝完了時の挿入順。棚卸で入力した並びに最も近く、再取得しても安定する
  // （ON CONFLICT DO UPDATE は rowid を変えない）。
  const rows = await db.prepare(`
    SELECT item_name, category, qty, unit, unit_price, line_value, taken_at
    FROM inventory_lines
    WHERE session_id = ? AND shop_code = ?
    ORDER BY rowid
    LIMIT ?
  `).bind(sessionId, code, MAX_SESSION_LINES + 1).all()

  const all       = rows.results ?? []
  const truncated = all.length > MAX_SESSION_LINES
  const picked    = truncated ? all.slice(0, MAX_SESSION_LINES) : all

  const lines = picked.map(r => ({
    item:      r.item_name,
    qty:       r.qty,
    unit:      r.unit ?? null,
    unitPrice: r.unit_price ?? null,
    subtotal:  r.line_value ?? null,
    category:  r.category ?? null,
  }))

  // 表示日の決定順: 明細の taken_at → セッションの ended_at → started_at。
  // 過去取込ぶんは taken_at が実施日で、ended_at（取込した日時）とはずれる。
  const date = (picked.find(r => r.taken_at)?.taken_at
    ?? session.ended_at ?? session.started_at ?? '').slice(0, 10)

  return {
    sessionId,
    date,
    startedAt:  session.started_at,
    endedAt:    session.ended_at ?? null,
    status:     session.status,
    type:       session.type ?? 'stock',
    itemCount:  lines.length,
    totalValue: session.total_value ?? null,
    truncated,
    lines,
  }
}

// PUT /store/:code/sessions/:id  body: { status, itemCount? }
//
// **completed からは戻さない**（DATA-002 §1 / 状態遷移）。
// 完了要求の応答を取りこぼした端末は、保留していた `touch()`（active の遅延保存）を
// そのまま送ってくる。旧実装はそれを無条件に適用し、`status='active'`、`ended_at=NULL`、
// `item_count=<入力途中の件数>` で完了済みセッションを上書きしていた。
// `inventory_lines` と `store_history` は残るのに一覧だけが「進行中」へ戻るため、
// 完了済みの詳細に到達できなくなる（R-001 と同じ見え方）。
//
// 判定は UPDATE 文の WHERE 自身が持つ（単一文＝原子的）。後続の SELECT は
// 404 と 409 を区別してメッセージを出すためだけに使い、権限判定には使わない。
export async function handleSessionUpdate(db, code, sessionId, body) {
  const status = parseEnum(body?.status, ['active', 'completed', 'incomplete'])
  if (!status) return { _status: 400, code: 'invalid_status', error: '無効なステータスです' }

  // 旧実装は数値以外を黙って 0 にしていた。'12' や NaN を 0 として保存すると
  // 一覧の品目数が実際と食い違う（詳細を開くまで気づけない）。
  const itemCount = parseCount(body?.itemCount, MAX_LINES_PER_REQUEST)
  if (itemCount === undefined) return { _status: 400, code: 'invalid_count', error: '品目数が不正です' }

  // ── completed への遷移はこのAPIでは行わない（DATA-002 再レビュー §1）────────
  // 汎用PUTで completed にできると、`inventory_lines` も `store_history` も持たない
  // completed session を作れてしまう（＝一覧には出るのに詳細が空。R-001 そのもの）。
  // 完了は必ず `POST /sessions/:id/complete` を通す。ここでは**一切書き込まない**。
  if (status === 'completed') {
    const row = await db.prepare('SELECT status FROM sessions WHERE id = ? AND shop_code = ?')
      .bind(sessionId, code).first()
    if (!row) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
    // 既に completed への再送は、何も変更せず冪等成功とする。
    if (row.status === 'completed') return { ok: true }
    return {
      _status: 409, code: 'use_complete_endpoint', retryable: false,
      error: '棚卸の完了は完了APIから行ってください',
    }
  }

  const now = _now()

  // active / incomplete への遷移。completed からは戻さない（判定は WHERE 自身が持つ＝原子的）。
  // 完了応答を取りこぼした端末は保留していた `touch()` をそのまま送ってくるため、
  // 旧実装はそれを適用して完了済みセッションを進行中へ巻き戻していた。
  const res = await db.prepare(`
    UPDATE sessions SET status = ?, ended_at = ?, item_count = ?
    WHERE id = ? AND shop_code = ? AND status <> 'completed' AND deleted_at IS NULL
  `).bind(status, status === 'active' ? null : now, itemCount, sessionId, code).run()

  if (res?.meta?.changes === 1) return { ok: true }

  const row = await db.prepare('SELECT status FROM sessions WHERE id = ? AND shop_code = ?')
    .bind(sessionId, code).first()
  // 他店舗のIDと存在しないIDは同じ404（IDの存在有無を漏らさない）。
  if (!row) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  return {
    _status: 409, code: 'session_completed', retryable: false,
    error: '完了済みの棚卸は進行中に戻せません',
  }
}

// ── 発注 API ───────────────────────────────────────────────────────────────────
// 発注レコードの正は D1。学習（曜日別・適正在庫）はクライアントが order_lines から算出する。

// GET の `?sinceDays=` から「この日以降」を作る（1〜1000日）。
// 指定が無い・数でないときは既定の日数。`Number(null)` は 0 なので、そのまま数として扱うと
// 「指定なし」が「1日」へ丸められ、App（sinceDays を付けずに呼ぶ）には直近1日ぶんしか返らなかった。
function _sinceDate(sinceDays, defaultDays) {
  const n = sinceDays == null || sinceDays === '' ? NaN : Number(sinceDays)
  const days = Number.isFinite(n) ? Math.min(Math.max(n, 1), 1000) : defaultDays
  return new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10)
}

// GET /store/:code/orders?sinceDays=400
// 直近 sinceDays 日ぶんの発注レコードを新しい順で返す（クライアントの applyRemoteOrders 用）。
export async function handleOrdersGet(db, code, sinceDays) {
  const since = _sinceDate(sinceDays, 400)

  const heads = (await db.prepare(
    'SELECT id, order_date, supplier, axis, session_id, saved_at FROM orders WHERE shop_code = ? AND order_date >= ? ORDER BY order_date DESC LIMIT 1000'
  ).bind(code, since).all()).results ?? []
  if (heads.length === 0) return []

  const lineRows = (await db.prepare(
    'SELECT order_id, item, qty, unit, stock, lot, post_stock, excluded FROM order_lines WHERE shop_code = ? AND order_date >= ?'
  ).bind(code, since).all()).results ?? []

  const byOrder = {}
  for (const l of lineRows) {
    ;(byOrder[l.order_id] ??= []).push({
      item:      l.item,
      qty:       l.qty,
      unit:      l.unit ?? '',
      stock:     l.stock ?? null,
      lot:       l.lot ?? 1,
      postStock: l.post_stock ?? null,
      excluded:  !!l.excluded,
    })
  }

  return heads.map(h => ({
    id:        h.id,
    date:      h.order_date,
    supplier:  h.supplier ?? '',
    axis:      h.axis ?? '',
    sessionId: h.session_id ?? null,
    savedAt:   h.saved_at,
    lines:     byOrder[h.id] ?? [],
  }))
}

// POST /store/:code/orders  body: 発注レコード { id, date, supplier, axis, sessionId, savedAt, lines[] }
// 同一 id の再送は冪等（行を貼り直す）。
/**
 * 発注1件を書く文（ヘッダ・明細の削除・明細の追加）を組む。検証に失敗したら { error }。
 * 発注の保存（POST /orders）と、発注セッションの完了（同じトランザクションで記録を確定）の共通部品。
 */
async function _orderWrite(db, code, body, now) {
  const id = parseClientId(body.id)
  if (id === undefined) return { error: { _status: 400, code: 'invalid_id', error: 'IDの形式が不正です' } }
  const orderId = id ?? crypto.randomUUID()

  const date = parseDate(body.date, now.slice(0, 10))
  if (date === null) return { error: { _status: 400, code: 'invalid_date', error: '日付の形式が不正です' } }

  if (!Array.isArray(body.lines)) return { error: { _status: 400, error: '発注行がありません' } }
  const rawLines = body.lines
  if (rawLines.length > MAX_LINES_PER_REQUEST) return { error: { _status: 413, error: '発注行が多すぎます' } }

  // 数量は「発注しない行は送らない」契約。0・負数・NaN・Infinity・桁外れは拒否し、
  // 黙って0や1へ丸めない（DATA-001）。
  const clean = []
  for (const l of rawLines) {
    const item = text(l?.item, MAX_INGREDIENT_LEN)
    if (!item) continue
    // 0 は「確認したが発注しない」行として正当（excluded と併用される）。
    // 負数・NaN・Infinity・桁外れだけを拒否する。
    const qty = parseQty(l?.qty, { min: 0, max: MAX_ORDER_QTY })
    if (qty === null) return { error: { _status: 400, code: 'invalid_qty', error: `発注数が不正です: ${item}` } }
    const stock = parseOptionalNumber(l?.stock, { min: -MAX_ORDER_QTY, max: MAX_ORDER_QTY })
    if (stock === undefined) return { error: { _status: 400, code: 'invalid_qty', error: `在庫数が不正です: ${item}` } }
    const postStock = parseOptionalNumber(l?.postStock, { min: -MAX_ORDER_QTY, max: MAX_ORDER_QTY })
    if (postStock === undefined) return { error: { _status: 400, code: 'invalid_qty', error: `発注後在庫が不正です: ${item}` } }
    const lotNum = parseOptionalNumber(l?.lot, { min: Number.MIN_VALUE, max: MAX_ORDER_QTY })
    if (lotNum === undefined) return { error: { _status: 400, code: 'invalid_qty', error: `入数が不正です: ${item}` } }
    clean.push({
      item, qty, stock, postStock, itemId: l?.itemId,   // ID は形を検めて使う（itemIdMapJson）
      unit:     text(l?.unit, MAX_UNIT_LEN),
      lot:      lotNum ?? 1,
      excluded: l?.excluded ? 1 : 0,
    })
  }
  if (clean.length === 0) return { error: { _status: 400, error: '有効な発注行がありません' } }

  // 紐付け先セッションIDは形式不正なら拒否する。旧実装は `?? null` で黙って
  // 「紐付けなし」へ倒しており、発注が棚卸セッションから切り離されていた。
  const linkedSessionId = parseClientId(body.sessionId)
  if (linkedSessionId === undefined) {
    return { error: { _status: 400, code: 'invalid_id', error: 'セッションIDの形式が不正です' } }
  }

  // テナント境界: orders.id はグローバルPK。同じidを別店舗が指定しても、
  // 他店のヘッダ・明細を更新できないようownerを確認する。
  const owner = await db.prepare('SELECT shop_code FROM orders WHERE id = ?').bind(orderId).first()
  if (owner && owner.shop_code !== code) return { error: { _status: 409, error: '保存できませんでした' } }

  // ヘッダ・明細削除・明細追加を1つの batch（=1トランザクション）で書く（DATA-001）。
  // 以前はヘッダ→削除→N回INSERTが独立したwriteで、途中で落ちると
  // 「ヘッダはあるが明細が消えたまま」「一部の行だけ入った」状態が残った。
  //
  // SELECT後に別店舗が同じidを作る競合は upsert 自身の WHERE が原子的に拒否する。
  // batch は途中で中断できないため、明細INSERTも EXISTS で持ち主を確認し、
  // ヘッダが拒否された場合に明細だけが入るのを防ぐ。
  const headStmt = db.prepare(`
    INSERT INTO orders (id, shop_code, order_date, supplier, axis, session_id, saved_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET order_date = excluded.order_date, supplier = excluded.supplier, axis = excluded.axis,
      saved_at = excluded.saved_at
    WHERE orders.shop_code = excluded.shop_code
  `).bind(orderId, code, date, text(body.supplier, MAX_SUPPLIER_LEN), text(body.axis, MAX_SUPPLIER_LEN),
          linkedSessionId, clampClientIso(body.savedAt ?? now))   // 未来すぎる端末の時刻は今に（CLOCK-001）

  const delStmt = db.prepare('DELETE FROM order_lines WHERE order_id = ? AND shop_code = ?').bind(orderId, code)

  // 明細は複数行を1文へまとめる。1行1文だと N+2 statements になり、
  // Free の「Queries per Worker invocation = 50」を超える（D1公式制限・2026-08-09確認）。
  // 持ち主の確認は JOIN 元の orders 絞り込みが担う。
  const lineStmts = chunk(clean, ORDER_ROWS_PER_STATEMENT).map(group => {
    const { sql: values, col } = valueRows(group.length,
      ['item', 'qty', 'unit', 'stock', 'lot', 'post_stock', 'excluded'])
    // bind はSQL文中の ? の出現順。SELECTリストの2個（order_date, created_at）が先、
    // 次にFROM内の VALUES、最後にWHEREの2個。
    const binds = [date, itemIdMapJson(group, code), now]
    for (const l of group) binds.push(l.item, l.qty, l.unit, l.stock, l.lot, l.postStock, l.excluded)
    binds.push(orderId, code)
    return db.prepare(`
      INSERT INTO order_lines (order_id, shop_code, order_date, item_id, item, qty, unit, stock, lot, post_stock, excluded, created_at)
      SELECT o.id, o.shop_code, ?, ${itemIdFromMapSql(col.item)}, ${col.item}, ${col.qty}, ${col.unit}, ${col.stock}, ${col.lot}, ${col.post_stock}, ${col.excluded}, ?
      FROM orders o, (VALUES ${values}) v
      WHERE o.id = ? AND o.shop_code = ?
    `).bind(...binds)
  })

  return { orderId, statements: [headStmt, delStmt, ...lineStmts], lines: clean }
}

export async function handleOrderCreate(db, code, body = {}) {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }

  const now = _now()
  const w = await _orderWrite(db, code, body, now)
  if (w.error) return w.error
  const { orderId } = w

  let results
  try {
    results = await db.batch(w.statements)
  } catch (e) {
    console.error('[storeHandler] order create batch failed:', code, orderId, e?.message ?? e)
    return { _status: 503, code: 'order_save_failed', retryable: true, error: '保存できませんでした' }
  }

  const headWrite = results?.[0]
  if (headWrite?.success !== true || headWrite?.meta?.changes !== 1) {
    return { _status: 409, error: '保存できませんでした' }
  }
  return { ok: true, id: orderId }
}

// DELETE /store/:code/orders/:id
export async function handleOrderDelete(db, code, id, { actor = null } = {}) {
  // 不存在と他店舗所有を同じ404にして、idの存在有無を別店舗へ開示しない。
  const owner = await db.prepare('SELECT shop_code FROM orders WHERE id = ?').bind(id).first()
  if (!owner || owner.shop_code !== code) {
    return { _status: 404, code: 'order_not_found', error: '発注が見つかりません' }
  }

  // 明細とヘッダを1 batch（=1トランザクション）で消す（DATA-001）。
  // 独立した2 write だと、間で落ちたとき「ヘッダは残るが明細だけ消えた」状態になり、
  // 一覧には出るのに中身が空、という R-001 と同じ見え方を作る。
  // 記録帳（REC-001 段2）: 発注を消したこと（日付と明細の数）。発注の保存は入力中から何度も走るので記録しない（完了で記録する）
  let ledger = []
  if (actor) {
    let date = null, lines = null
    try {
      date = (await db.prepare('SELECT order_date FROM orders WHERE id = ? AND shop_code = ?').bind(id, code).first())?.order_date ?? null
      lines = Number((await db.prepare('SELECT COUNT(*) AS n FROM order_lines WHERE order_id = ? AND shop_code = ?').bind(id, code).first())?.n ?? 0)
    } catch (_) { /* 読めなくても消すことは止めない */ }
    ledger = _ledgerStmts(db, code, actor, [{ target: 'order', targetId: id, action: 'purge',
      changes: { date: [date, null], lines: [lines, null] } }],
    { sql: 'SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM orders WHERE id = ? AND shop_code = ?)', binds: [id, code] })
  }
  try {
    await batchWithLog(db, [
      db.prepare('DELETE FROM order_lines WHERE order_id = ? AND shop_code = ?').bind(id, code),
      db.prepare('DELETE FROM orders WHERE id = ? AND shop_code = ?').bind(id, code),
    ], ledger)
  } catch (e) {
    console.error('[storeHandler] order delete batch failed:', code, id, e?.message ?? e)
    return { _status: 503, code: 'order_delete_failed', retryable: true, error: '削除できませんでした' }
  }
  return { ok: true }
}

// ── 入出庫 API ─────────────────────────────────────────────────────────────────
// 入出庫レコードの正は D1。理論在庫はクライアントが棚卸＋movement_lines から算出する。

// GET /store/:code/movements?sinceDays=400
// 直近 sinceDays 日ぶんの入出庫レコードを新しい順で返す（クライアントの applyRemoteMovements 用）。
export async function handleMovementsGet(db, code, sinceDays) {
  const since = _sinceDate(sinceDays, 400)

  const heads = (await db.prepare(
    'SELECT id, move_date, type, note, order_id, saved_at, deleted_at, created_by FROM movements WHERE shop_code = ? AND move_date >= ? ORDER BY move_date DESC LIMIT 1000'
  ).bind(code, since).all()).results ?? []
  if (heads.length === 0) return []

  const lineRows = (await db.prepare(
    'SELECT movement_id, item, qty, unit, lot_date, lot_kind FROM movement_lines WHERE shop_code = ? AND move_date >= ?'
  ).bind(code, since).all()).results ?? []

  const byMove = {}
  for (const l of lineRows) {
    ;(byMove[l.movement_id] ??= []).push({
      item: l.item,
      qty:  l.qty,
      unit: l.unit ?? '',
      // 入庫の日付（期限・買った日。migration 0034）。入れていない行には付けない
      ...(l.lot_date ? { lotDate: l.lot_date, lotKind: l.lot_kind === 'exp' ? 'exp' : 'buy' } : {}),
    })
  }

  return heads.map(h => ({
    id:      h.id,
    date:    h.move_date,
    type:    h.type === 'out' ? 'out' : 'in',
    note:    h.note ?? '',
    orderId: h.order_id ?? null,
    savedAt: h.saved_at,
    deletedAt: h.deleted_at ?? null,      // 取り消し済み（理論在庫には数えない・24時間は元に戻せる）
    by:      h.created_by || null,
    byId:    h.created_by_id || null,
    lines:   byMove[h.id] ?? [],
  }))
}

// POST /store/:code/movements  body: 入出庫レコード { id, date, type, note, orderId, savedAt, lines[] }
// 同一 id の再送は冪等（行を貼り直す）。
/** 入出庫の中身の指紋（REC-001 段2）。日付・種別・メモ・明細（並びによらない） */
async function _movementDigest(date, type, note, lines) {
  const rows = lines.map(l => [l.item, Number(l.qty), l.unit ?? '', l.lotDate ?? null, l.lotKind ?? null])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([date, type, note ?? '', rows])))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}
async function _movementDigestFromDb(db, code, id) {
  try { return await _movementDigestRead(db, code, id) } catch (e) { console.warn('[change_log] movement digest skipped:', e?.message ?? e); return null }
}
async function _movementDigestRead(db, code, id) {
  const head = await db.prepare('SELECT move_date, type, note FROM movements WHERE id = ? AND shop_code = ?').bind(id, code).first()
  if (!head) return null
  const r = await db.prepare('SELECT item, qty, unit, lot_date, lot_kind FROM movement_lines WHERE movement_id = ? AND shop_code = ?').bind(id, code).all()
  const lines = (r?.results ?? []).map(l => ({ item: l.item, qty: l.qty, unit: l.unit, lotDate: l.lot_date, lotKind: l.lot_kind }))
  return { digest: await _movementDigest(head.move_date, head.type, head.note, lines), type: head.type, date: head.move_date, lines: lines.length }
}

export async function handleMovementCreate(db, code, body = {}, { actor = null } = {}) {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }

  const now = _now()

  const rawId = parseClientId(body.id)
  if (rawId === undefined) return { _status: 400, code: 'invalid_id', error: 'IDの形式が不正です' }
  const moveId = rawId ?? crypto.randomUUID()

  const date = parseDate(body.date, now.slice(0, 10))
  if (date === null) return { _status: 400, code: 'invalid_date', error: '日付の形式が不正です' }

  // 種別は入庫/出庫のどちらかでなければならない。旧実装は 'out' 以外をすべて 'in' に
  // していたため、typo や欠落した種別が「入庫」として理論在庫へ加算されていた。
  const type = parseEnum(body.type, ['in', 'out'])
  if (!type) return { _status: 400, code: 'invalid_type', error: '入出庫の種別が不正です' }

  if (!Array.isArray(body.lines)) return { _status: 400, error: '入出庫行がありません' }
  const rawLines = body.lines
  if (rawLines.length > MAX_LINES_PER_REQUEST) return { _status: 413, error: '入出庫行が多すぎます' }

  // 数量0・負数の入出庫は記録の意味がないため拒否する。
  // 従来は filter で黙って捨てていたので、送った側は成功したと誤解していた。
  const clean = []
  for (const l of rawLines) {
    const item = text(l?.item, MAX_INGREDIENT_LEN)
    if (!item) continue
    const qty = parseQty(l?.qty, { min: Number.MIN_VALUE, max: MAX_MOVEMENT_QTY })
    if (qty === null) return { _status: 400, code: 'invalid_qty', error: `数量が不正です: ${item}` }
    // 入庫の日付（期限・買った日。migration 0034）。出庫は持たない。形の崩れた日付は拒否する
    let lotDate = null, lotKind = null
    if (type === 'in' && l?.lotDate != null && l.lotDate !== '') {
      if (!isValidDate(l.lotDate)) return { _status: 400, code: 'invalid_date', error: `日付の形式が不正です: ${item}` }
      lotDate = l.lotDate
      lotKind = l.lotKind === 'exp' ? 'exp' : 'buy'
    }
    clean.push({ item, qty, unit: text(l?.unit, MAX_UNIT_LEN), lotDate, lotKind, itemId: l?.itemId })
  }
  if (clean.length === 0) return { _status: 400, error: '有効な入出庫行がありません' }

  // 出庫は発注紐付けを持たない。入庫の orderId は形式不正なら拒否する
  // （`?? null` で黙って紐付けを外すと、発注の消込状態が実態とずれる）。
  const parsedOrderId = parseClientId(body.orderId)
  if (parsedOrderId === undefined) {
    return { _status: 400, code: 'invalid_id', error: '発注IDの形式が不正です' }
  }
  const linkedOrderId = type === 'in' ? parsedOrderId : null

  // テナント境界: movements.id はグローバル PK。既存 id が別店舗のものなら拒否し、
  // 他店の入出庫ヘッダ（日付/種別/メモ/発注ID）を書き換えられないようにする。
  // 同一店舗の再送はこのチェックを通り、下の upsert で冪等に貼り直す。
  const owner = await db.prepare('SELECT shop_code, deleted_at FROM movements WHERE id = ?').bind(moveId).first()
  if (owner && owner.shop_code !== code) return { _status: 409, error: '保存できませんでした' }

  // 取り消し（deletedAt あり）と元に戻す（deletedAt なし）。記録は消さずに印だけ付け外す（migration 0019）。
  // 取り消した時刻はサーバーが決める（端末の時計に頼らない）。既に取り消し済みならその時刻を保つ。
  // 元に戻せるのは取り消しから24時間以内（User決定 2026-10-03）。過ぎたら拒否する。
  const wantVoid = body.deletedAt != null && body.deletedAt !== ''
  let deletedAt = null
  if (wantVoid) deletedAt = owner?.deleted_at || now
  else if (owner?.deleted_at) {
    const at = Date.parse(owner.deleted_at)
    if (Number.isFinite(at) && Date.now() - at > MOVEMENT_RESTORE_WINDOW_MS) {
      return { _status: 409, code: 'restore_expired', error: '取り消してから24時間を過ぎたため、元に戻せません' }
    }
  }
  const createdBy = text(body.by, MAX_MOVEMENT_BY_LEN)
  const createdById = text(body.byId, MAX_DEVICE_ID_LEN)

  // ヘッダ・明細削除・明細追加を1つの batch（=1トランザクション）で書く（DATA-001）。
  // 明細を消してからヘッダを書いていたため、間で落ちると明細だけ消えた状態が残った。
  //
  // upsert に WHERE を足した。SELECT 後に別店舗が同じ id を作る競合で、
  // 他店のヘッダを上書きできてしまう隙間が残っていた（handleOrderCreate と同じ形へ揃える）。
  const headStmt = db.prepare(`
    INSERT INTO movements (id, shop_code, move_date, type, note, order_id, saved_at, deleted_at, created_by, created_by_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET move_date = excluded.move_date, type = excluded.type, note = excluded.note, order_id = excluded.order_id,
      deleted_at = excluded.deleted_at,
      created_by    = CASE WHEN excluded.created_by <> '' THEN excluded.created_by    ELSE movements.created_by    END,
      created_by_id = CASE WHEN excluded.created_by <> '' THEN excluded.created_by_id ELSE movements.created_by_id END
    WHERE movements.shop_code = excluded.shop_code
  `).bind(moveId, code, date, type, text(body.note, MAX_NOTE_LEN), linkedOrderId, clampClientIso(body.savedAt ?? now), deletedAt, createdBy, createdById || null)

  const delStmt = db.prepare('DELETE FROM movement_lines WHERE movement_id = ? AND shop_code = ?').bind(moveId, code)

  // 明細は複数行を1文へまとめる（D1の queries/invocation 対策・constants.js 参照）。
  // 持ち主の確認は JOIN 元の movements 絞り込みが担う。
  const lineStmts = chunk(clean, MOVEMENT_ROWS_PER_STATEMENT).map(group => {
    const { sql: values, col } = valueRows(group.length, ['item', 'qty', 'unit', 'lotDate', 'lotKind'])
    const binds = [date, itemIdMapJson(group, code), now]
    for (const l of group) binds.push(l.item, l.qty, l.unit, l.lotDate, l.lotKind)
    binds.push(moveId, code)
    return db.prepare(`
      INSERT INTO movement_lines (movement_id, shop_code, move_date, item_id, item, qty, unit, lot_date, lot_kind, created_at)
      SELECT m.id, m.shop_code, ?, ${itemIdFromMapSql(col.item)}, ${col.item}, ${col.qty}, ${col.unit}, ${col.lotDate}, ${col.lotKind}, ?
      FROM movements m, (VALUES ${values}) v
      WHERE m.id = ? AND m.shop_code = ?
    `).bind(...binds)
  })

  // 記録帳（REC-001 段2）: 記録した・直した・取り消した・戻した。中身が同じ送り直しは足さない
  let ledger = []
  if (actor) {
    const note = text(body.note, MAX_NOTE_LEN)
    const digest = await _movementDigest(date, type, note, clean)
    const before = owner ? await _movementDigestFromDb(db, code, moveId) : null
    const action = !owner ? (deletedAt ? null : 'create')
      : deletedAt && !owner.deleted_at ? 'delete'
        : !deletedAt && owner.deleted_at ? 'restore'
          : before?.digest !== digest ? 'edit' : null
    if (action) {
      ledger = _ledgerStmts(db, code, actor, [{ target: 'movement', targetId: moveId, action,
        changes: { type: [before?.type ?? null, type], date: [before?.date ?? null, date], lines: [before?.lines ?? null, clean.length], digest: [before?.digest ?? null, digest] } }],
      { sql: 'SELECT 1 FROM movements WHERE id = ? AND shop_code = ?', binds: [moveId, code] })
    }
  }

  let results
  try {
    results = await batchWithLog(db, [headStmt, delStmt, ...lineStmts], ledger)
  } catch (e) {
    console.error('[storeHandler] movement create batch failed:', code, moveId, e?.message ?? e)
    return { _status: 503, code: 'movement_save_failed', retryable: true, error: '保存できませんでした' }
  }

  const headWrite = results?.[0]
  if (headWrite?.success !== true || headWrite?.meta?.changes !== 1) {
    return { _status: 409, error: '保存できませんでした' }
  }
  return { ok: true, id: moveId }
}

// DELETE /store/:code/movements/:id
export async function handleMovementDelete(db, code, id, { actor = null } = {}) {
  // 不存在と他店舗所有を同じ404にして、idの存在有無を別店舗へ開示しない（handleOrderDeleteと同じ形）。
  const owner = await db.prepare('SELECT shop_code FROM movements WHERE id = ?').bind(id).first()
  if (!owner || owner.shop_code !== code) {
    return { _status: 404, code: 'movement_not_found', error: '入出庫が見つかりません' }
  }

  // 明細とヘッダを1 batch で消す（DATA-001）。順序が逆でも部分状態を残さない。
  // 記録帳（REC-001 段2）: 消したこと（消す前の中身の指紋）
  const before = actor ? await _movementDigestFromDb(db, code, id) : null
  const ledger = before ? _ledgerStmts(db, code, actor, [{ target: 'movement', targetId: id, action: 'purge',
    changes: { type: [before.type, null], date: [before.date, null], lines: [before.lines, null], digest: [before.digest, null] } }],
  { sql: 'SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM movements WHERE id = ? AND shop_code = ?)', binds: [id, code] }) : []
  try {
    await batchWithLog(db, [
      db.prepare('DELETE FROM movement_lines WHERE movement_id = ? AND shop_code = ?').bind(id, code),
      db.prepare('DELETE FROM movements WHERE id = ? AND shop_code = ?').bind(id, code),
    ], ledger)
  } catch (e) {
    console.error('[storeHandler] movement delete batch failed:', code, id, e?.message ?? e)
    return { _status: 503, code: 'movement_delete_failed', retryable: true, error: '削除できませんでした' }
  }
  return { ok: true }
}

// ── 完了 snapshot の canonical 化（DATA-002 §1）────────────────────────────────

/**
 * client の snapshot から、保存してよい任意 metadata だけを取り出す。
 *
 * 主要項目（items / itemCount / totalValue / date / sessionId / type）はここでは扱わない。
 * それらは検証済みの inventory rows から server が組み立てる。
 * ここに無い鍵（`dirty` / `synced` / `serverRevision` など client 内部の状態や、
 * 未知の任意データ）は捨てる。件数と文字列長も上限で切る。
 */
// 監査エントリの時刻。epoch ms（数値）を第一に扱い、ISO 文字列も受ける。
function _auditTimestamp(v) {
  const n = parseOptionalNumber(v, { min: 0, max: MAX_ENTRY_AT_MS })
  if (typeof n === 'number') return n
  return text(v, 40)
}

function _snapshotMeta(snapshot) {
  const log = entries => (Array.isArray(entries) ? entries : [])
    .slice(0, MAX_SNAPSHOT_LOG_ENTRIES)
    .filter(e => e != null && typeof e === 'object' && !Array.isArray(e))
    .map(e => ({
      id:         text(e.id, MAX_ID_LEN),
      ingredient: text(e.ingredient, MAX_INGREDIENT_LEN),
      action:     text(e.action, 32),
      delta:      parseOptionalNumber(e.delta, { min: -MAX_INVENTORY_QTY, max: MAX_INVENTORY_QTY }) ?? null,
      totalQty:   parseOptionalNumber(e.totalQty, { min: -MAX_INVENTORY_QTY, max: MAX_INVENTORY_QTY }) ?? null,
      unit:       text(e.unit, MAX_UNIT_LEN),
      enteredBy:  text(e.enteredBy, MAX_DEVICE_NAME_LEN),
      // 誰が入れたかの識別子。同名端末の区別と、将来ログを D1 の行として持つときの
      // 集計キーになるので落とさない。
      enteredById: text(e.enteredById, MAX_DEVICE_ID_LEN),
      // client は epoch ms（数値）で送る。text() に通すと "1700000000000" という
      // 文字列になり、`new Date(...)` が Invalid Date になって時刻が表示できなくなる。
      // 数値として解釈できるものは数値で保存し、ISO 文字列だけ文字列で残す。
      timestamp:  _auditTimestamp(e.timestamp),
    }))

  const participants = Array.isArray(snapshot.participants)
    ? snapshot.participants
        .slice(0, MAX_SNAPSHOT_PARTICIPANTS)
        .filter(p => p != null && typeof p === 'object' && !Array.isArray(p))
        .map(p => ({
          name:  text(p.name, MAX_DEVICE_NAME_LEN),
          items: (Array.isArray(p.items) ? p.items : [])
            .slice(0, MAX_SNAPSHOT_ITEMS)
            .filter(it => it != null && typeof it === 'object')
            .map(it => ({
              item: text(it.item, MAX_INGREDIENT_LEN),
              qty:  parseOptionalNumber(it.qty, { min: -MAX_INVENTORY_QTY, max: MAX_INVENTORY_QTY }) ?? null,
              unit: text(it.unit, MAX_UNIT_LEN),
              // at = その品目を最後に入力した時刻（epoch ms）。参加者別の「いつ」に使う。
              // 端末時計なので順序の根拠にはしない（表示のみ）。範囲外・非数は null に落とす。
              at:   parseOptionalNumber(it.at, { min: 0, max: MAX_ENTRY_AT_MS }) ?? null,
            })),
          totalValue: parseOptionalNumber(p.totalValue, { min: -MAX_UNIT_PRICE * MAX_INVENTORY_QTY, max: MAX_UNIT_PRICE * MAX_INVENTORY_QTY }) ?? null,
        }))
    : null

  return {
    entryLog:     log(snapshot.entryLog),
    auditLog:     log(snapshot.auditLog),
    participants,
    flaggedItems: (Array.isArray(snapshot.flaggedItems) ? snapshot.flaggedItems : [])
      .slice(0, MAX_SNAPSHOT_ITEMS)
      .map(v => text(v, MAX_INGREDIENT_LEN))
      .filter(Boolean),
    activeMs:  parseOptionalNumber(snapshot.activeMs, { min: 0, max: 366 * 86400_000 }) ?? null,
    axisNames: (Array.isArray(snapshot.axisNames) ? snapshot.axisNames : ['', ''])
      .slice(0, 2).map(v => text(v, MAX_SUPPLIER_LEN)),
    // 表示の並び（ホームと同じ順で見せるため）。ジャンルの順と、振り分けのグループ順。
    categoryOrder: _labelList(snapshot.categoryOrder, MAX_INGREDIENT_LEN),
    axisGroupsA:   _labelList(snapshot.axisGroupsA, MAX_SUPPLIER_LEN),
    axisGroupsB:   _labelList(snapshot.axisGroupsB, MAX_SUPPLIER_LEN),
    locked: snapshot.locked === true,
  }
}

/** 表示順のラベル一覧（文字列だけ・重複なし・件数上限つき）。 */
function _labelList(v, maxLen) {
  if (!Array.isArray(v)) return []
  const out = []
  const seen = new Set()
  for (const raw of v.slice(0, MAX_SNAPSHOT_LABELS)) {
    const t = text(raw, maxLen)
    if (!t || seen.has(t)) continue
    seen.add(t)
    out.push(t)
  }
  return out
}

/**
 * 検証済み inventory rows と client snapshot を突き合わせて canonical snapshot を作る。
 *
 * client の snapshot をそのまま保存すると、items が空・件数や合計が実際と違う・
 * 別セッションの sessionId を名乗る履歴を作れてしまう（＝R-001 と同じ「一覧に出るのに
 * 詳細が合わない」状態を、API から新しく作れる）。
 *
 * - 数量・単位・単価・小計は **rows で上書き**する（正規化）。
 * - `qty` を持つ品目の集合が rows と一致しない場合は保存せず 400 で拒否する。
 *   多い＝サーバーに明細が無いものを「入力済み」と主張している。
 *   少ない＝明細にあるものが履歴から欠ける。どちらも表示が実データと食い違う。
 * - 未入力（`qty: null`）の品目は表示のためにそのまま残す（棚卸で数えなかった品目）。
 *
 * @returns {{ snapshot?: object, error?: object }}
 */
function _canonicalStockSnapshot({ sessionId, date, rows, totalValue, snapshot, now }) {
  const rowByItem = new Map(rows.map(r => [r.item, r]))
  const rawItems  = Array.isArray(snapshot.items) ? snapshot.items : []
  if (rawItems.length > MAX_SNAPSHOT_ITEMS) {
    return { error: { _status: 413, code: 'snapshot_too_large', error: 'スナップショットの品目数が多すぎます' } }
  }

  const items   = []
  const matched = new Set()
  const seen    = new Set()

  for (const raw of rawItems) {
    if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
      return { error: { _status: 400, code: 'invalid_snapshot', error: 'スナップショットの明細が不正です' } }
    }
    const item = text(raw.item, MAX_INGREDIENT_LEN)
    if (!item || seen.has(item)) continue
    seen.add(item)

    const row = rowByItem.get(item)
    if (!row) {
      // 明細に無い品目が数量を主張している = 改ざんか client 側の不整合。
      if (raw.qty != null) {
        return {
          error: {
            _status: 400, code: 'snapshot_mismatch', item,
            error: '棚卸の明細とスナップショットが一致しません',
          },
        }
      }
      // 未入力の品目はそのまま表示用に残す。
      items.push({
        item, qty: null, unit: text(raw.unit, MAX_UNIT_LEN), unitPrice: null, subtotal: null,
        ..._snapshotItemLabels(raw),
      })
      continue
    }

    matched.add(item)
    items.push({
      item,
      qty:       row.qty,
      unit:      row.unit ?? '',
      unitPrice: row.price,
      subtotal:  row.value,
      ..._snapshotItemLabels(raw),
    })
  }

  if (matched.size !== rows.length) {
    return {
      error: {
        _status: 400, code: 'snapshot_mismatch',
        error: '棚卸の明細とスナップショットが一致しません',
      },
    }
  }

  return {
    snapshot: {
      // ── server が決める主要項目 ──
      sessionId,
      date,
      type:       'stock',
      savedAt:    now,          // 端末時計ではなくサーバー時刻を正とする
      items,
      itemCount:  rows.length,
      totalValue,
      // ── allowlist した任意 metadata ──
      ..._snapshotMeta(snapshot),
    },
  }
}

/** 明細に影響しない表示用ラベル（切り詰めるだけ・保存してよい）。 */
function _snapshotItemLabels(raw) {
  return {
    code:      text(raw.code, MAX_ID_LEN),
    flagged:   raw.flagged === true,
    category:  raw.category == null ? null : text(raw.category, MAX_INGREDIENT_LEN),
    lotSize:   text(raw.lotSize, MAX_UNIT_LEN),
    prevMonth: text(raw.prevMonth, MAX_UNIT_LEN),
    tagA:      text(raw.tagA, MAX_SUPPLIER_LEN),
    tagB:      text(raw.tagB, MAX_SUPPLIER_LEN),
  }
}

// POST /store/:code/sessions/:id/complete
//
// **セッション種別ごとに完了契約が違う**（DATA-002 §1）。旧実装は種別を見ずに
// 「snapshot 必須」を全経路へ課しており、発注セッション（在庫入力を伴わない）は
// 完了できなかった。
//
// ## stock（棚卸）
//   要求: `{ inventory, prices, takenAt?, snapshot }`
//   - `snapshot` は必須。無ければ 400 `snapshot_required`。
//   - 保存する snapshot は **server が検証済み inventory rows から canonical 化**する。
//     `sessionId` / `date` / `type` / `items` / `itemCount` / `totalValue` は client 値を採らない。
//   - 明細と snapshot.items が食い違えば 400 `snapshot_mismatch`（何も書かない）。
//   - `inventory` が 0 件の完了は 400 `empty_inventory`。
//     明細も items も無い「完了」は、一覧に出るのに詳細が空という R-001 そのものになる。
//   - `sessions` / `inventory_lines` / `store_history` を1つの `db.batch` で書く。
//   - 応答: `{ ok, sessionId, type:'stock', itemCount, totalValue, snapshotSaved:true,
//              serverRevision, serverSavedAt }`
//
// ## order（発注確認）
//   要求: `{ itemCount }`
//   - `store_history` を **書かない**。発注の正本は `orders` / `order_lines` で、
//     App の完了一覧も `type==='order'` を除外している。架空の marker snapshot を
//     作ると、履歴・カレンダー・分析に発注が棚卸として現れる。
//   - `snapshot` や `inventory` を送ってきたら 400 `snapshot_not_allowed`。
//     「発注なのに棚卸の snapshot を作ってしまう」経路を API として塞ぐ。
//   - 一覧の `itemCount` は client 値（検証済み）。発注明細は `POST /orders` が
//     別経路・別タイミングで冪等に書くため、完了を order_lines の到着に依存させると
//     未送信キューが残っている間だけ完了できなくなる。詳細の正本は `orders` 側。
//   - 応答: `{ ok, sessionId, type:'order', itemCount, snapshotSaved:false }`
//
// ## 確定は1回だけ（DATA-002 再レビュー §3）
//   最初の1要求だけが completed を確定できる。確定内容は `session_completions`
//   （migration 0016）の claim 行に fingerprint として残る。
//   - まったく同じ intent の再送 → 保存済みの結果をそのまま返す
//   - 数量・単価・日付・明細・件数・合計が違う再送 → 409 `completion_intent_conflict`
//   fingerprint は **server が検証済みの値からだけ**作る。client 送信値は信用しない。
//
// 冪等性: どちらも同じ要求の再送で最終状態が変わらない。
// completed になった後の active 更新は `handleSessionUpdate` が 409 で拒否する。
/**
 * 記録帳（変更の記録）へ足す文（REC-001 段2）。actor が無ければ足さない（古い呼び方・テスト）。
 * guard を満たすときだけ効く（本体が書けたときだけ・同じ batch）
 */
function _ledgerStmts(db, code, actor, rows, guard = null) {
  if (!actor) return []
  try { return logStatements(db, code, actor, rows, undefined, guard) } catch (e) { console.warn('[change_log] ledger skipped:', e?.message ?? e); return [] }
}

export async function handleSessionComplete(db, code, sessionId, body, { actor = null } = {}) {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }

  const { inventory = {}, prices = {}, takenAt, snapshot } = body ?? {}
  if (inventory == null || typeof inventory !== 'object' || Array.isArray(inventory)) {
    return { _status: 400, error: '在庫データの形式が不正です' }
  }
  if (Object.keys(inventory).length > MAX_LINES_PER_REQUEST) {
    return { _status: 413, error: '品目数が多すぎます' }
  }

  const now   = _now()
  const today = now.slice(0, 10)

  // 棚卸日は **takenAt ひとつ**で決まる（DATA-002 再レビュー §2）。
  // `inventory_lines.taken_at` になり、分析・カレンダーの日付そのもの。
  const taken = parseDate(takenAt, today)
  if (taken === null) return { _status: 400, code: 'invalid_date', error: '棚卸日の形式が不正です' }

  const session = await db.prepare(
    'SELECT id, type, status FROM sessions WHERE id = ? AND shop_code = ? AND deleted_at IS NULL'
  ).bind(sessionId, code).first()
  if (!session) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }

  const type = session.type === 'order' ? 'order' : 'stock'
  if (type === 'order') return _completeOrderSession(db, code, sessionId, session, body, now, actor)

  // ── 以降 stock ──────────────────────────────────────────────────────────────
  if (snapshot == null) {
    return { _status: 400, code: 'snapshot_required', error: '棚卸の明細（スナップショット）がありません' }
  }
  if (typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return { _status: 400, code: 'invalid_snapshot', error: 'スナップショットの形式が不正です' }
  }

  // snapshot.date は canonical 日付（takenAt）と一致していなければならない。
  // 旧実装は両方を別々に受理していたため、`inventory_lines.taken_at = 08-09` と
  // `store_history.snapshot_date = 08-10` という分裂した記録を作れた。
  if (snapshot.date != null && snapshot.date !== '') {
    if (!isValidDate(snapshot.date)) {
      return { _status: 400, code: 'invalid_date', error: 'スナップショットの日付が不正です' }
    }
    if (snapshot.date !== taken) {
      return {
        _status: 400, code: 'snapshot_date_mismatch',
        error: '棚卸日とスナップショットの日付が一致しません',
      }
    }
  }

  const built = inventoryLineStatements(db, { sessionId, shopCode: code, takenAt: taken, inventory, prices })
  // 数量・単価が業務契約に合わない場合は、何も書かずに 400 を返す（0 へ丸めない・DATA-001）。
  if (built.error) return built.error
  const { rows, itemCount, totalValue } = built

  // 明細が1件も無い完了は成立させない。sessions だけ completed になり、
  // inventory_lines も items も空の履歴が残る＝詳細が開けない棚卸そのもの。
  if (itemCount === 0) {
    return { _status: 400, code: 'empty_inventory', error: '棚卸の明細がありません' }
  }

  const canonical = _canonicalStockSnapshot({
    sessionId, date: taken, rows, totalValue, snapshot, now,
  })
  if (canonical.error) return canonical.error

  // server が検証・正規化した値だけから作る canonical intent の指紋。
  // **保存する canonical snapshot 全体**（volatile な鍵を除く）を含めるので、
  // `category` / `code` / `auditLog` など「明細以外だが保存される項目」を変えた再送も
  // 別 intent として 409 になる（server 旧内容・端末新内容の食い違いを作らない）。
  const fingerprint = await _completionFingerprint({
    type: 'stock', date: taken, itemCount, totalValue, rows, snapshot: canonical.snapshot,
  })

  // 既に確定済みなら、同じ intent の再送だけを冪等成功にする。
  const settled = await _settledCompletion(db, code, sessionId, fingerprint, {
    type: 'stock', requireHistory: true,
  })
  if (settled) return settled

  const claim = completionClaimGuard(fingerprint)

  // batch の先頭で claim を取る。PRIMARY KEY(shop_code, session_id) と
  // `status <> 'completed'` により、**この batch で確定できるのは1要求だけ**。
  // 以降の全文はこの claim 行の存在に従属するので、claim を取れなかった側は
  // 1行も書き込めない（時刻 marker と違い、同一ミリ秒でも区別できる）。
  const claimStatement = db.prepare(`
    INSERT INTO session_completions
      (shop_code, session_id, fingerprint, type, taken_at, item_count, total_value, completed_at)
    SELECT ?, ?, ?, 'stock', ?, ?, ?, ?
    WHERE EXISTS (
      SELECT 1 FROM sessions s
      WHERE s.id = ? AND s.shop_code = ? AND s.deleted_at IS NULL AND s.status <> 'completed'
    )
  `).bind(code, sessionId, fingerprint, taken, itemCount, totalValue, now, sessionId, code)

  const sessionUpdate = db.prepare(`
    UPDATE sessions
    SET status = 'completed', ended_at = ?, item_count = ?, total_value = ?, reopened_at = NULL
    WHERE id = ? AND shop_code = ? AND deleted_at IS NULL
      AND ${completionClaimExists(code, sessionId, fingerprint).sql}
  `).bind(now, itemCount, totalValue, sessionId, code,
          ...completionClaimExists(code, sessionId, fingerprint).binds)

  // 明細も claim に従属させる（JOIN 元の sessions 経由で相関）。
  const lineStatements = inventoryLineStatements(db, {
    sessionId, shopCode: code, takenAt: taken, inventory, prices, claim,
  }).statements

  // 表示・分析用スナップショットも同じ batch に載せる（DATA-001 / 第2セッション）。
  // sessions を参照する INSERT ... SELECT なので snapshot だけが残ることはない。
  const snapStatement = sessionSnapshotStatement(db, code, sessionId, canonical.snapshot, now, { claim })
  // revision の読み戻しも同じ batch。別要求の revision を自分の応答にしない。
  const stampStatement = historyStampStatement(db, code, { sessionId })

  let results
  try {
    // 記録帳: 棚卸の完了と結果の指紋（REC-001 段2）。claim が取れたときだけ
    const ex = completionClaimExists(code, sessionId, fingerprint)
    const ledger = _ledgerStmts(db, code, actor, [{ target: 'session', targetId: sessionId, action: 'complete',
      changes: { type: [null, 'stock'], date: [null, taken], count: [null, itemCount], digest: [null, fingerprint] } }],
    { sql: `SELECT 1 WHERE ${ex.sql}`, binds: ex.binds })
    results = await batchWithLog(db, [claimStatement, sessionUpdate, ...lineStatements, snapStatement, stampStatement], ledger)
  } catch (e) {
    // 途中で落ちた場合、batch はトランザクションごと巻き戻る。
    // 完了扱いにせず、クライアントが再送できる形で返す。
    console.error('[storeHandler] session complete batch failed:', code, sessionId, e?.message ?? e)
    // 検証環境では batch の構成も添える。エラー文面だけでは、どの文が大きすぎるのか
    // （明細のまとめ方なのか、別の文なのか）が切り分けられない。
    // **文を実行し直さない** — 再実行すると一部だけ適用される危険がある。
    const shape = _debugErrors
      ? ` | stmts=${1 + 1 + lineStatements.length + 2} lines=${lineStatements.length}`
        + ` items=${itemCount} inv=${Object.keys(inventory ?? {}).length}`
        + ` snapKB=${Math.round(jsonByteLength(canonical.snapshot) / 1024)}`
      : ''
    // compound SELECT の上限に当たった場合だけ、実D1の数え方を測って添える。
    // 明細は 19 項ずつに切ってあるので、これが出る時点で前提が違っている。
    const probe = _debugErrors && /compound/i.test(String(e?.message ?? ''))
      ? ` | ${await _probeCompound(db)}`
      : ''
    return {
      _status: 503, code: 'complete_failed', retryable: true,
      error: '完了を保存できませんでした',
      detail: _debugErrors ? `${_errDetail(e)}${shape}${probe}` : undefined,
    }
  }

  // claim を取れなかった = 直前に別要求が確定した / 既に completed だった /
  // セッションが消えた（他店舗のものになった）。
  // 明細も snapshot も claim 条件で 0 行なので、部分的に書かれた状態にはならない。
  if (results?.[0]?.meta?.changes !== 1) {
    const raced = await _settledCompletion(db, code, sessionId, fingerprint, {
      type: 'stock', requireHistory: true,
    })
    if (raced) return raced
    return await _claimFailureReason(db, code, sessionId)
  }

  // UPDATE が 0 行 = claim 直後にセッションが消えた/他店舗のものになった。
  if (results?.[1]?.meta?.changes !== 1) {
    return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  }

  // 読み戻しは本体の最後の文（記録帳の文は後ろに付く）
  const stamp = readStampResult(results[3 + lineStatements.length])
  if (!stamp) {
    console.error('[storeHandler] complete revision missing after write:', code, sessionId)
    return {
      _status: 503, code: 'complete_failed', retryable: true,
      error: '完了を確認できませんでした',
      // batch は通ったのに履歴の revision が読めない = snapshot 行が書かれていない
      detail: _debugErrors ? 'snapshot row missing after batch' : undefined,
    }
  }

  return {
    ok: true, sessionId, type: 'stock', date: taken, itemCount, totalValue,
    snapshotSaved: true, ...stamp,
  }
}

/**
 * fingerprint から**意図的に除外する** canonical snapshot の鍵。
 *
 * ここに挙げた項目だけは「違っていても同じ intent」とみなす。理由が無いものは足さない。
 *
 * - `savedAt`: server 時刻。要求のたびに必ず変わるため、含めると再送が常に別 intent になる。
 * - `activeMs`: 端末の計測時間。完了に失敗して同じ画面から再試行すると増えるため、
 *   含めると正当な再送が 409 になる。表示用の参考値で、棚卸の記録内容そのものではない。
 *
 * これ以外（`items` の全列 = 数量・単位・単価・小計に加え `code` / `flagged` / `category` /
 * `lotSize` / `prevMonth` / `tagA` / `tagB`、および `entryLog` / `auditLog` / `participants` /
 * `flaggedItems` / `axisNames` / `locked` / `itemCount` / `totalValue` / `date` / `sessionId` /
 * `type`）は**すべて fingerprint に含める**。保存対象なのに指紋から漏れていると、
 * その項目だけを変えた再送が「同じ intent」として replay 成功になり、
 * **サーバーは旧内容・端末は新内容**という食い違いを作る。
 */
const FINGERPRINT_EXCLUDED_SNAPSHOT_KEYS = ['savedAt', 'activeMs']

/**
 * canonical intent の指紋。**server が検証・正規化した値だけ**から作る。
 *
 * client が送る fingerprint は受け取らない（改ざんで別内容の上書きが通ってしまう）。
 * stock では「保存する canonical snapshot そのもの」から上記の除外鍵を落としたものを使うため、
 * 保存対象が増えても指紋の対象が自動的に追随する。
 */
async function _completionFingerprint({ type, date, itemCount, totalValue, rows = [], snapshot = null }) {
  // canonical snapshot は server が固定の鍵順で組み立てるので、JSON 化は決定的。
  const stable = snapshot == null ? null : Object.fromEntries(
    Object.entries(snapshot).filter(([k]) => !FINGERPRINT_EXCLUDED_SNAPSHOT_KEYS.includes(k)),
  )
  const canonical = JSON.stringify({
    type, date, itemCount, totalValue: totalValue ?? null,
    rows: rows.map(r => [r.item, r.qty, r.unit ?? '', r.price, r.value]),
    snapshot: stable,
  })
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/**
 * claim を取れなかった原因を、実際の状態から確定させる。
 * セッションが消えていれば 404、それ以外は別内容での確定済みとして 409。
 */
async function _claimFailureReason(db, code, sessionId) {
  const row = await db.prepare(
    'SELECT status FROM sessions WHERE id = ? AND shop_code = ? AND deleted_at IS NULL'
  ).bind(sessionId, code).first()
  if (!row) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  return _completionConflict(sessionId)
}

function _completionConflict(sessionId, reason = 'different_payload') {
  return {
    _status: 409, code: 'completion_intent_conflict', reason, sessionId, retryable: false,
    error: 'この棚卸は別の内容で完了済みです',
  }
}

/**
 * 確定済み completion があるかを見て、再送の扱いを決める。
 *
 * @returns 応答オブジェクト（返すべき場合）／ null（新規確定へ進んでよい場合）
 */
async function _settledCompletion(db, code, sessionId, fingerprint, { type, requireHistory }) {
  const claim = await db.prepare(`
    SELECT fingerprint, type, taken_at, item_count, total_value
    FROM session_completions WHERE shop_code = ? AND session_id = ?
  `).bind(code, sessionId).first()

  if (!claim) {
    // claim が無いのに completed = **0016 適用前に完了したセッション**。
    // 当時の要求と同一かを判定する材料が無いため、推測で fingerprint を作らず
    // fail-closed にする（保存済みデータは無傷。詳細APIで内容を確認できる）。
    const row = await db.prepare('SELECT status FROM sessions WHERE id = ? AND shop_code = ?')
      .bind(sessionId, code).first()
    if (row?.status === 'completed') return _completionConflict(sessionId, 'already_completed')
    return null
  }

  if (claim.fingerprint !== fingerprint) return _completionConflict(sessionId)

  if (type === 'order') {
    return {
      ok: true, sessionId, type: 'order', itemCount: claim.item_count,
      snapshotSaved: false, replay: true,
    }
  }

  // stale claim を「保存済み」と答えない（DATA-002 再レビュー §5）。
  // session が消えている / snapshot が消えている場合、replay を成功にすると
  // client は存在しない記録を保存済みとして扱う。
  const stamp = requireHistory
    ? readStampResult(await historyStampStatement(db, code, { sessionId }).all())
    : null
  if (requireHistory && !stamp) {
    console.error('[storeHandler] stale completion claim (history missing):', code, sessionId)
    return {
      _status: 409, code: 'completion_record_missing', sessionId, retryable: false,
      error: 'この棚卸の記録が見つかりません。セッションを削除してからやり直してください',
    }
  }

  return {
    ok: true, sessionId, type: 'stock', date: claim.taken_at,
    itemCount: claim.item_count, totalValue: claim.total_value ?? null,
    snapshotSaved: true, replay: true, ...(stamp ?? {}),
  }
}

/**
 * 発注セッションの完了。`store_history` も `inventory_lines` も書かない。
 * 確定は claim（migration 0016）が持ち、同じ `itemCount` の再送だけを冪等成功にする。
 */
async function _completeOrderSession(db, code, sessionId, session, body, now, actor = null) {
  const { inventory, snapshot, itemCount: rawCount } = body ?? {}
  if (snapshot != null) {
    return {
      _status: 400, code: 'snapshot_not_allowed',
      error: '発注セッションに棚卸のスナップショットは保存できません',
    }
  }
  if (inventory != null && typeof inventory === 'object' && Object.keys(inventory).length > 0) {
    return {
      _status: 400, code: 'snapshot_not_allowed',
      error: '発注セッションに棚卸の明細は保存できません',
    }
  }

  const parsed = parseCount(rawCount, MAX_LINES_PER_REQUEST)
  if (parsed === undefined) return { _status: 400, code: 'invalid_count', error: '品目数が不正です' }
  const itemCount = parsed ?? 0

  // 発注の記録（orders / order_lines）を**完了と同じトランザクション**で確定する（User報告 2026-09-30）。
  // 以前は入力のたびの保存（POST /orders）だけに頼り、完了はセッションの状態しか書かなかった。
  // 保存が届かないまま完了すると「完了した発注」なのに記録が無い（本番で9件中8件）状態が残った。
  // order を持たない要求（旧版の端末）はこれまでどおりセッションだけを完了する。
  let orderWrite = null
  if (body?.order != null) {
    if (typeof body.order !== 'object' || Array.isArray(body.order)) {
      return { _status: 400, code: 'invalid_order', error: '発注の記録の形式が不正です' }
    }
    if (Array.isArray(body.order.lines) && body.order.lines.length > 0) {
      orderWrite = await _orderWrite(db, code, { ...body.order, sessionId }, now)
      if (orderWrite.error) return orderWrite.error
    }
  }

  const fingerprint = await _completionFingerprint({
    type: 'order', date: null, itemCount, totalValue: null,
    rows: orderWrite ? orderWrite.lines.map(l => ({ item: l.item, qty: l.qty, unit: l.unit, price: null, value: null })) : [],
  })

  const settled = await _settledCompletion(db, code, sessionId, fingerprint, {
    type: 'order', requireHistory: false,
  })
  if (settled) return settled

  const claimExists = completionClaimExists(code, sessionId, fingerprint)

  let results
  try {
    results = await batchWithLog(db, [
      db.prepare(`
        INSERT INTO session_completions
          (shop_code, session_id, fingerprint, type, taken_at, item_count, total_value, completed_at)
        SELECT ?, ?, ?, 'order', NULL, ?, NULL, ?
        WHERE EXISTS (
          SELECT 1 FROM sessions s
          WHERE s.id = ? AND s.shop_code = ? AND s.deleted_at IS NULL AND s.status <> 'completed'
        )
      `).bind(code, sessionId, fingerprint, itemCount, now, sessionId, code),
      db.prepare(`
        UPDATE sessions SET status = 'completed', ended_at = ?, item_count = ?
        WHERE id = ? AND shop_code = ? AND deleted_at IS NULL AND ${claimExists.sql}
      `).bind(now, itemCount, sessionId, code, ...claimExists.binds),
      // 失敗すれば batch ごと巻き戻る＝「完了したのに記録が無い」を作らない
      ...(orderWrite ? orderWrite.statements : []),
    ],
    // 記録帳: 発注の完了と中身の指紋（REC-001 段2）。claim が取れたときだけ
    _ledgerStmts(db, code, actor, [{ target: 'session', targetId: sessionId, action: 'complete',
      changes: { type: [null, 'order'], count: [null, itemCount], digest: [null, fingerprint] } }],
    { sql: `SELECT 1 WHERE ${claimExists.sql}`, binds: claimExists.binds }))
  } catch (e) {
    console.error('[storeHandler] order session complete failed:', code, sessionId, e?.message ?? e)
    return { _status: 503, code: 'complete_failed', retryable: true, error: '完了を保存できませんでした' }
  }

  if (results?.[0]?.meta?.changes !== 1) {
    const raced = await _settledCompletion(db, code, sessionId, fingerprint, {
      type: 'order', requireHistory: false,
    })
    if (raced) return raced
    return await _claimFailureReason(db, code, sessionId)
  }
  if (results?.[1]?.meta?.changes !== 1) {
    return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  }

  return {
    ok: true, sessionId, type: 'order', itemCount, snapshotSaved: false,
    orderSaved: !!orderWrite && results?.[2]?.meta?.changes === 1,
    orderId: orderWrite?.orderId ?? null,
  }
}

// ── 操作ログ（変更履歴・migration 0017）─────────────────────────────────────
//
// 「誰が・何を・いつ変えたか」の記録。参加者別の重複カウントと品目ごとの履歴の正本。
// 進行中の記録が1台の端末にも Durable Object の生存期間にも依存しないよう、D1 に持つ。
//
// 設計上の約束:
//   - `id` は端末/DO が発行する監査エントリID。PRIMARY KEY にして **再送しても重複しない**
//     （INSERT OR IGNORE）。端末は失敗時にそのまま送り直せる。
//   - `at` は端末時計。順序の根拠にはせず表示にだけ使う。並べ替えは at → id で安定させる。
//   - **記録の保存が棚卸そのものを止めてはならない。** 呼び出し側は失敗を握りつぶし、
//     端末のキューに残して後で送り直す。

function _auditRow(e, now) {
  const id   = text(e?.id, MAX_ID_LEN)
  const item = text(e?.ingredient ?? e?.item, MAX_INGREDIENT_LEN)
  const action = text(e?.action, 32)
  if (!id || !item || !action) return null
  const at = parseOptionalNumber(e?.at ?? e?.timestamp, { min: 0, max: MAX_ENTRY_AT_MS })
  return {
    id,
    item,
    itemId:   e?.itemId,   // 形を検めて使う（itemIdMapJson）
    action,
    delta:    parseOptionalNumber(e?.delta,    { min: -MAX_INVENTORY_QTY, max: MAX_INVENTORY_QTY }) ?? null,
    totalQty: parseOptionalNumber(e?.totalQty, { min: -MAX_INVENTORY_QTY, max: MAX_INVENTORY_QTY }) ?? null,
    unit:     text(e?.unit, MAX_UNIT_LEN),
    by:       text(e?.enteredBy, MAX_DEVICE_NAME_LEN),
    byId:     text(e?.enteredById, MAX_DEVICE_ID_LEN),
    at:       typeof at === 'number' ? at : (Date.parse(now) || 0),
  }
}

/**
 * 操作ログの行を INSERT OR IGNORE する文を作る（端末の送信と RoomDO の直接書き込みで共通）。
 * 複数行を1文へまとめる（D1の queries/invocation 対策・constants.js 参照）。同じ id の再送は黙って無視される（＝冪等）。
 * requireSession: その店のセッション行があるときだけ書く（RoomDO は持ち主の確認を別に読まないので SQL で絞る）。
 */
export function auditInsertStatements(db, code, sessionId, rows, now, { requireSession = false } = {}) {
  return chunk(rows, AUDIT_ROWS_PER_STATEMENT).map(group => {
    const ids = JSON.parse(itemIdMapJson(group, code))
    const binds = []
    for (const r of group) {
      binds.push(r.id, code, sessionId, r.item, ids[r.item] ?? null, r.action, r.delta, r.totalQty, r.unit, r.by, r.byId, r.at, now)
    }
    const cols = '(id, shop_code, session_id, item_name, item_id, action, delta, total_qty, unit, entered_by, entered_by_id, at, created_at)'
    if (!requireSession) {
      const values = group.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')
      return db.prepare(`INSERT OR IGNORE INTO session_audit ${cols} VALUES ${values}`).bind(...binds)
    }
    const values = group.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')
    return db.prepare(`
      INSERT OR IGNORE INTO session_audit ${cols}
      SELECT * FROM (VALUES ${values})
      WHERE EXISTS (SELECT 1 FROM sessions WHERE id = ? AND shop_code = ?)
    `).bind(...binds, sessionId, code)
  })
}

/** RoomDO の監査エントリ（_appendAudit の形）を行にする。不正なものは null */
export function auditRowFromEntry(e, now) { return _auditRow(e, now) }

// POST /store/:code/sessions/:id/audit  body: { entries: [...] }
export async function handleAuditAppend(db, code, sessionId, body = {}) {
  if (!sessionId) return { _status: 400, code: 'invalid_session', error: 'セッションIDがありません' }
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }

  const raw = Array.isArray(body.entries) ? body.entries : null
  if (!raw) return { _status: 400, code: 'invalid_entries', error: '変更履歴がありません' }
  if (raw.length > MAX_AUDIT_PER_REQUEST) {
    return { _status: 413, code: 'too_many_entries', error: '変更履歴が多すぎます', limit: MAX_AUDIT_PER_REQUEST }
  }

  const now = _now()
  const rows = []
  const seen = new Set()
  for (const e of raw) {
    const row = _auditRow(e, now)
    if (!row || seen.has(row.id)) continue   // 同じ要求の中の重複も落とす
    seen.add(row.id)
    rows.push(row)
  }
  if (rows.length === 0) return { ok: true, saved: 0 }

  // セッションの持ち主を確認する。他店舗のセッションへ記録を差し込ませない。
  const owner = await db.prepare('SELECT shop_code FROM sessions WHERE id = ?').bind(sessionId).first()
  if (!owner) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  if (owner.shop_code !== code) return { _status: 409, error: '保存できませんでした' }

  const stmts = auditInsertStatements(db, code, sessionId, rows, now)

  try {
    await db.batch(stmts)
  } catch (e) {
    // 記録の保存が棚卸を止めてはならないので、client 側は再送で回復する。
    // table が無い（0017 未適用）場合もここに来る。
    console.error('[storeHandler] audit append failed:', code, sessionId, e?.message ?? e)
    return { _status: 503, code: 'audit_append_failed', retryable: true, error: '変更履歴を保存できませんでした' }
  }
  return { ok: true, saved: rows.length }
}

// GET /store/:code/sessions/:id/audit
// 別端末から進行中・完了済みセッションの変更履歴を読む。
export async function handleAuditGet(db, code, sessionId) {
  if (!sessionId) return { _status: 400, code: 'invalid_session', error: 'セッションIDがありません' }
  try {
    const rows = await db.prepare(`
      SELECT id, item_name, action, delta, total_qty, unit, entered_by, entered_by_id, at, created_at
      FROM session_audit
      WHERE shop_code = ? AND session_id = ?
      ORDER BY at ASC, id ASC
      LIMIT ?
    `).bind(code, sessionId, MAX_SNAPSHOT_LOG_ENTRIES).all()
    return (rows.results ?? []).map(r => ({
      id:          r.id,
      ingredient:  r.item_name,
      action:      r.action,
      delta:       r.delta,
      totalQty:    r.total_qty,
      unit:        r.unit ?? '',
      enteredBy:   r.entered_by ?? '',
      enteredById: r.entered_by_id ?? '',
      timestamp:   r.at,
      createdAt:   r.created_at,   // 指紋（REC-004）の範囲を端末で絞るため
    }))
  } catch (e) {
    // 0017 未適用の環境では table が無い。履歴が読めないだけで画面は壊さない。
    console.error('[storeHandler] audit get failed:', code, sessionId, e?.message ?? e)
    return []
  }
}

// ── カレンダーのやること（migration 0020・User決定 2026-10-04）──────────────────
// 店で共有するTODO。消すときも行は残し deleted_at を立てる（他の端末へ「消した」を届けるため）。
// 端末どうしで同じ1件を変えたら、updated_at の新しい方を残す。
const TASK_BODY_MAX = 200
const _TASK_ID = /^[\w-]{1,64}$/
const _DATE = /^\d{4}-\d{2}-\d{2}$/
export const TASK_ASSIGN = ['anyone', 'all', 'person', 'none']
function _doneList(json) {
  try {
    const a = JSON.parse(json || '[]')
    return Array.isArray(a) ? a.filter(x => x && typeof x.id === 'string').map(x => ({ id: x.id, name: String(x.name ?? ''), at: x.at ?? null })) : []
  } catch (_) { return [] }
}
function _short(v, n) { return typeof v === 'string' ? v.trim().slice(0, n) : '' }
function _iso(v) { return typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null }

// GET /store/:code/tasks?sinceDays=N … N日前以降の日付のやること（消したものも含む）と、まだ終わっていない古いもの。
// 「いつか」（日付なし＝task_date ''）は、終わっていないものと N日以内に終えた・消したもの（2026-10-13）
// アプリが自動で作るやること（id 'auto_…'）を人が消した行は、いつまでも返す（消したら二度と作らない目印・2026-11-29）
export async function handleTasksGet(db, code, sinceDays, { admin = true } = {}) {
  const since = _sinceDate(sinceDays, 120)
  const rows = (await db.prepare(`
    SELECT id, task_date, body, created_by, created_by_id, created_at, done_at, done_by, done_by_id, deleted_at, updated_at,
      assign_mode, assignee_id, assignee_name, done_list_json, due_time, prev_done_at, prev_done_by_id, kind, ref_id, visibility,
      progress, wait_note, deadline, steps_json, last_note, last_note_by, last_note_at, note, end_time, category
    FROM tasks WHERE shop_code = ? AND (task_date >= ? OR (done_at IS NULL AND deleted_at IS NULL)
      OR (task_date = '' AND updated_at >= ?)
      OR (deleted_at IS NOT NULL AND id LIKE 'auto!_%' ESCAPE '!'))
      AND (visibility IS NULL OR ? = 1)
    ORDER BY task_date DESC LIMIT 2000
  `).bind(code, since, since, admin ? 1 : 0).all()).results ?? []   // 管理者だけのやることは管理者にだけ（2026-10-15）
  return rows.map(r => ({
    id: r.id, date: r.task_date, text: r.body,
    createdBy: r.created_by ?? '', createdById: r.created_by_id ?? '', createdAt: r.created_at,
    doneAt: r.done_at ?? null, doneBy: r.done_by ?? null, doneById: r.done_by_id ?? null,
    deletedAt: r.deleted_at ?? null, updatedAt: r.updated_at,
    // 担当（段 2-4）。NULL は「誰でも」
    assign: TASK_ASSIGN.includes(r.assign_mode) ? r.assign_mode : 'anyone',
    assigneeId: r.assignee_id ?? null, assigneeName: r.assignee_name ?? null,
    doneList: _doneList(r.done_list_json),
    dueTime: r.due_time ?? null,
    // 予定ボード（migration 0036）: 終わりの時刻と中身の種類
    endTime: r.end_time ?? null, category: TASK_CATEGORY.includes(r.category) ? r.category : null,
    // その日のうちに取り消した元の完了（同じ人が付け直したら元の時刻へ・2026-10-14）
    prevDoneAt: r.prev_done_at ?? null, prevDoneById: r.prev_done_by_id ?? null,
    // アプリが自動で作ったやること（'staff_join' ＝ 参加申請。人の手では完了・直す・消すができない）
    kind: r.kind ?? null, refId: r.ref_id ?? null,
    visibility: r.visibility === 'admins' ? 'admins' : null,
    // 進行中（migration 0031）: 日付は「次に見る日」
    progress: TASK_PROGRESS.includes(r.progress) ? r.progress : null,
    waitNote: r.wait_note ?? null, deadline: r.deadline ?? null, steps: _steps(r.steps_json), note: r.note ?? null,
    lastNote: r.last_note ? { body: r.last_note, by: r.last_note_by ?? '', at: r.last_note_at ?? null } : null,
  }))
}

export const TASK_PROGRESS = ['doing', 'waiting']
export const TASK_CATEGORY = ['prep', 'clean', 'order', 'event']   // 予定ボードの色（NULL＝やること・migration 0036）。event＝イベント（やることではない出来事・期間は deadline＝終わりの日・2026-11-11）
const STEPS_MAX = 20
/** 小さな手順 [{ id, text, done }] */
function _steps(v) {
  let a = v
  if (typeof v === 'string') { try { a = JSON.parse(v) } catch (_) { return [] } }
  if (!Array.isArray(a)) return []
  return a.filter(x => x && typeof x.id === 'string' && /^[\w-]{1,64}$/.test(x.id) && typeof x.text === 'string' && x.text.trim())
    .slice(0, STEPS_MAX).map(x => ({ id: x.id, text: x.text.trim().slice(0, 100), done: !!x.done }))
}

/**
 * POST /store/:code/tasks … 1件を作る・変える（完了・取り消し・削除も同じ経路）。
 * @returns {{ ok: true, created: boolean, task?: object } | { _status: number, error: string }}
 *   created = この要求で新しく作られた（通知を送る対象）
 */
export async function handleTaskUpsert(db, code, body = {}, keepPrev = null, { logFor = null } = {}) {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }
  const id = typeof body.id === 'string' ? body.id : ''
  const date = typeof body.date === 'string' ? body.date : null
  const text = _short(body.text, TASK_BODY_MAX)
  // 端末の時刻は未来すぎれば今（CLOCK-001。差分の送信ではルーターがサーバーの時刻を入れている）
  const updatedAt = clampClientIso(_iso(body.updatedAt) ?? _now())
  // 日付は YYYY-MM-DD か ''（いつか＝日付を決めていない・2026-10-13）
  if (!_TASK_ID.test(id) || !(date === '' || _DATE.test(date)) || !text) {
    return { _status: 400, code: 'invalid_task', error: 'やることの内容が正しくありません' }
  }
  const prev = await db.prepare('SELECT shop_code, updated_at FROM tasks WHERE id = ?').bind(id).first()
  if (prev && prev.shop_code !== code) return { _status: 404, error: '見つかりません' }   // 他店舗のIDは存在を漏らさない
  if (prev && prev.updated_at > updatedAt) return { ok: true, created: false, stale: true }   // こちらが古い（相手の変更を残す）
  const t = {
    id, date, text, updatedAt,
    createdBy: _short(body.createdBy, 40), createdById: _short(body.createdById, 64),
    createdAt: _iso(body.createdAt) ?? updatedAt,
    doneAt: _iso(body.doneAt), doneBy: body.doneAt ? _short(body.doneBy, 40) : null,
    doneById: body.doneAt ? (_short(body.doneById, 64) || null) : null,
    deletedAt: _iso(body.deletedAt),
    assign: TASK_ASSIGN.includes(body.assign) ? body.assign : 'anyone',
    // その日の時刻（TODO 本格化 A）。'HH:MM' 以外は時刻なし
    dueTime: typeof body.dueTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(body.dueTime) ? body.dueTime : null,
    // 'admins' ＝ オーナーと管理者だけに見せる（2026-10-15。付けられるのは管理者だけ・ルーターで確かめる）
    visibility: body.visibility === 'admins' ? 'admins' : null,
    // 進行中（migration 0031）
    progress: TASK_PROGRESS.includes(body.progress) ? body.progress : null,
    waitNote: _short(body.waitNote, 60) || null,
    deadline: typeof body.deadline === 'string' && _DATE.test(body.deadline) ? body.deadline : null,
    steps: _steps(body.steps),
    // 備考（migration 0033）
    note: _short(body.note, 500) || null,
    category: TASK_CATEGORY.includes(body.category) ? body.category : null,
  }
  // 終わりの時刻（migration 0036）: 始まり（dueTime）より後のときだけ
  t.endTime = t.dueTime && typeof body.endTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(body.endTime) && body.endTime > t.dueTime ? body.endTime : null
  t.assigneeId   = t.assign === 'person' ? (_short(body.assigneeId, 64) || null) : null
  t.assigneeName = t.assign === 'person' ? (_short(body.assigneeName, 40) || null) : null
  if (t.assign === 'person' && !t.assigneeId) return { _status: 400, code: 'invalid_task', error: '担当の人を選んでください' }
  // 「全員」の完了は印から決める（端末の送った完了の時刻は使わない）
  if (t.assign === 'all') { t.doneAt = null; t.doneBy = null; t.doneById = null }
  // 完了済みのまま別の変更（日付など）が来たら、完了した人は前のまま（変えた人で上書きしない）
  const upsert = db.prepare(`
    INSERT INTO tasks (id, shop_code, task_date, body, created_by, created_by_id, created_at, done_at, done_by, done_by_id, deleted_at, updated_at,
      assign_mode, assignee_id, assignee_name, due_time, visibility, progress, wait_note, deadline, steps_json, note, end_time, category)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      task_date = excluded.task_date, body = excluded.body, due_time = excluded.due_time, visibility = excluded.visibility,
      progress = excluded.progress, wait_note = excluded.wait_note, deadline = excluded.deadline, steps_json = excluded.steps_json, note = excluded.note,
      end_time = CASE WHEN ? = 1 THEN excluded.end_time ELSE tasks.end_time END,
      category = CASE WHEN ? = 1 THEN excluded.category ELSE tasks.category END,
      assign_mode = excluded.assign_mode, assignee_id = excluded.assignee_id, assignee_name = excluded.assignee_name,
      done_at = CASE WHEN excluded.assign_mode = 'all' THEN tasks.done_at ELSE excluded.done_at END,
      done_by    = CASE WHEN tasks.done_at IS NOT NULL AND excluded.done_at IS NOT NULL THEN tasks.done_by    ELSE excluded.done_by    END,
      done_by_id = CASE WHEN tasks.done_at IS NOT NULL AND excluded.done_at IS NOT NULL THEN tasks.done_by_id ELSE excluded.done_by_id END,
      deleted_at = excluded.deleted_at, updated_at = excluded.updated_at,
      prev_done_at    = CASE WHEN ? = 1 THEN ? ELSE tasks.prev_done_at END,
      prev_done_by_id = CASE WHEN ? = 1 THEN ? ELSE tasks.prev_done_by_id END
    WHERE tasks.shop_code = excluded.shop_code AND tasks.updated_at <= excluded.updated_at
  `).bind(t.id, code, t.date, t.text, t.createdBy, t.createdById, t.createdAt, t.doneAt, t.doneBy, t.doneById, t.deletedAt, t.updatedAt,
    t.assign, t.assigneeId, t.assigneeName, t.dueTime, t.visibility,
    t.progress, t.waitNote, t.deadline, t.steps.length ? JSON.stringify(t.steps) : null, t.note, t.endTime, t.category,
    // 終わりの時刻・種類を知らない古い端末（キーなし）は前の値を残す
    body.endTime !== undefined ? 1 : 0, body.category !== undefined ? 1 : 0,
    keepPrev ? 1 : 0, keepPrev?.prevDoneAt ?? null, keepPrev ? 1 : 0, keepPrev?.prevDoneById ?? null)
  // 変更の記録は本体と同じ batch（片方だけにならない・DATA-001）。本体が書かれたとき（その版の行がある）だけ足す
  const logs = logFor ? logFor(t, { sql: 'SELECT 1 FROM tasks WHERE id = ? AND shop_code = ? AND updated_at = ?', binds: [id, code, updatedAt] }) : []
  await batchWithLog(db, upsert, logs)
  if (keepPrev) { t.prevDoneAt = keepPrev.prevDoneAt; t.prevDoneById = keepPrev.prevDoneById }
  return { ok: true, created: !prev && !t.deletedAt, task: t }
}

/**
 * 「全員」のやることに自分の印を付ける・外す（段 2-4）。印は端末どうしで上書きし合わないよう、
 * サーバーで今の一覧へ足し引きする（読んだ一覧が変わっていたら読み直す）。
 * 承認済みのスタッフ全員の印がそろったら done_at を立てる（スタッフがいない店は誰か1人の印で完了）。
 * @param {{ id: string, name: string }} actor 印を付ける人（スタッフ ID か端末 ID）
 */
export async function handleTaskMark(db, code, id, actor, done, { admin = false, logFor = null } = {}) {
  if (!actor?.id) return { _status: 400, error: '誰の印か分かりません' }
  for (let i = 0; i < 4; i++) {
    const row = await db.prepare('SELECT assign_mode, done_list_json, deleted_at, visibility FROM tasks WHERE id = ? AND shop_code = ?').bind(id, code).first()
    if (!row || row.deleted_at || (row.visibility === 'admins' && !admin)) return { _status: 404, error: '見つかりません' }
    if (row.assign_mode !== 'all') return { ok: true, skipped: true }
    const now = _now()
    // 自分の印を外せるのは、付けた日のうちだけ（管理者はいつでも・User決定 2026-10-14）
    if (!done && !canUnmark({ doneList: _doneList(row.done_list_json) }, { id: actor.id, admin }, dayJst(now), dayJst)) {
      if (_doneList(row.done_list_json).some(x => x.id === actor.id)) {
        return { _status: 403, code: 'task_forbidden', error: '印を外せるのは、付けた日のうちだけです（それ以降は管理者）' }
      }
    }
    let list = _doneList(row.done_list_json).filter(x => x.id !== actor.id)
    if (done) list.push({ id: actor.id, name: _short(actor.name, 40), at: now })
    const staff = (await db.prepare("SELECT id FROM staff WHERE shop_code = ? AND status = 'active'").bind(code).all()).results ?? []
    const marked = new Set(list.map(x => x.id))
    const complete = staff.length ? staff.every(st => marked.has(st.id)) : list.length > 0
    const next = JSON.stringify(list)
    const write = db.prepare(`
      UPDATE tasks SET done_list_json = ?, done_at = ?, updated_at = ?
      WHERE id = ? AND shop_code = ? AND COALESCE(done_list_json, '') = ?
    `).bind(next, complete ? now : null, now, id, code, row.done_list_json ?? '')
    // 印の記録は同じ batch（DATA-001）。この印が書けたときだけ足す
    const logs = logFor ? logFor({ doneAt: complete ? now : null }, { sql: 'SELECT 1 FROM tasks WHERE id = ? AND shop_code = ? AND done_list_json = ? AND updated_at = ?', binds: [id, code, next, now] }) : []
    const [r] = await batchWithLog(db, write, logs)
    if (r?.meta?.changes === 1) return { ok: true, doneList: list, doneAt: complete ? now : null }
  }
  return { _status: 409, error: '同時に印が付きました。もう一度押してください' }
}

/**
 * 進行中のやることの経過（migration 0031）。足していくだけで直さない（証跡）。時刻と人はサーバーが刻む。
 * 書けるのは、そのやることが見える人なら誰でも（引き継ぎのため）。最後の経過はやることの行にも写す（カードにすぐ出す）
 */
export async function handleTaskNoteAdd(db, code, id, body = {}, who = {}, { admin = false, nowIso = _now() } = {}) {
  const text = _short(body.body, 300)
  if (!text) return { _status: 400, error: '経過を入れてください' }
  if (!who?.id) return { _status: 400, error: '誰の書き込みか分かりません' }
  const row = await db.prepare('SELECT deleted_at, visibility FROM tasks WHERE id = ? AND shop_code = ?').bind(id, code).first()
  if (!row || row.deleted_at || (row.visibility === 'admins' && !admin)) return { _status: 404, error: '見つかりません' }
  const noteId = 'n_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
  const by = _short(who.name, 40)
  await db.batch([
    db.prepare('INSERT INTO task_notes (id, shop_code, task_id, body, by_name, by_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(noteId, code, id, text, by, who.id, nowIso),
    db.prepare('UPDATE tasks SET last_note = ?, last_note_by = ?, last_note_at = ? WHERE id = ? AND shop_code = ?')
      .bind(text, by, nowIso, id, code),
  ])
  return { ok: true, note: { id: noteId, body: text, by, byId: who.id, at: nowIso } }
}

export async function handleTaskNotesGet(db, code, id, { admin = false } = {}) {
  const row = await db.prepare('SELECT deleted_at, visibility FROM tasks WHERE id = ? AND shop_code = ?').bind(id, code).first()
  if (!row || (row.visibility === 'admins' && !admin)) return { _status: 404, error: '見つかりません' }
  const rows = (await db.prepare('SELECT id, body, by_name, by_id, created_at FROM task_notes WHERE shop_code = ? AND task_id = ? ORDER BY created_at DESC LIMIT 200')
    .bind(code, id).all()).results ?? []
  return { ok: true, notes: rows.map(r => ({ id: r.id, body: r.body, by: r.by_name, byId: r.by_id, at: r.created_at })) }
}
