// でたらめ操作テストの「1つのタブ」。製品のコードをそのまま束ね、画面がすることだけをここに書く。
// 手順は useBoot（開く・戻る）・useSessionStart の _autoRoom／_reconnectToRoom・useQuantityConfirm・useTableActions・
// useRoomNotices の onResolveConflict・useInventoryPersist（storage の知らせ）と同じ。そちらを変えたらここも合わせる。
import { computed, ref } from 'vue'
import {
  useSync, setExpectedSessionId, broadcastSessionStart, broadcastUpdate, broadcastRemove, dismissConflict,
  restoreSession, getSavedGuestSession, discardSavedSession, resumeGuest, lockedIngredients, setConflictQueueCallback,
} from '../../app/src/composables/useSync.ts'
import { useInventory, setOpenSession, absorbOtherTab } from '../../app/src/composables/useInventory.ts'
import { unsentChanges } from '../../app/src/composables/syncOutbox.ts'
import { useInventorySync } from '../../app/src/composables/useInventorySync.ts'
import { deviceName } from '../../app/src/composables/useDeviceId.ts'
import { STORAGE_KEYS } from '../../app/src/utils/storageKeys.ts'

const sync = useSync()
const { inventory, setItem, removeItem } = useInventory()
const active = computed(() => sync.state.mode !== 'idle')
const session = ref(null)
let conflicts = []
setConflictQueueCallback((q) => { conflicts = q })
useInventorySync({
  syncActive: active, syncIsHost: computed(() => sync.state.mode === 'hosting'), syncState: sync.state,
  pendingSession: session, showToast: () => {}, markActivity: () => {},
})
setOpenSession(() => session.value?.id ?? null)

const blocked = (item) => active.value && (lockedIngredients.has(item) || conflicts.some((c) => c.ingredient === item))
const quiet = (p) => p.catch(() => {})

export const inventoryKey = STORAGE_KEYS.inventory
export const unsent = () => unsentChanges().filter(([, c]) => !c.held).length
export const keys = STORAGE_KEYS
export const state = sync.state
export const onStorage = (raw) => absorbOtherTab(raw)
export const pendingConflicts = () => conflicts
export const isBlocked = blocked
export const locked = () => [...lockedIngredients]
export const view = () => Object.fromEntries(Object.entries(inventory).map(([k, v]) => [k, v.qty]))

/** 開く。saved があれば再読み込み（または2つ目のタブ）、無ければ始める・入る */
export function open({ role, sid, code, first }) {
  if (role === 'host') session.value = { id: sid }   // ゲストは進行中の棚卸を持たない
  const guest = getSavedGuestSession()
  if (role === 'guest') {
    if (guest) quiet(resumeGuest(guest).catch(() => { if (sync.state.mode !== 'joining') discardSavedSession() }))
    else quiet(sync.joinRoom(code, sid))
    return
  }
  restoreSession()
  if (sync.state.mode !== 'idle') return
  setExpectedSessionId(sid)
  quiet(sync.createRoom('stock').then(() => {
    if (first && !(sync.state.isSessionActive && sync.state.sessionId === sid)) broadcastSessionStart(sid)
  }))
}

export function set(item, qty, add) {
  if (blocked(item)) return false
  const prev = inventory[item]
  const final = add && prev ? Number(prev.qty) + qty : qty
  setItem(item, qty, '', add, deviceName.value)
  if (active.value) broadcastUpdate(item, final, '', deviceName.value, add && !!prev)
  return final
}
export function remove(item) {
  if (blocked(item) || !inventory[item]) return false
  removeItem(item)
  if (active.value) broadcastRemove(item)
  return true
}
export function resolve(c, how) {
  const qty = how === 'sum' ? Number(c.local.qty) + Number(c.remoteQty) : how === 'mine' ? Number(c.local.qty) : Number(c.remoteQty)
  setItem(c.ingredient, qty, '', false, deviceName.value)
  if (active.value) broadcastUpdate(c.ingredient, qty, '', deviceName.value, false)
  dismissConflict(c.ingredient)
  return qty
}
