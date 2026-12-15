// メニューの「AI とつなぐ」（User 2026-12-15「メニュー画面にMCPを入れてくれる？設定とかにはせず、メニューにおいてあぴーるしたい」）。
// メニューの1枚と、開く画面（components/AiMenuPage.vue）の通信。つないだ AI の一覧・許可の変更・取り消しは管理者以上（worker/src/storeAiKeyRoutes.ts）
import { ref, computed } from 'vue'
import { apiFetch, HTTP_BASE } from '../utils/api.js'
import { shopCode } from './storeShopCode.js'
import { isAuthenticated } from './useAuth.js'

export const aiMenuOpen = ref(false)

/** AI に入れる MCP の URL（Worker の /mcp） */
export const MCP_URL = `${HTTP_BASE}/mcp`

interface MenuTile { key: string, label: string, d: string[], soon?: boolean, hot?: boolean, badge?: { text: string, kind: string } }

// AI とつなぐ（ログインしている人に出す。つなぐ・外すは管理者以上）。目立たせるため印を付ける
export const aiTiles = computed((): MenuTile[] => (isAuthenticated.value ? [{
  key: 'ai', label: 'AI とつなぐ', hot: true, badge: { text: '新しい', kind: 'cy' },
  d: ['M12 3l1.8 4.6L18 9.4l-4.2 1.8L12 16l-1.8-4.8L6 9.4l4.2-1.8z', 'M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z', 'M5 16l.6 1.4 1.4.6-1.4.6L5 20l-.6-1.4L3 18l1.4-.6z'],
}] : []))

// 仮のメニュー（User 2026-11-30）。まだ押せない。グレーで「準備中」
export const SOON_TILES: readonly MenuTile[] = [
  { key: 'linebot', label: 'LINE bot', soon: true, d: ['M21 11.5c0 4.1-4 7.5-9 7.5-1 0-2-.1-2.9-.4L4 20l1.3-3.5C3.9 15.2 3 13.4 3 11.5 3 7.4 7 4 12 4s9 3.4 9 7.5z'] },
  { key: 'haccp', label: 'HACCP', soon: true, d: ['M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z', 'M8.5 12l2.5 2.5 4.5-5'] },
]

/** メニューの1枚を、ここで開くものなら開く */
export function openMenuExtra(key: string): boolean {
  if (key !== 'ai') return false
  aiMenuOpen.value = true
  return true
}

export interface ConnectedAi { id: string, name: string, scopes: string[], createdAt: string, lastUsedAt: string | null }

const _str = (o: object, k: string): string => { const v: unknown = Reflect.get(o, k); return typeof v === 'string' ? v : '' }

/** つないでいる AI（取り消したものは出さない） */
export async function listConnectedAis(): Promise<ConnectedAi[]> {
  const body = await apiFetch(`/store/${shopCode.value}/ai-keys`)
  const keys: unknown = typeof body === 'object' && body !== null ? Reflect.get(body, 'keys') : null
  if (!Array.isArray(keys)) return []
  const out: ConnectedAi[] = []
  for (const k of keys) {
    if (typeof k !== 'object' || k === null || _str(k, 'revokedAt')) continue
    const scopes: unknown = Reflect.get(k, 'scopes')
    out.push({
      id: _str(k, 'id'), name: _str(k, 'name') || 'AI',
      scopes: Array.isArray(scopes) ? scopes.filter((s): s is string => typeof s === 'string') : [],
      createdAt: _str(k, 'createdAt'), lastUsedAt: _str(k, 'lastUsedAt') || null,
    })
  }
  return out
}

/** つないだ AI を外す（その AI はすぐ使えなくなる） */
export async function disconnectAi(id: string): Promise<void> {
  await apiFetch(`/store/${shopCode.value}/ai-keys/${id}/revoke`, { method: 'POST' })
}

/** つないだ AI の許可を変える（read は常に入る）。狭めても広げても、その AI に次の呼び出しから効く */
export async function updateAiScopes(id: string, scopes: string[]): Promise<void> {
  await apiFetch(`/store/${shopCode.value}/ai-keys/${id}/scopes`, { method: 'POST', body: JSON.stringify({ scopes }) })
}
