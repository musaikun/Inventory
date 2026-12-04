// 画面を通さずに、ローカル Worker（Miniflare: D1・Durable Object・WebSocket）へ直接つなぐ。
// ここで確かめるのは「UI・UX が変わっても変わらない約束」だけ（記録・認証・権限・同期のプロトコル）。
// 画面の文言やボタンには一切触れないので、画面を作り直してもこの層のテストは直さない。
import { expect } from '@playwright/test'
import { resetRegisterLimit } from '../helpers.js'

export const WORKER = `http://127.0.0.1:${Number(process.env.E2E_WORKER_PORT || 8787)}`
export const OWNER_PIN = '583920'
export const STAFF_PIN = '472915'

/** HTTP を1回。{ status, body } を返す（本文が JSON でなければ body は null） */
export async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${WORKER}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers }
}

/** 店を新しく作る → { code, token } */
export async function newStore(storeName = 'コア店') {
  resetRegisterLimit()
  const r = await api('POST', '/auth/register', { body: { storeName, pin: OWNER_PIN } })
  expect(r.status).toBe(200)
  return { code: r.body.shopCode, token: r.body.token }
}

export async function login(code, pin = OWNER_PIN) {
  return api('POST', '/auth/login', { body: { shopCode: code, pin } })
}

/** スタッフを招待 → 申請 → 承認 → スタッフのトークン。groups を渡すと権限のまとまりを変える */
export async function newStaff(code, ownerToken, name, { groups } = {}) {
  const inv = await api('POST', `/store/${code}/staff/invites`, { token: ownerToken, body: { name, role: 'arbeit' } })
  expect(inv.status).toBe(200)
  const join = await api('POST', '/staff/join', { body: { token: inv.body.invite.token, name, pin: STAFF_PIN } })
  expect(join.status).toBe(200)
  const ok = await api('POST', `/store/${code}/staff/${join.body.staffId}/approve`, { token: ownerToken, body: {} })
  expect(ok.status).toBe(200)
  if (groups) {
    const g = await api('POST', `/store/${code}/staff/${join.body.staffId}/grants`, { token: ownerToken, body: { groups } })
    expect(g.status).toBe(200)
  }
  const p = await api('GET', `/staff/pending?key=${join.body.pendingKey}`)
  expect(p.body.token).toBeTruthy()
  return { staffId: join.body.staffId, token: p.body.token }
}

/** 棚卸を1回、サーバーの API だけで始めて完了する → { sessionId, completeBody, res } */
export async function completeStocktake(code, token, items, takenAt = new Date().toISOString().slice(0, 10)) {
  const s = await api('POST', `/store/${code}/sessions`, { token, body: { type: 'stock' } })
  expect(s.status).toBe(200)
  const body = completeBodyFor(s.body.id, items, takenAt)
  const res = await api('POST', `/store/${code}/sessions/${s.body.id}/complete`, { token, body })
  return { sessionId: s.body.id, completeBody: body, res }
}

export function completeBodyFor(sessionId, items, takenAt) {
  return {
    inventory: Object.fromEntries(Object.entries(items).map(([k, qty]) => [k, { qty, unit: '' }])),
    prices: {},
    takenAt,
    snapshot: {
      date: takenAt, sessionId,
      items: Object.entries(items).map(([item, qty]) => ({ item, qty, unit: '', unitPrice: null, subtotal: null })),
      totalValue: null,
    },
  }
}

/**
 * ルームの WebSocket（Node の WebSocket）。受け取ったメッセージを溜め、条件に合うものを待てる。
 * close まで張りっぱなしにする。
 */
export async function roomSocket(code, { type = 'stock' } = {}) {
  return openSocket(`${WORKER.replace('http', 'ws')}/room/${code}/ws${type === 'order' ? '?type=order' : ''}`)
}

/** 店に1本の常時接続（SYNC-2）。切符をもらってからつなぐ */
export async function feedSocket(code, token) {
  const r = await api('POST', `/store/${code}/feed/ticket`, { token })
  if (r.status !== 200) throw new Error(`切符をもらえない: ${r.status}`)
  return openSocket(`${WORKER.replace('http', 'ws')}/store/${code}/feed?t=${r.body.ticket}`)
}

async function openSocket(url) {
  const ws = new WebSocket(url)
  const inbox = []
  let closed = null
  const waiters = new Set()
  const notify = () => { for (const w of [...waiters]) w() }
  ws.addEventListener('message', (e) => { let m; try { m = JSON.parse(String(e.data)) } catch (_) { m = { raw: String(e.data) } } inbox.push(m); notify() })
  ws.addEventListener('close', (e) => { closed = { code: e.code, reason: e.reason }; notify() })
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', () => reject(new Error(`WebSocket を開けない: ${url}`)), { once: true })
  })
  return {
    inbox,
    get closed() { return closed },
    send: (msg) => ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)),
    /** pred に合うメッセージ（すでに来たものも含む）を待つ */
    waitFor(pred, label = 'message', timeoutMs = 10_000) {
      return new Promise((resolve, reject) => {
        const check = () => {
          const hit = inbox.find(pred)
          if (hit) { cleanup(); resolve(hit) }
          else if (closed) { cleanup(); reject(new Error(`${label} の前に閉じた: ${JSON.stringify(closed)} / 受信 ${JSON.stringify(inbox.map(m => m.type))}`)) }
        }
        const t = setTimeout(() => { cleanup(); reject(new Error(`${label} が来ない / 受信 ${JSON.stringify(inbox.map(m => m.type))}`)) }, timeoutMs)
        const cleanup = () => { clearTimeout(t); waiters.delete(check) }
        waiters.add(check)
        check()
      })
    },
    close: () => ws.close(),
  }
}
