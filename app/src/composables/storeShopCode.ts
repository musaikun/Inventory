// 店舗コード（= 同期のルーム ID）と、D1 に記録されている進行中のルーム（REF-001 で useStore から移した）。
// useStore から今までどおり出す。
import { ref } from 'vue'
import type { Ref } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

// 店舗コードは英字4〜8桁（Worker の /store/:code と同じ形）。
const _SHOP_CODE_RE = /^[A-Z]{4,8}$/i
export function isValidShopCode(code: unknown): code is string { return typeof code === 'string' && _SHOP_CODE_RE.test(code) }

// 保存された店舗コードが壊れていたら（"undefined" など）、この端末のデータの持ち主（dataOwner）から直す。
// 2026-10-03 本番で、サーバーの返事に店舗コードが無いまま "undefined" を保存し、ホームが「Not found」になった。
function _initialShopCode(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.shopCode)
    if (saved == null || isValidShopCode(saved)) return saved ?? ''
    const owner = localStorage.getItem(STORAGE_KEYS.dataOwner)
    const fixed = isValidShopCode(owner) ? owner : ''
    if (fixed) localStorage.setItem(STORAGE_KEYS.shopCode, fixed)
    else localStorage.removeItem(STORAGE_KEYS.shopCode)
    return fixed
  } catch (_) { return '' }
}
export const shopCode: Ref<string> = ref(_initialShopCode())
/** D1 に記録されている進行中ルームコード（サーバーの返事をそのまま持つ） */
export const activeRoom: Ref<unknown> = ref(null)
