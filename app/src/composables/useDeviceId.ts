import { ref, computed } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { isRecord } from './configShape.js'

const DEVICE_ID_KEY   = STORAGE_KEYS.deviceId
const DEVICE_NAME_KEY = STORAGE_KEYS.deviceName

// ── デバイスID（UUID）永続生成 ────────────────────────────────────────────────
function _generateId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  // フォールバック（古いブラウザ）
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
}

function _initId(): string {
  const saved = localStorage.getItem(DEVICE_ID_KEY)
  if (saved) return saved
  const id = _generateId()
  localStorage.setItem(DEVICE_ID_KEY, id)
  return id
}

/**
 * このデバイスを一意に識別する UUID。
 * 通常運用では永続・不変（ログアウトやアカウント切替でも変わらない）。
 * アカウント削除の完了時だけ `resetLocalData()` で作り直す（D-019）。
 * `let` なのは ES module の live binding で import 側へ再生成後の値を伝えるため。
 */
export let deviceId: string = _initId()

/** ユーザーが設定した端末名（例: "Aさん", "厨房", "ホール"） */
export const storedDeviceName = ref(localStorage.getItem(DEVICE_NAME_KEY) ?? '')

/**
 * スタッフとしてログインしている本人 { id, name }（段 2-2。オーナーなら null）。
 * useAuth が入れる。起動直後から効くよう、保存済みのものをここでも読む。
 */
export interface StaffIdentity { id: string, name: string }

// ID は文字のときだけ（サーバーが渡すスタッフの ID は文字）。名前が無ければ空
function _staffOf(s: unknown): StaffIdentity | null {
  if (!isRecord(s) || typeof s['id'] !== 'string' || !s['id']) return null
  const name = s['name']
  return { id: s['id'], name: typeof name === 'string' ? name : '' }
}
function _readStaff(): StaffIdentity | null {
  try { return _staffOf(JSON.parse(localStorage.getItem(STORAGE_KEYS.authStaff) || 'null')) } catch { return null }
}
export const staffIdentity = ref<StaffIdentity | null>(_readStaff())
export function setStaffIdentity(staff: unknown): void { staffIdentity.value = _staffOf(staff) }

/**
 * オーナーとしてログインしているとき { name }（User決定 2026-10-14）。useAuth が入れる。
 * オーナーはどの端末でも1人（ID 'owner'・名前は店に1つ）。以前は端末ごとに別の人になっていた。
 */
export const OWNER_ID = 'owner'
export const ownerIdentity = ref<{ name: string } | null>(null)
export function setOwnerIdentity(owner: unknown): void {
  const name = isRecord(owner) ? owner['name'] : undefined
  ownerIdentity.value = owner ? { name: typeof name === 'string' ? name : '' } : null
}

/**
 * 記録に出す「誰が」。スタッフなら本人の名前、オーナーならオーナーの名前（未定なら端末名）。
 * 書き込みは端末名の変更（setDeviceName と同じ）。
 */
export const deviceName = computed<string>({
  get: () => staffIdentity.value?.name || ownerIdentity.value?.name || storedDeviceName.value,
  set: (v: string) => { storedDeviceName.value = v },
})

/** 「誰が」の ID。スタッフならスタッフ ID、オーナーなら 'owner'（ログインしていない古い店舗は端末 ID） */
export function actorId(): string { return staffIdentity.value?.id || (ownerIdentity.value ? OWNER_ID : deviceId) }

/** その ID が自分か。オーナーは以前の端末 ID で記録したものも自分（サーバーが寄せる前の手元の記録） */
export function isMeId(id: unknown): boolean {
  if (!id) return false
  return id === actorId() || (!!ownerIdentity.value && id === deviceId)
}

/** 端末名を更新して永続化 */
export function setDeviceName(name: string): void {
  storedDeviceName.value = name.trim()
  localStorage.setItem(DEVICE_NAME_KEY, storedDeviceName.value)
}

/**
 * アカウント削除の完了時だけ呼ぶ（D-019）。ログアウト・アカウント切替では呼ばない。
 *
 * 端末IDと端末名を localStorage から消す。IDは削除後も同期・監査ログの送信元として
 * 参照されるため、消しっぱなしにせずメモリ上だけ新しい値へ差し替える。
 * こうすると「削除済みアカウントのIDを送り続ける」ことも「IDが空になる」ことも避けられる。
 * 永続化はしないので、次回起動時に通常の初期化経路で新しいIDが採番・保存される
 * （＝新規インストールと同じ状態になる）。
 */
export function resetLocalData(): void {
  try { localStorage.removeItem(DEVICE_ID_KEY) }   catch { /* 端末に保存できない・読めないときは諦める */ }
  try { localStorage.removeItem(DEVICE_NAME_KEY) } catch { /* 端末に保存できない・読めないときは諦める */ }
  deviceId = _generateId()
  storedDeviceName.value = ''
}
