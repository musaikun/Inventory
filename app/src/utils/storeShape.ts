// 店舗データの API の応答のうち、useStore が自分で読むところの形（TS-001 段階3・App の API の応答）。
// 応答の本文はサーバーが決める形で、古い版の Worker や途中のエラーページのこともあるので unknown で受け、ここで絞る。
// useStore がそのまま画面へ渡す応答（在庫・履歴・やること など）の形は、受け取る画面が TS になるときに付ける。

/** 中身のある object か */
function _isObject(v: unknown): v is object {
  return typeof v === 'object' && v !== null
}

/** 店舗の情報（GET /store/:code）。shopCode は確かめる前の値（isValidShopCode で確かめる） */
export interface StoreInfo {
  shopCode: unknown
  activeRoom: unknown
}

/** GET /store/:code の応答を読む。object でなければ両方 undefined */
export function readStoreInfo(body: unknown): StoreInfo {
  if (!_isObject(body)) return { shopCode: undefined, activeRoom: undefined }
  return {
    shopCode: 'shopCode' in body ? body.shopCode : undefined,
    activeRoom: 'activeRoom' in body ? body.activeRoom : undefined,
  }
}

/** 記録の書き出しの1回分（GET /store/:code/export）。next が空なら終わり */
export interface ExportPage {
  rows: unknown[]
  next: string
}

/** 書き出しの1回分を読む。rows が配列でなければ null（読めない） */
export function readExportPage(body: unknown): ExportPage | null {
  if (!_isObject(body) || !('rows' in body) || !Array.isArray(body.rows)) return null
  const rows: unknown[] = body.rows
  const next = 'next' in body ? body.next : undefined
  return { rows, next: typeof next === 'string' ? next : '' }
}

/** GET /store/:code/ledger の最新の封（seals の先頭）。無ければ null */
export function readLatestSeal(body: unknown): unknown {
  if (!_isObject(body) || !('seals' in body) || !Array.isArray(body.seals)) return null
  const first: unknown = body.seals[0]
  return first ?? null
}

/** 設定の差分を保存した応答（PUT /store/:code/config）。config は他の人の変更を重ねたサーバーの設定（_version を除く） */
export interface ConfigSaveResult {
  config: Record<string, unknown> | null
  version: unknown
}

/** 設定の差分を保存した応答を読む。config が object でなければ null（版だけ返す古い形） */
export function readConfigSaveResult(body: unknown): ConfigSaveResult {
  if (!_isObject(body)) return { config: null, version: undefined }
  const version = 'version' in body ? body.version : undefined
  const raw = 'config' in body ? body.config : undefined
  if (!_isObject(raw)) return { config: null, version }
  const config: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw)) if (k !== '_version') config[k] = v
  return { config, version }
}
