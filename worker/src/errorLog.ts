// エラーの記録（OBS-001・migration 0043）。端末とサーバーのエラーを自前の D1 に集める（外部サービスには送らない）。
// 記録の失敗で本体を止めない。中身は伏せてから残す（トークン・メール・長い数字・URL の ? 以降・店舗コード）。
import { _now } from './workerUtils.js'
import { utcDateKey } from '../../shared/dateKey.js'

export const ERROR_KEEP_DAYS = 30
export const MAX_ERRORS_PER_REQUEST = 10
const KINDS = new Set(['error', 'rejection', 'vue', 'api', 'worker', 'ledger'])   // ledger: 記録の封が合わない（REC-001）
const _cut = (v: unknown, n: number): string => (typeof v === 'string' ? v.slice(0, n) : '')

/** 残す1件（normalizeErrors で形にしたもの） */
export interface ClientError {
  source: string
  kind: string
  message: string
  stack: string | null
  path: string | null
  version: string | null
}

/** 届いた1件の項目。物でなければ無い（文字・数の上の message などは無いので、x?.message と同じ） */
const _field = (x: unknown, k: string): unknown => (typeof x === 'object' && x !== null ? Reflect.get(x, k) : undefined)

/** 伏せる: トークン（長い16進・英数）・メール・6桁以上の数・URL の問い合わせ・/store/<code>/ の店舗コード */
export function scrub(s: unknown): string {
  if (typeof s !== 'string') return ''
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/\b(Bearer\s+)?[A-Za-z0-9_-]{32,}\b/g, '<token>')
    .replace(/\b\d{6,}\b/g, '<num>')
    .replace(/(\/store\/)[A-Z0-9]{4,12}(?=\/|\b)/g, '$1:code')
    .replace(/\?[^\s)'"]*/g, '')
}

async function _hash(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(buf)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('')
}

/** 同じエラーの印: 種類・文面（数字は # に）・呼び出しの跡の最初の行 */
export async function fingerprint(e: ClientError): Promise<string> {
  const msg = e.message.replace(/\d+/g, '#')
  const top = (e.stack ?? '').split('\n').map(x => x.trim()).find(x => x && !x.startsWith(e.message.slice(0, 20))) ?? ''
  return _hash(`${e.source}|${e.kind}|${msg}|${top.replace(/:\d+:\d+\)?$/, '')}`)
}

/** 受け取ったエラーを形にする（不正なものは落とす） */
export function normalizeErrors(list: unknown, source: string = 'app'): ClientError[] {
  const items: readonly unknown[] = Array.isArray(list) ? list : []
  return items.slice(0, MAX_ERRORS_PER_REQUEST).map((x): ClientError | null => {
    const message = scrub(_cut(_field(x, 'message'), 500)).trim()
    if (!message) return null
    const kind = _field(x, 'kind')
    return {
      source, kind: typeof kind === 'string' && KINDS.has(kind) ? kind : 'error', message,
      stack: scrub(_cut(_field(x, 'stack'), 2000)) || null,
      path: scrub(_cut(_field(x, 'path'), 200)) || null,
      version: _cut(_field(x, 'version'), 40) || null,
    }
  }).filter((e): e is ClientError => e !== null)
}

/** 残すときの添え（店舗コードと端末の User-Agent） */
export interface ErrorMeta {
  shopCode?: string | null
  ua?: string
}

/** 残す。同じ日・同じ印は1行にまとめて回数を進める */
export async function recordErrors(db: D1Database, errors: readonly ClientError[], meta: ErrorMeta = {}, nowIso: string = _now()): Promise<number> {
  if (!errors.length) return 0
  const day = nowIso.slice(0, 10)
  const ua = _cut(meta.ua ?? '', 200) || null
  const stmts = []
  for (const e of errors) {
    stmts.push(db.prepare(`INSERT INTO client_errors (day, fingerprint, source, kind, message, stack, path, app_version, ua, shop_code, count, first_at, last_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(day, fingerprint) DO UPDATE SET count = client_errors.count + 1, last_at = excluded.last_at,
        app_version = COALESCE(excluded.app_version, client_errors.app_version)`)
      .bind(day, await fingerprint(e), e.source, e.kind, e.message, e.stack, e.path, e.version, ua, meta.shopCode ?? null, nowIso, nowIso))
  }
  await db.batch(stmts)
  return stmts.length
}

/** 失敗しても投げない版（サーバー自身のエラーを残すときなど） */
export async function safeRecordErrors(db: D1Database, errors: readonly ClientError[], meta?: ErrorMeta): Promise<number> {
  try { return await recordErrors(db, errors, meta) } catch (e) { console.warn('[errors] skipped:', _field(e, 'message') ?? e); return 0 }
}

/** 古い記録を消す（日次 cron） */
export async function cleanupErrors(db: D1Database, now: Date = new Date()): Promise<void> {
  const cutoff = utcDateKey(now.getTime() - ERROR_KEEP_DAYS * 86_400_000)
  await db.prepare('DELETE FROM client_errors WHERE day < ?').bind(cutoff).run()
}
