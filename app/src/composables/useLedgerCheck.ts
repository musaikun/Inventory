/**
 * 記録の封を確かめる（REC-001・D-063）。アプリを開いたときに裏で1回。合っていれば何も出さない。
 *
 * - 端末は、前に確かめた最新の封（番号と hash）を覚えている（店ごと・localStorage）。
 * - 開いたら、その封から今の封までをサーバーから読み、hash のつながりを計算し直す（サーバーの答えを信じない）。
 *   覚えた封が変わっていた・消えていた・つながらない ＝ 記録が書き換えられた可能性。
 * - 管理者とオーナーの端末は、新しく増えた封の中身（記録の行）も読み直して、封と合うかを計算する（1回に MAX_ROW_CHECKS まで）。
 * - 合わなければ一度だけ知らせ、運営者へエラーとして報告する。その後は今の封を覚え直す（同じ知らせを毎回出さない）。
 * - そのとき、完了した棚卸の操作ログの指紋（action 'seal'・REC-004）があれば、その棚卸の操作ログを読んで指紋を計算し直す
 *   （1回に MAX_AUDIT_CHECKS まで）。操作ログを直接書き換えた・消した ＝ 合わない。
 * - 抜き取り検査（REC-005）: 管理者とオーナーの端末は、開くたびに前に確かめた古い封を SPOT_CHECKS 個だけ無作為に選び、
 *   その封から覚えた封までのつながりと、中身（記録の行・操作ログの指紋）を計算し直す。一度確かめた古い記録を
 *   あとから書き換えても、いつか見つかる。
 * 決まった形は shared/ledgerHash.js・shared/auditDigest.js（サーバーも同じファイルを読む）。
 */
import { apiFetch } from '../utils/api.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { rowsHash, sealHash, type LedgerRow } from '../../../shared/ledgerHash.js'
import { auditDigest, type AuditDigestRow } from '../../../shared/auditDigest.js'
import { reportError } from '../utils/errorReport.js'
import { askConfirm } from './askConfirm.js'
import { isRecord } from './configShape.js'

type Api = (path: string) => Promise<unknown>
/** 記録の封（ledger_seals）のうち、確かめるのに使う列 */
interface Seal { n: number, prev_hash: string, upto_seq: number, rows_hash: string, hash: string }
type LedgerResult = { ok: boolean, reason?: string, n?: number, checked?: number }

// サーバーの答えは信じない: 型の違う値も、そのまま計算に入れて合わないことで見つける（文字にした形は前と同じ）
function _seal(v: unknown): Seal {
  const s = isRecord(v) ? v : {}
  return { n: Number(s.n), prev_hash: String(s.prev_hash), upto_seq: Number(s.upto_seq), rows_hash: String(s.rows_hash), hash: String(s.hash) }
}
const _seals = (r: unknown): Seal[] | null => (isRecord(r) && Array.isArray(r.seals) ? r.seals.map(_seal) : null)
const _str = (v: unknown): v is string => typeof v === 'string'
const _optStr = (v: unknown): boolean => v === undefined || v === null || typeof v === 'string'
function _isLedgerRow(v: unknown): v is LedgerRow {
  return isRecord(v) && typeof v.seq === 'number' && _str(v.shop_code) && _str(v.at) && _optStr(v.actor_id) && _optStr(v.actor_name)
    && _str(v.target) && _str(v.target_id) && _str(v.action) && _str(v.changes_json)
}
/** 記録の行。形の違う行が混じれば 'bad'（中身が合わない扱い）、読めなければ null */
function _rows(r: unknown): LedgerRow[] | 'bad' | null {
  if (!isRecord(r) || !Array.isArray(r.rows)) return null
  const rows: unknown[] = r.rows
  return rows.every(_isLedgerRow) ? rows : 'bad'
}
const _text = (v: unknown): string | null | undefined => (v === undefined || v === null || typeof v === 'string' ? v : String(v))
const _numLike = (v: unknown): number | string | null | undefined => (v === undefined || v === null || typeof v === 'number' || typeof v === 'string' ? v : Number(v))
const _id = (v: unknown): string | number => (typeof v === 'number' ? v : String(v))
/** changes_json の { 項目: [前, 後] } から「後」を読む */
const _after = (c: unknown, k: string): unknown => { const v = isRecord(c) ? c[k] : undefined; return Array.isArray(v) ? v[1] : undefined }

const MAX_ROW_CHECKS = 10
const MAX_AUDIT_CHECKS = 5
const SPOT_CHECKS = 2

/** 封の行のうち操作ログの指紋（REC-004）を、今の操作ログと突き合わせる。合わない行の棚卸 ID、全部合えば null */
export async function checkAuditSeals(code: string, rows: readonly LedgerRow[], { api = apiFetch, max = MAX_AUDIT_CHECKS }: { api?: Api, max?: number } = {}): Promise<string | null> {
  let n = 0
  for (const r of rows) {
    if (r.target !== 'session' || r.action !== 'seal' || n >= max) continue
    let c: unknown
    try { c = JSON.parse(r.changes_json || '{}') } catch { continue }
    const digest = _after(c, 'digest'), count = _after(c, 'count'), upto = _after(c, 'upto')
    if (typeof digest !== 'string' || !upto) continue   // 多すぎて指紋にしなかった棚卸
    const list = await api(`/store/${code}/sessions/${r.target_id}/audit`).catch(() => null)
    if (!Array.isArray(list)) continue                   // 読めない: 次に開いたときに
    n++
    const entries: unknown[] = list
    const mine = entries.filter(isRecord).filter(e => typeof e.createdAt === 'string' && e.createdAt <= String(upto)).map((e): AuditDigestRow => ({
      id: _id(e.id), item: _text(e.ingredient), action: _text(e.action), delta: _numLike(e.delta), totalQty: _numLike(e.totalQty),
      unit: _text(e.unit), enteredBy: _text(e.enteredBy), enteredById: _text(e.enteredById), at: _numLike(e.timestamp),
    }))
    if (mine.length !== count || await auditDigest(mine) !== digest) return r.target_id
  }
  return null
}
const MAX_PAGES = 5

function _anchor(code: string): { n: number, hash: string } | null {
  try {
    const a: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.ledgerAnchor) || 'null')
    return isRecord(a) && a.shop === code && typeof a.n === 'number' && Number.isInteger(a.n) && typeof a.hash === 'string' ? { n: a.n, hash: a.hash } : null
  } catch { return null }
}
function _keep(code: string, seal: Pick<Seal, 'n' | 'hash'>): void {
  try { localStorage.setItem(STORAGE_KEYS.ledgerAnchor, JSON.stringify({ shop: code, n: seal.n, hash: seal.hash })) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

/**
 * 封のつながりを確かめる（画面は出さない）。
 * @param {string} code 店舗コード
 * @param {{ admin?: boolean, api?: Function }} opts
 * @returns {Promise<{ ok: boolean, reason?: string, n?: number, checked?: number }>}
 */
/**
 * 抜き取り検査（REC-005）。覚えた封（anchor）より前の封 k を選び、k から anchor までのつながりと anchor の hash、
 * k の中身を計算し直す。合わなければ { ok:false }、読めなければ判断しない（ok）
 */
export async function spotCheck(code: string, anchor: { n: number, hash: string }, k: number, { api = apiFetch }: { api?: Api } = {}): Promise<LedgerResult> {
  const r = await api(`/store/${code}/ledger?from=${k}`).catch(() => null)
  const seals = _seals(r)
  if (!seals) return { ok: true }
  const head = seals[0]
  if (head?.n !== k) return { ok: false, reason: 'missing', n: k }
  let prev: Seal | null = null
  for (const s of seals) {
    if (s.n > anchor.n) break
    if (prev && (s.n !== prev.n + 1 || s.prev_hash !== prev.hash)) return { ok: false, reason: 'broken', n: s.n }
    if (await sealHash(s.prev_hash, s.n, s.upto_seq, s.rows_hash) !== s.hash) return { ok: false, reason: 'hash', n: s.n }
    if (s.n === anchor.n && s.hash !== anchor.hash) return { ok: false, reason: 'changed', n: s.n }
    prev = s
  }
  const rows = _rows(await api(`/store/${code}/ledger/${k}/rows`).catch(() => null))
  if (!rows) return { ok: true }
  if (rows === 'bad' || await rowsHash(rows) !== head.rows_hash) return { ok: false, reason: 'rows', n: k }
  if (await checkAuditSeals(code, rows, { api })) return { ok: false, reason: 'audit', n: k }
  return { ok: true }
}

type Fail = { ok: false, reason: string, n: number }
/** 封を順にたどるあいだの状態 */
interface Walk { code: string, admin: boolean, api: Api, anchor: { n: number, hash: string }, prev: Seal | null, last: Seal | null, checked: number }

/** 1ページ目の先頭が、覚えた封と同じか */
function _anchorMismatch(seals: Seal[], anchor: { n: number, hash: string }): Fail | null {
  const first = seals[0]
  if (!first || first.n !== anchor.n) return { ok: false, reason: 'missing', n: anchor.n }
  if (first.hash !== anchor.hash) return { ok: false, reason: 'changed', n: anchor.n }
  return null
}

/** 管理者だけ: 封の中の行を読み直して、封の値と操作ログの指紋を確かめる（読めなければ見送る） */
async function _checkRows(w: Walk, s: Seal): Promise<Fail | null> {
  const rows = _rows(await w.api(`/store/${w.code}/ledger/${s.n}/rows`))
  if (!rows) return null
  w.checked++
  if (rows === 'bad' || await rowsHash(rows) !== s.rows_hash) return { ok: false, reason: 'rows', n: s.n }
  if (await checkAuditSeals(w.code, rows, { api: w.api })) return { ok: false, reason: 'audit', n: s.n }
  return null
}

/** 1つの封を確かめる（前の封とのつながり・封の値・管理者なら中の行） */
async function _checkSeal(w: Walk, s: Seal): Promise<Fail | null> {
  const prev = w.prev
  if (prev && (s.n !== prev.n + 1 || s.prev_hash !== prev.hash)) return { ok: false, reason: 'broken', n: s.n }
  if (await sealHash(s.prev_hash, s.n, s.upto_seq, s.rows_hash) !== s.hash) return { ok: false, reason: 'hash', n: s.n }
  if (w.admin && s.n > w.anchor.n && w.checked < MAX_ROW_CHECKS) {
    const bad = await _checkRows(w, s)
    if (bad) return bad
  }
  w.prev = s; w.last = s
  return null
}

/** 覚えた封から新しい方へ、ページごとにたどる。結果が決まったらそれを返し、たどり終えたら null */
async function _walk(w: Walk): Promise<LedgerResult | null> {
  let from = w.anchor.n
  for (let page = 0; page < MAX_PAGES; page++) {
    const seals = _seals(await w.api(`/store/${w.code}/ledger?from=${from}`))
    if (!seals) return { ok: true, checked: w.checked }   // 読めない（つながっていない）: 次に開いたときに
    if (page === 0) {
      const bad = _anchorMismatch(seals, w.anchor)
      if (bad) return bad
    }
    for (const s of seals) {
      const bad = await _checkSeal(w, s)
      if (bad) return bad
    }
    if (seals.length < 200) break
    if (!w.last) break
    from = w.last.n + 1
  }
  return null
}

/** 抜き取り検査（覚えた封より前から spot 件を選んで確かめる）。合わなければその結果、合えば null */
async function _spotChecks(code: string, anchor: { n: number, hash: string }, { spot, rand, api }: { spot: number, rand: () => number, api: Api }): Promise<LedgerResult | null> {
  const picked = new Set<number>()
  for (let i = 0; i < spot && picked.size < anchor.n - 1; i++) {
    let k = 1 + Math.floor(rand() * (anchor.n - 1))
    while (picked.has(k)) k = (k % (anchor.n - 1)) + 1
    picked.add(k)
    const sc = await spotCheck(code, anchor, k, { api })
    if (!sc.ok) return sc
  }
  return null
}

export async function verifyLedger(code: string, { admin = false, api = apiFetch, spot = 0, rand = Math.random }: { admin?: boolean, api?: Api, spot?: number, rand?: () => number } = {}): Promise<LedgerResult> {
  if (!code) return { ok: true, checked: 0 }
  const anchor = _anchor(code)
  if (!anchor) {
    const last = _seals(await api(`/store/${code}/ledger`))?.[0]
    if (last) _keep(code, last)
    return { ok: true, checked: 0 }
  }
  const w: Walk = { code, admin, api, anchor, prev: null, last: null, checked: 0 }
  const walked = await _walk(w)
  if (walked) return walked
  // 抜き取り検査は、つながりを確かめ終えてから（覚えた封＝前回確かめたところまでが対象）
  if (admin && spot > 0 && anchor.n > 1) {
    const sc = await _spotChecks(code, anchor, { spot, rand, api })
    if (sc) return sc
  }
  if (w.last) _keep(code, w.last)
  return { ok: true, checked: w.checked }
}

let _running = false
/** アプリを開いたときに呼ぶ。合わなければ一度だけ知らせて報告し、今の封を覚え直す */
export async function checkLedgerOnOpen(code: string, { admin = false }: { admin?: boolean } = {}): Promise<LedgerResult | null> {
  if (_running || !code) return null
  _running = true
  try {
    const r = await verifyLedger(code, { admin, spot: SPOT_CHECKS })
    if (!r.ok) {
      reportError('ledger', new Error(`ledger mismatch: ${r.reason} at seal ${r.n}`))
      const latest = _seals(await apiFetch(`/store/${code}/ledger`).catch(() => null))?.[0]
      if (latest) _keep(code, latest)
      await askConfirm({
        title: '記録が書き換えられた可能性があります',
        body: 'この端末が前に確かめた記録と、今の記録が合いませんでした。運営者へ自動で知らせました。',
        ok: 'わかりました', cancel: '閉じる',
      })
    }
    return r
  } catch {
    return null   // つながらないなど: 次に開いたときに
  } finally {
    _running = false
  }
}
