// 記録の封（REC-001・D-063・migration 0047）。
//
// 変更の記録（change_log）は追記だけの表。それでも、データベースを直接さわれる人（運営者）や事故なら書き換えられる。
// そこで毎時、店ごとに新しく増えた行をまとめて「前の封＋今回の行」の SHA-256 にし、封の表へ足す（ハッシュの鎖）。
// 店の端末は最新の封を覚え、次に開いたときに「前に覚えた封から今の封までつながっているか」を確かめる
// （app/src/composables/useLedgerCheck.js）。管理者の端末は、増えた行も読み直して封と合うかを計算する。
//
// 決まった形は shared/ledgerHash.ts（端末も同じファイルを読む）。
import { rowsHash, sealHash } from '../../shared/ledgerHash.js'
import type { ChangeLogRow, LedgerSealRow } from './d1Rows.js'
import { getField } from './unknownField.js'
export { rowsHash, sealHash }

/** 封の応答に出す列（店の行を除く） */
type SealView = Omit<LedgerSealRow, 'shop_code'>

const READ_ROWS = 5000   // 1回の定期処理で読む行（全店あわせて）

const _missing = (e: unknown): boolean => /no such table:\s*(ledger_seals|ledger_cursor|change_log)/i.test(String(getField(e, 'message') ?? e))

/** 1つの店の封を足す文（前の封より後の行が無ければ null） */
async function _shopSeal(db: D1Database, code: string, rows: ChangeLogRow[], now: string): Promise<D1PreparedStatement | null> {
  const last = await db.prepare('SELECT n, upto_seq, hash FROM ledger_seals WHERE shop_code = ? ORDER BY n DESC LIMIT 1').bind(code)
    .first<Pick<LedgerSealRow, 'n' | 'upto_seq' | 'hash'>>()
  // この店の前の封より後の行だけ（前の実行が途中で止まっても、封の中身が重ならない）
  const fresh = rows.filter(x => x.seq > Number(last?.upto_seq ?? 0))
  if (!fresh.length) return null
  const n = Number(last?.n ?? 0) + 1
  const prev = last?.hash ?? ''
  const upto = fresh[fresh.length - 1]!.seq
  const rh = await rowsHash(fresh)
  const h = await sealHash(prev, n, upto, rh)
  return db.prepare(`INSERT OR IGNORE INTO ledger_seals (shop_code, n, from_seq, upto_seq, rows, rows_hash, prev_hash, hash, at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM stores WHERE shop_code = ? AND deletion_pending_at IS NULL AND deleted_at IS NULL)`)
    .bind(code, n, Number(last?.upto_seq ?? 0), upto, fresh.length, rh, prev, h, now, code)
}

/**
 * 毎時: 前回の続きから change_log を読み、店ごとに封を1つ足す。読んだところまで印を進める。
 * 同じ範囲を2回封しても同じ値になる（INSERT OR IGNORE）。
 */
export async function sealLedgers(
  db: D1Database, { readRows = READ_ROWS, now = new Date().toISOString() }: { readRows?: number, now?: string } = {},
): Promise<{ sealed: number, rows: number }> {
  let through: number
  try {
    through = Number((await db.prepare('SELECT through FROM ledger_cursor WHERE id = 1').first<{ through: number }>())?.through ?? 0)
  } catch (e) { if (_missing(e)) return { sealed: 0, rows: 0 }; throw e }
  const r = await db.prepare(`SELECT seq, shop_code, at, actor_id, actor_name, target, target_id, action, changes_json
    FROM change_log WHERE seq > ? ORDER BY seq LIMIT ?`).bind(through, readRows).all<ChangeLogRow>()
  const list = r?.results ?? []
  if (!list.length) return { sealed: 0, rows: 0 }
  const byShop = new Map<string, ChangeLogRow[]>()
  for (const row of list) {
    let shopRows = byShop.get(row.shop_code)
    if (!shopRows) { shopRows = []; byShop.set(row.shop_code, shopRows) }
    shopRows.push(row)
  }
  const stmts: D1PreparedStatement[] = []
  for (const [code, rows] of byShop) {
    const st = await _shopSeal(db, code, rows, now)
    if (st) stmts.push(st)
  }
  const end = list[list.length - 1]!.seq
  stmts.push(db.prepare(`INSERT INTO ledger_cursor (id, through) VALUES (1, ?)
    ON CONFLICT (id) DO UPDATE SET through = MAX(through, excluded.through)`).bind(end))
  await db.batch(stmts)
  return { sealed: stmts.length - 1, rows: list.length }
}

/**
 * GET /store/:code/ledger?from=n … n 番目からの封（古い順・200まで）。from を省くと最新の1つ。
 * 封そのものには記録の中身が無いので、店の人なら誰でも読める。
 */
export async function handleLedgerGet(db: D1Database, code: string, q: Readonly<Record<string, string>>): Promise<{ seals: SealView[] }> {
  try {
    const from = Number(q.from)
    if (Number.isInteger(from) && from >= 1) {
      const r = await db.prepare(`SELECT n, from_seq, upto_seq, rows, rows_hash, prev_hash, hash, at FROM ledger_seals
        WHERE shop_code = ? AND n >= ? ORDER BY n LIMIT 200`).bind(code, from).all<SealView>()
      return { seals: r?.results ?? [] }
    }
    const last = await db.prepare(`SELECT n, from_seq, upto_seq, rows, rows_hash, prev_hash, hash, at FROM ledger_seals
      WHERE shop_code = ? ORDER BY n DESC LIMIT 1`).bind(code).first<SealView>()
    return { seals: last ? [last] : [] }
  } catch (e) {
    if (_missing(e)) return { seals: [] }
    throw e
  }
}

/**
 * GET /store/:code/ledger/:n/rows … その封に入った行をそのままの形で（端末で封と合うかを計算するため）。
 * 中身にスタッフ・単価の前後を含むので、管理者（とオーナー）だけ。
 */
export async function handleLedgerRows(
  db: D1Database, code: string, n: number,
): Promise<{ rows: ChangeLogRow[] } | { _status: number, error: string }> {
  const seal = await db.prepare('SELECT from_seq, upto_seq FROM ledger_seals WHERE shop_code = ? AND n = ?').bind(code, n)
    .first<Pick<LedgerSealRow, 'from_seq' | 'upto_seq'>>()
  if (!seal) return { _status: 404, error: '封がありません' }
  const r = await db.prepare(`SELECT seq, shop_code, at, actor_id, actor_name, target, target_id, action, changes_json FROM change_log
    WHERE shop_code = ? AND seq > ? AND seq <= ? ORDER BY seq`).bind(code, seal.from_seq, seal.upto_seq).all<ChangeLogRow>()
  return { rows: r?.results ?? [] }
}
