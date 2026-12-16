// AI の「つなぐ」→ pantops の「許可する」画面の通信（OAuth の同意・worker/src/oauthConsent.ts・docs/mcp-server.md）。
// 起動の URL の ?ai-connect=要求の ID で開く。許可も断るも、サーバーが返す戻り先（AI のアプリ）へ移って終わる
import { apiFetch } from '../utils/api.js'
import { shopCode } from './storeShopCode.js'

/** 道具の許可の名前（worker/src/aiScopes.ts と同じ名前。つなぐときは全部を許す・User 2026-12-15） */
export type AiConnectScope = 'read' | 'money' | 'tasks.add' | 'tasks.edit' | 'items.add' | 'stock.in' | 'items.image'
/** known: 戻り先が Claude・ChatGPT の公式 ／ local: この端末の中のアプリ ／ unknown: 名乗りを確かめられない（worker/src/oauthTrust.ts） */
export type AiConnectTrust = 'known' | 'local' | 'unknown'
export interface AiConnectRequest { clientName: string, redirectHost: string, scopes: AiConnectScope[], trust: AiConnectTrust, knownAs: string }

const SCOPES: readonly AiConnectScope[] = ['read', 'money', 'tasks.add', 'tasks.edit', 'items.add', 'stock.in', 'items.image']
const _isScope = (v: unknown): v is AiConnectScope => typeof v === 'string' && (SCOPES as readonly string[]).includes(v)
const _trust = (v: string): AiConnectTrust => (v === 'known' || v === 'local' ? v : 'unknown')
const _str = (o: object, k: string): string => { const v: unknown = Reflect.get(o, k); return typeof v === 'string' ? v : '' }

/** 起動の URL から要求の ID を取り出し、URL からは消す（履歴・共有に残さない） */
export function takeAiConnectId(): string {
  try {
    const u = new URL(window.location.href)
    const id = u.searchParams.get('ai-connect') ?? ''
    if (u.searchParams.has('ai-connect')) {
      u.searchParams.delete('ai-connect')
      window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash)
    }
    return /^oar_[0-9a-f]{32}$/.test(id) ? id : ''
  } catch { return '' }
}

/** 起動の URL が「許可する」画面か */
export const isAiConnectRoute = (search: string): boolean => new URLSearchParams(search).has('ai-connect')

export async function readAiConnect(id: string): Promise<AiConnectRequest> {
  const body = await apiFetch(`/store/${shopCode.value}/ai-connect/${id}`)
  if (typeof body !== 'object' || body === null) throw new Error('依頼を読み取れませんでした')
  const raw: unknown = Reflect.get(body, 'scopes')
  return {
    clientName: _str(body, 'clientName') || 'AI',
    redirectHost: _str(body, 'redirectHost'),
    scopes: Array.isArray(raw) ? raw.filter(_isScope) : ['read'],
    // 分からない値は確かめられないもの（unknown）として扱う
    trust: _trust(_str(body, 'trust')),
    knownAs: _str(body, 'knownAs'),
  }
}

/** 許可する・断る。戻り先（AI のアプリ）の URL を返す。許すのは全部の道具（サーバーが決める。狭めるのはメニューの「つないでいる AI」） */
export async function answerAiConnect(id: string, allow: boolean): Promise<string> {
  const body = await apiFetch(`/store/${shopCode.value}/ai-connect/${id}`, { method: 'POST', body: JSON.stringify({ allow }) })
  const to = typeof body === 'object' && body !== null ? _str(body, 'redirect') : ''
  if (!/^https?:\/\//.test(to)) throw new Error('戻り先を受け取れませんでした')
  return to
}
