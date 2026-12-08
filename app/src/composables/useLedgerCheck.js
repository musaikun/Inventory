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
import { rowsHash, sealHash } from '../../../shared/ledgerHash.js'
import { auditDigest } from '../../../shared/auditDigest.js'
import { reportError } from '../utils/errorReport.js'
import { askConfirm } from './askConfirm.js'

const MAX_ROW_CHECKS = 10
const MAX_AUDIT_CHECKS = 5
const SPOT_CHECKS = 2

/** 封の行のうち操作ログの指紋（REC-004）を、今の操作ログと突き合わせる。合わない行の棚卸 ID、全部合えば null */
export async function checkAuditSeals(code, rows, { api = apiFetch, max = MAX_AUDIT_CHECKS } = {}) {
  let n = 0
  for (const r of rows) {
    if (r.target !== 'session' || r.action !== 'seal' || n >= max) continue
    let c = {}
    try { c = JSON.parse(r.changes_json || '{}') } catch (_) { continue }
    const digest = c.digest?.[1], count = c.count?.[1], upto = c.upto?.[1]
    if (typeof digest !== 'string' || !upto) continue   // 多すぎて指紋にしなかった棚卸
    const list = await api(`/store/${code}/sessions/${r.target_id}/audit`).catch(() => null)
    if (!Array.isArray(list)) continue                   // 読めない: 次に開いたときに
    n++
    const mine = list.filter(e => typeof e.createdAt === 'string' && e.createdAt <= upto).map(e => ({
      id: e.id, item: e.ingredient, action: e.action, delta: e.delta, totalQty: e.totalQty,
      unit: e.unit, enteredBy: e.enteredBy, enteredById: e.enteredById, at: e.timestamp,
    }))
    if (mine.length !== count || await auditDigest(mine) !== digest) return r.target_id
  }
  return null
}
const MAX_PAGES = 5

function _anchor(code) {
  try {
    const a = JSON.parse(localStorage.getItem(STORAGE_KEYS.ledgerAnchor) || 'null')
    return a && a.shop === code && Number.isInteger(a.n) && typeof a.hash === 'string' ? a : null
  } catch (_) { return null }
}
function _keep(code, seal) {
  try { localStorage.setItem(STORAGE_KEYS.ledgerAnchor, JSON.stringify({ shop: code, n: seal.n, hash: seal.hash })) } catch (_) {}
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
export async function spotCheck(code, anchor, k, { api = apiFetch } = {}) {
  const r = await api(`/store/${code}/ledger?from=${k}`).catch(() => null)
  const seals = Array.isArray(r?.seals) ? r.seals : null
  if (!seals) return { ok: true }
  if (seals[0]?.n !== k) return { ok: false, reason: 'missing', n: k }
  let prev = null
  for (const s of seals) {
    if (s.n > anchor.n) break
    if (prev && (s.n !== prev.n + 1 || s.prev_hash !== prev.hash)) return { ok: false, reason: 'broken', n: s.n }
    if (await sealHash(s.prev_hash, s.n, s.upto_seq, s.rows_hash) !== s.hash) return { ok: false, reason: 'hash', n: s.n }
    if (s.n === anchor.n && s.hash !== anchor.hash) return { ok: false, reason: 'changed', n: s.n }
    prev = s
  }
  const rr = await api(`/store/${code}/ledger/${k}/rows`).catch(() => null)
  if (!Array.isArray(rr?.rows)) return { ok: true }
  if (await rowsHash(rr.rows) !== seals[0].rows_hash) return { ok: false, reason: 'rows', n: k }
  if (await checkAuditSeals(code, rr.rows, { api })) return { ok: false, reason: 'audit', n: k }
  return { ok: true }
}

export async function verifyLedger(code, { admin = false, api = apiFetch, spot = 0, rand = Math.random } = {}) {
  if (!code) return { ok: true, checked: 0 }
  const anchor = _anchor(code)
  if (!anchor) {
    const r = await api(`/store/${code}/ledger`)
    const last = r?.seals?.[0]
    if (last) _keep(code, last)
    return { ok: true, checked: 0 }
  }
  let from = anchor.n, prev = null, checked = 0, last = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const r = await api(`/store/${code}/ledger?from=${from}`)
    const seals = Array.isArray(r?.seals) ? r.seals : null
    if (!seals) return { ok: true, checked }   // 読めない（つながっていない）: 次に開いたときに
    if (page === 0) {
      const first = seals[0]
      if (!first || first.n !== anchor.n) return { ok: false, reason: 'missing', n: anchor.n }
      if (first.hash !== anchor.hash) return { ok: false, reason: 'changed', n: anchor.n }
    }
    for (const s of seals) {
      if (prev && (s.n !== prev.n + 1 || s.prev_hash !== prev.hash)) return { ok: false, reason: 'broken', n: s.n }
      if (await sealHash(s.prev_hash, s.n, s.upto_seq, s.rows_hash) !== s.hash) return { ok: false, reason: 'hash', n: s.n }
      if (admin && s.n > anchor.n && checked < MAX_ROW_CHECKS) {
        const rr = await api(`/store/${code}/ledger/${s.n}/rows`)
        if (Array.isArray(rr?.rows)) {
          checked++
          if (await rowsHash(rr.rows) !== s.rows_hash) return { ok: false, reason: 'rows', n: s.n }
          if (await checkAuditSeals(code, rr.rows, { api })) return { ok: false, reason: 'audit', n: s.n }
        }
      }
      prev = s; last = s
    }
    if (seals.length < 200) break
    from = last.n + 1
  }
  // 抜き取り検査は、つながりを確かめ終えてから（覚えた封＝前回確かめたところまでが対象）
  if (admin && spot > 0 && anchor.n > 1) {
    const picked = new Set()
    for (let i = 0; i < spot && picked.size < anchor.n - 1; i++) {
      let k = 1 + Math.floor(rand() * (anchor.n - 1))
      while (picked.has(k)) k = (k % (anchor.n - 1)) + 1
      picked.add(k)
      const sc = await spotCheck(code, anchor, k, { api })
      if (!sc.ok) return sc
    }
  }
  if (last) _keep(code, last)
  return { ok: true, checked }
}

let _running = false
/** アプリを開いたときに呼ぶ。合わなければ一度だけ知らせて報告し、今の封を覚え直す */
export async function checkLedgerOnOpen(code, { admin = false } = {}) {
  if (_running || !code) return null
  _running = true
  try {
    const r = await verifyLedger(code, { admin, spot: SPOT_CHECKS })
    if (!r.ok) {
      reportError('ledger', new Error(`ledger mismatch: ${r.reason} at seal ${r.n}`))
      const latest = (await apiFetch(`/store/${code}/ledger`).catch(() => null))?.seals?.[0]
      if (latest) _keep(code, latest)
      await askConfirm({
        title: '記録が書き換えられた可能性があります',
        body: 'この端末が前に確かめた記録と、今の記録が合いませんでした。運営者へ自動で知らせました。',
        ok: 'わかりました', cancel: '閉じる',
      })
    }
    return r
  } catch (_) {
    return null   // つながらないなど: 次に開いたときに
  } finally {
    _running = false
  }
}
