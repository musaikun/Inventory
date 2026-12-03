// 記録の封（REC-001・D-063・migration 0047）。
//
// 変更の記録（change_log）は追記だけの表。それでも、データベースを直接さわれる人（運営者）や事故なら書き換えられる。
// そこで毎時、店ごとに新しく増えた行をまとめて「前の封＋今回の行」の SHA-256 にし、封の表へ足す（ハッシュの鎖）。
// 店の端末は最新の封を覚え、次に開いたときに「前に覚えた封から今の封までつながっているか」を確かめる
// （app/src/composables/useLedgerCheck.js）。管理者の端末は、増えた行も読み直して封と合うかを計算する。
//
// 決まった形は ledgerHash.js（端末の app/src/services/ledgerHash.js と同じ中身）。
import { rowsHash, sealHash } from './ledgerHash.js'
export { rowsHash, sealHash }

const READ_ROWS = 5000   // 1回の定期処理で読む行（全店あわせて）

const _missing = e => /no such table:\s*(ledger_seals|ledger_cursor|change_log)/i.test(String(e?.message ?? e))

/**
 * 毎時: 前回の続きから change_log を読み、店ごとに封を1つ足す。読んだところまで印を進める。
 * 同じ範囲を2回封しても同じ値になる（INSERT OR IGNORE）。
 * @returns {Promise<{ sealed: number, rows: number }>}
 */
export async function sealLedgers(db, { readRows = READ_ROWS, now = new Date().toISOString() } = {}) {
  let through
  try {
    through = Number((await db.prepare('SELECT through FROM ledger_cursor WHERE id = 1').first())?.through ?? 0)
  } catch (e) { if (_missing(e)) return { sealed: 0, rows: 0 }; throw e }
  const r = await db.prepare(`SELECT seq, shop_code, at, actor_id, actor_name, target, target_id, action, changes_json
    FROM change_log WHERE seq > ? ORDER BY seq LIMIT ?`).bind(through, readRows).all()
  const list = r?.results ?? []
  if (!list.length) return { sealed: 0, rows: 0 }
  const byShop = new Map()
  for (const row of list) {
    if (!byShop.has(row.shop_code)) byShop.set(row.shop_code, [])
    byShop.get(row.shop_code).push(row)
  }
  const stmts = []
  for (const [code, rows] of byShop) {
    const last = await db.prepare('SELECT n, upto_seq, hash FROM ledger_seals WHERE shop_code = ? ORDER BY n DESC LIMIT 1').bind(code).first()
    // この店の前の封より後の行だけ（前の実行が途中で止まっても、封の中身が重ならない）
    const fresh = rows.filter(x => x.seq > Number(last?.upto_seq ?? 0))
    if (!fresh.length) continue
    const n = Number(last?.n ?? 0) + 1
    const prev = last?.hash ?? ''
    const upto = fresh[fresh.length - 1].seq
    const rh = await rowsHash(fresh)
    const h = await sealHash(prev, n, upto, rh)
    stmts.push(db.prepare(`INSERT OR IGNORE INTO ledger_seals (shop_code, n, from_seq, upto_seq, rows, rows_hash, prev_hash, hash, at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM stores WHERE shop_code = ? AND deletion_pending_at IS NULL AND deleted_at IS NULL)`)
      .bind(code, n, Number(last?.upto_seq ?? 0), upto, fresh.length, rh, prev, h, now, code))
  }
  const end = list[list.length - 1].seq
  stmts.push(db.prepare(`INSERT INTO ledger_cursor (id, through) VALUES (1, ?)
    ON CONFLICT (id) DO UPDATE SET through = MAX(through, excluded.through)`).bind(end))
  await db.batch(stmts)
  return { sealed: stmts.length - 1, rows: list.length }
}

/**
 * GET /store/:code/ledger?from=n … n 番目からの封（古い順・200まで）。from を省くと最新の1つ。
 * 封そのものには記録の中身が無いので、店の人なら誰でも読める。
 */
export async function handleLedgerGet(db, code, q) {
  try {
    const from = Number(q.from)
    if (Number.isInteger(from) && from >= 1) {
      const r = await db.prepare(`SELECT n, from_seq, upto_seq, rows, rows_hash, prev_hash, hash, at FROM ledger_seals
        WHERE shop_code = ? AND n >= ? ORDER BY n LIMIT 200`).bind(code, from).all()
      return { seals: r?.results ?? [] }
    }
    const last = await db.prepare(`SELECT n, from_seq, upto_seq, rows, rows_hash, prev_hash, hash, at FROM ledger_seals
      WHERE shop_code = ? ORDER BY n DESC LIMIT 1`).bind(code).first()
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
export async function handleLedgerRows(db, code, n) {
  const seal = await db.prepare('SELECT from_seq, upto_seq FROM ledger_seals WHERE shop_code = ? AND n = ?').bind(code, n).first()
  if (!seal) return { _status: 404, error: '封がありません' }
  const r = await db.prepare(`SELECT seq, shop_code, at, actor_id, actor_name, target, target_id, action, changes_json FROM change_log
    WHERE shop_code = ? AND seq > ? AND seq <= ? ORDER BY seq`).bind(code, seal.from_seq, seal.upto_seq).all()
  return { rows: r?.results ?? [] }
}
