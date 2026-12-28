// 品目の設定の置き場所（CAP-001 段2・data-model-design.md §3①・migration 0046）。
//
// 設定はこれまで店ごとの JSON 1つ（store_configs.config_json）だった。品目が増えるほど1行が太り、
// D1 の1行の上限（2MB）に近づく。品目ごとの表（単位・単価・振り分け・ID…・品目名が鍵）と
// 品目ごとのまとまり（items・ID が鍵）を、品目ごとの行（store_config_items）へ分けて置く。
// 画面・API へは今と同じ形に組み立てて返す（端末は変えない）。
//
// 切り替えは Worker の変数 CONFIG_SPLIT:
//   off  … 塊だけ（行は触らない）
//   dual … 塊に全部を残したまま、行も同じ内容に保つ（既定。古い Worker へ戻せる）
//   on   … 塊からは品目ごとの表を外し、行が正（items_split = 1）
// どのモードでも items_split = 1 の店は行から組み立てて読む。毎時の定期処理が、モードに合わせて店を少しずつ移す・戻す。
// 設定の読み書きはこのモジュールを通す（storeHandler・itemIdBackfill・共有結果）。

import type { StoreConfigItemRow, StoreConfigRow } from './d1Rows.js'
import { getField } from './unknownField.js'

/** 品目名が鍵の表（その品目の値を、品目ごとの行 kind 'n' にまとめる） */
export const NAME_MAPS: readonly string[] = [
  'units', 'prices', 'categories', 'codes', 'prevMonths', 'lotSizes', 'packs', 'images',
  'reorderPoints', 'replenishTargets', 'itemAdded', 'hiddenAt',
  'tagsA', 'tagsB', 'tagsR', 'tagsArchiveA', 'tagsArchiveB', 'tagsArchiveR', 'itemIds',
]
/** 品目の ID が鍵の表（kind 'i'） */
export const ID_MAPS: readonly string[] = ['items']
const KIND_NAME = 'n', KIND_ID = 'i'
/** 設定の物（配列でない）。中身は確かめる前 */
type ConfigMap = Record<string, unknown>
const _isMap = (v: unknown): v is ConfigMap => !!v && typeof v === 'object' && !Array.isArray(v)
// 品目名が "__proto__" でも、ふつうの鍵として持つ
const _put = (obj: object, k: string, v: unknown): object => Object.defineProperty(obj, k, { value: v, enumerable: true, writable: true, configurable: true })

export type ConfigSplitMode = 'off' | 'dual' | 'on'
let _mode: ConfigSplitMode = 'dual'
export function setConfigSplitMode(v: unknown): void { _mode = v === 'off' || v === 'on' ? v : 'dual' }
export function configSplitMode(): ConfigSplitMode { return _mode }

/** 品目ごとの行（読んだ形。joinConfig が受ける） */
export type ConfigItemRead = Pick<StoreConfigItemRow, 'kind' | 'item_key' | 'data_json'>
/** 品目ごとの行（書く形。splitConfig が作る） */
export interface ConfigItemPlan {
  kind: string
  key: string
  json: string
}

/**
 * 設定 → 塊（品目ごとの表は空の {} だけ残す）と品目ごとの行。
 * 表が表でない値（壊れた値など）はそのまま塊に残す（失わない）。
 */
export function splitConfig(cfg: unknown): { rest: ConfigMap, rows: Map<string, ConfigItemPlan> } {
  const rest: ConfigMap = {}
  const byName = new Map<string, ConfigMap>(), byId = new Map<string, unknown>()
  for (const [k, v] of Object.entries(_isMap(cfg) ? cfg : {})) {
    if (NAME_MAPS.includes(k) && _isMap(v)) {
      _put(rest, k, {})
      for (const [name, val] of Object.entries(v)) {
        if (val === undefined) continue
        let e = byName.get(name)
        if (!e) byName.set(name, e = {})
        e[k] = val
      }
    } else if (ID_MAPS.includes(k) && _isMap(v)) {
      _put(rest, k, {})
      for (const [id, val] of Object.entries(v)) if (val !== undefined) byId.set(id, val)
    } else {
      _put(rest, k, v)
    }
  }
  const rows = new Map<string, ConfigItemPlan>()
  for (const [key, e] of byName) rows.set(`${KIND_NAME}\u0000${key}`, { kind: KIND_NAME, key, json: JSON.stringify(e) })
  for (const [key, v] of byId) rows.set(`${KIND_ID}\u0000${key}`, { kind: KIND_ID, key, json: JSON.stringify(v) })
  return { rest, rows }
}

/** 塊と品目ごとの行 → 設定（splitConfig の逆） */
export function joinConfig(rest: unknown, rows: Iterable<ConfigItemRead> | null | undefined): ConfigMap {
  const cfg: ConfigMap = {}
  for (const [k, v] of Object.entries(_isMap(rest) ? rest : {})) {
    _put(cfg, k, (NAME_MAPS.includes(k) || ID_MAPS.includes(k)) && _isMap(v) ? { ...v } : v)
  }
  for (const r of rows ?? []) {
    let data: unknown
    try { data = JSON.parse(r.data_json) } catch { continue }
    if (r.kind === KIND_NAME && _isMap(data)) {
      for (const [k, v] of Object.entries(data)) {
        const table = cfg[k]
        if (NAME_MAPS.includes(k) && _isMap(table)) _put(table, r.item_key, v)
      }
    } else if (r.kind === KIND_ID && _isMap(cfg.items)) {
      _put(cfg.items, r.item_key, data)
    }
  }
  return cfg
}

const _missingSchema = (e: unknown): boolean => /no such (table|column)|items_split|store_config_items/i.test(String(getField(e, 'message') ?? e))

// batch は文ごとに行の形が違うので、型の引数で1つに決められない。品目ごとの行は列の型を確かめて受ける
// （表の列は NOT NULL の TEXT なので、D1 の行はいつも通る）
const _isItemRead = (r: unknown): r is ConfigItemRead =>
  typeof getField(r, 'kind') === 'string' && typeof getField(r, 'item_key') === 'string' && typeof getField(r, 'data_json') === 'string'

/** readConfig の結果。rows は forWrite のときの今ある行（kind と鍵 → data_json） */
export interface ConfigRead {
  config: unknown
  version: number
  split: boolean
  schema: boolean
  rows: Map<string, string> | null
}

/**
 * 設定を読む。items_split = 1 の店は行から組み立てる。
 * forWrite のときは、塊の店でも今ある行を一緒に返す（書くときに差分だけ直すため）。
 * 塊と行は1つの batch で読む（同じ時点の値）。0046 の前の D1 では塊だけを読む（schema: false）。
 */
export async function readConfig(db: D1Database, code: string, { forWrite = false }: { forWrite?: boolean } = {}): Promise<ConfigRead> {
  try {
    const rowsSql = forWrite
      ? 'SELECT kind, item_key, data_json FROM store_config_items WHERE shop_code = ? ORDER BY rowid'
      : `SELECT kind, item_key, data_json FROM store_config_items WHERE shop_code = ?
           AND EXISTS (SELECT 1 FROM store_configs WHERE shop_code = ? AND items_split = 1) ORDER BY rowid`
    const [a, b] = await db.batch([
      db.prepare('SELECT config_json, version, items_split FROM store_configs WHERE shop_code = ?').bind(code),
      forWrite ? db.prepare(rowsSql).bind(code) : db.prepare(rowsSql).bind(code, code),
    ])
    // 塊の行は列を getField で読む（JSON.parse も文字にしてから読むので String() を通しても同じ）
    const row: unknown = a?.results?.[0] ?? null
    const items = (b?.results ?? []).filter(_isItemRead)
    const rows = new Map(items.map(r => [`${r.kind}\u0000${r.item_key}`, r.data_json]))
    if (!row) return { config: null, version: 0, split: false, schema: true, rows }
    const split = Number(getField(row, 'items_split')) === 1
    const blob: unknown = JSON.parse(String(getField(row, 'config_json')))
    return { config: split ? joinConfig(blob, items) : blob, version: Number(getField(row, 'version')) || 0, split, schema: true, rows }
  } catch (e) {
    if (!_missingSchema(e) && !/batch/i.test(String(getField(e, 'message') ?? e))) throw e
  }
  return _readConfigLegacy(db, code)
}

/** 0046 の前（行の表・列が無い）の D1 では塊だけを読む */
async function _readConfigLegacy(db: D1Database, code: string): Promise<ConfigRead> {
  let row: Pick<StoreConfigRow, 'config_json'> & Partial<Pick<StoreConfigRow, 'version'>> | null
  try { row = await db.prepare('SELECT config_json, version FROM store_configs WHERE shop_code = ?').bind(code).first<Pick<StoreConfigRow, 'config_json' | 'version'>>() }
  catch { row = await db.prepare('SELECT config_json FROM store_configs WHERE shop_code = ?').bind(code).first<Pick<StoreConfigRow, 'config_json'>>() }
  return { config: row ? JSON.parse(row.config_json) : null, version: Number(row?.version) || 0, split: false, schema: false, rows: null }
}

const _utf8 = new TextEncoder()
const CHUNK_BYTES = 900_000   // 1つの bound 値は D1 で 2MB まで。余裕を残す

function _chunks<T>(list: readonly T[]): T[][] {
  const out: T[][] = []
  let cur: T[] = [], size = 2
  for (const x of list) {
    const s = JSON.stringify(x)
    const n = _utf8.encode(s).length + 1
    if (cur.length && size + n > CHUNK_BYTES) { out.push(cur); cur = []; size = 2 }
    cur.push(x); size += n
  }
  if (cur.length) out.push(cur)
  return out
}

/**
 * 設定を書くための塊の中身と、行を合わせる文。
 * 行の文は guard（この保存の版が書けたこと）を満たすときだけ効く。塊の文と同じ batch に入れる。
 * next は書く設定（組み立てた形）、current は readConfig(forWrite) の結果
 */
export function configWritePlan(
  db: D1Database, code: string, next: unknown, current: Pick<ConfigRead, 'schema' | 'rows'> | null | undefined,
  guard: { sql: string, binds: readonly unknown[] },
): { json: string, split: 0 | 1, stmts: D1PreparedStatement[] } {
  const mode = current?.schema ? _mode : 'off'
  if (mode === 'off') return { json: JSON.stringify(next), split: 0, stmts: [] }
  const { rest, rows } = splitConfig(next)
  const have = current?.rows ?? new Map<string, string>()
  const upserts: [string, string, string][] = [], removes: [string, string][] = []
  for (const [id, r] of rows) if (have.get(id) !== r.json) upserts.push([r.kind, r.key, r.json])
  for (const id of have.keys()) if (!rows.has(id)) { const i = id.indexOf('\u0000'); removes.push([id.slice(0, i), id.slice(i + 1)]) }
  const stmts: D1PreparedStatement[] = []
  for (const part of _chunks(upserts)) {
    stmts.push(db.prepare(`
      INSERT INTO store_config_items (shop_code, kind, item_key, data_json)
      SELECT ?, json_extract(j.value, '$[0]'), json_extract(j.value, '$[1]'), json_extract(j.value, '$[2]')
      FROM json_each(?) j WHERE EXISTS (${guard.sql})
      ON CONFLICT (shop_code, kind, item_key) DO UPDATE SET data_json = excluded.data_json
    `).bind(code, JSON.stringify(part), ...guard.binds))
  }
  for (const part of _chunks(removes)) {
    stmts.push(db.prepare(`
      DELETE FROM store_config_items WHERE shop_code = ? AND EXISTS (${guard.sql})
        AND EXISTS (SELECT 1 FROM json_each(?) j
                    WHERE json_extract(j.value, '$[0]') = store_config_items.kind
                      AND json_extract(j.value, '$[1]') = store_config_items.item_key)
    `).bind(code, ...guard.binds, JSON.stringify(part)))
  }
  return mode === 'on'
    ? { json: JSON.stringify(rest), split: 1, stmts }
    : { json: JSON.stringify(next), split: 0, stmts }
}
