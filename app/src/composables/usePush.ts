import { ref } from 'vue'
import { shopCode } from './useStore.js'
import { apiFetch } from '../utils/api.js'
import { actorId } from './useDeviceId.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { isRecord } from './configShape.js'

declare global {
  // iOS の Safari だけが持つ（ホーム画面から開いたか）
  interface Navigator { standalone?: boolean }
}
const _field = (e: unknown, k: string): unknown => (isRecord(e) ? e[k] : undefined)

const _KEY = STORAGE_KEYS.pushSubscribed

export const pushSubscribed = ref(localStorage.getItem(_KEY) === '1')
export const pushLoading    = ref(false)
export const pushSupported  = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
// ONにできなかった理由（画面に出す）。'' | 'blocked' | 'server' | 'failed' | 'timeout-<段>'
export const pushError      = ref('')

// 通知の設定は 2026-10-16 にやめた（ONにしたら全部届く）。以前の端末に残った設定を消す
try { localStorage.removeItem(STORAGE_KEYS.pushPrefsLegacy) } catch { /* 端末に保存できない・読めないときは諦める */ }

/** iPhone・iPad で、ホーム画面に追加せずブラウザで開いている（このときは通知を受け取れない） */
export function isIosBrowserTab(): boolean {
  const ua = navigator.userAgent || ''
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1)
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true
  return ios && !standalone
}

/** 通知の許可が端末側で拒否されている（もう一度ONを押しても許可を求められない） */
export function isPushBlocked(): boolean {
  return pushSupported && Notification.permission === 'denied'
}

function _urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - base64.length % 4) % 4)
  const b64 = (base64 + pad).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(b64)
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)))
}

// どこかで返ってこないと「設定しています…」のまま止まる（User報告 2026-10-05）。
// 各段に時間の上限を付け、止まった段を理由として出す。
class _StepTimeout extends Error {
  step: string
  constructor(step: string) { super(`timeout:${step}`); this.step = step }
}
function _within<T>(promise: Promise<T>, ms: number, step: string): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined
  return Promise.race([promise, new Promise<never>((_, rej) => { t = setTimeout(() => rej(new _StepTimeout(step)), ms) })])
    .finally(() => clearTimeout(t))
}

/**
 * 通知に使う Service Worker の登録。`serviceWorker.ready` は登録が無いと永久に返らない
 * （キャッシュの削除で登録を外した直後など）。無ければ登録し直してから待つ。
 */
async function _swRegistration(): Promise<ServiceWorkerRegistration> {
  const sw = navigator.serviceWorker
  let reg = await sw.getRegistration()
  if (!reg) reg = await sw.register(`${import.meta.env.BASE_URL || '/'}sw.js`, { scope: import.meta.env.BASE_URL || '/' })
  if (reg.active) return reg
  return _within(sw.ready, 15000, 'sw')
}

export async function subscribePush(): Promise<boolean> {
  if (!pushSupported) return false
  pushLoading.value = true
  pushError.value = ''
  try {
    // 許可の確認は人が答えるまで待つ。出ないまま返らない端末があるので上限は長めに
    const permission = await _within(Notification.requestPermission(), 60000, 'permission')
    if (permission !== 'granted') { pushError.value = 'blocked'; return false }

    const key = _field(await _within(apiFetch('/api/push/vapid-key'), 15000, 'network'), 'key')
    if (!key || typeof key !== 'string') { pushError.value = 'server'; return false }

    const reg = await _swRegistration()
    const sub = await _within(reg.pushManager.subscribe({
      userVisibleOnly:      true,
      applicationServerKey: _urlBase64ToUint8Array(key),
    }), 20000, 'subscribe')

    const code = shopCode.value
    if (code) {
      await _within(apiFetch(`/store/${code}/push/subscribe`, {
        method: 'POST',
        // byId: この端末が誰のものか（担当になった人へだけ送る通知に使う。スタッフはサーバーが本人で決める）
        body:   JSON.stringify({ ...sub.toJSON(), byId: actorId() }),
      }), 15000, 'network')
    }

    pushSubscribed.value = true
    localStorage.setItem(_KEY, '1')
    return true
  } catch (e) {
    pushError.value = e instanceof _StepTimeout ? `timeout-${e.step}` : 'failed'
    return false
  } finally {
    pushLoading.value = false
  }
}

// アカウント削除の成功後などに、サーバー通信なしで端末の購読だけ解除する。
// 削除成功時点でサーバー側の購読は既に削除済み・token も失効しているため、
// remote DELETE を呼ぶと 401 になり、その throw で browser の unsubscribe に到達せず、
// さらに失効ハンドラを誤発火させる。ここでは local の PushSubscription 解除だけを行う。
export async function unsubscribePushLocal(): Promise<boolean> {
  // 表示用の購読フラグは環境に関わらず必ず落とす（削除後に「通知ON」表示が残らないように）。
  // Push 非対応環境でもここで消してから抜ける。
  pushSubscribed.value = false
  try { localStorage.removeItem(_KEY) } catch { /* 端末に保存できない・読めないときは諦める */ }
  if (!pushSupported) return false
  try {
    // `serviceWorker.ready` は SW 未登録だと永久に解決せず、呼び出し元（削除の finalize）を
    // ハングさせる。`getRegistration()` は登録が無ければ即 undefined を返すので hang しない。
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = reg ? await reg.pushManager.getSubscription() : null
    if (sub) await sub.unsubscribe()
  } catch { /* best-effort（購読が無い/解除済みでも成功扱い） */ }
  return true
}

export async function unsubscribePush(): Promise<boolean> {
  if (!pushSupported) return false
  pushLoading.value = true
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = reg ? await reg.pushManager.getSubscription() : null
    if (sub) {
      const code = shopCode.value
      if (code) {
        await apiFetch(`/store/${code}/push/subscribe`, {
          method: 'DELETE',
          body:   JSON.stringify({ endpoint: sub.endpoint }),
        })
      }
      await sub.unsubscribe()
    }
    pushSubscribed.value = false
    localStorage.removeItem(_KEY)
    return true
  } catch {
    return false
  } finally {
    pushLoading.value = false
  }
}

/** この端末の通知の購読先（無ければ空）。やることを追加したとき、自分の端末へは通知しないために使う */
export async function ownPushEndpoint(): Promise<string> {
  if (!pushSupported) return ''
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = reg ? await reg.pushManager.getSubscription() : null
    return sub?.endpoint ?? ''
  } catch { return '' }
}

/** 起動時・ログインしている人が変わったとき: この端末が誰のものかをサーバーへ揃える（通知を受けている端末だけ） */
export function syncPushOwner(): void {
  if (pushSubscribed.value) _sendOwner()
}
async function _sendOwner(): Promise<void> {
  const code = shopCode.value
  const endpoint = await ownPushEndpoint()
  if (!code || !endpoint) return
  try {
    await apiFetch(`/store/${code}/push/prefs`, { method: 'PUT', body: JSON.stringify({ endpoint, byId: actorId() }) })
  } catch (e) {
    // サーバーがこの購読を知らない（消えた・別の端末から解除した）ときは、もう一度購読し直す
    if (_field(e, 'status') === 404) await subscribePush()
  }
}

/**
 * この端末へ試しの通知を送る。'' = 送った / それ以外は画面に出す理由。
 * サーバーが理由を返したら（送り先の応答など）それをそのまま出す。原因の切り分けに使う
 */
export async function sendTestPush(): Promise<string> {
  const code = shopCode.value
  const endpoint = await ownPushEndpoint()
  if (!code || !endpoint) return 'この端末の通知の受け付けが見つかりません。一度OFFにして、もう一度ONにしてください'
  try {
    await apiFetch(`/store/${code}/push/test`, { method: 'POST', body: JSON.stringify({ endpoint }) })
    return ''
  } catch (e) {
    const status = _field(e, 'status'), message = _field(e, 'message')
    if (status === 404 || status === 410) {
      // サーバーにこの端末の受け付けが無い（消えた）。ONの表示を下ろして、ONにし直してもらう
      pushSubscribed.value = false
      try { localStorage.removeItem(_KEY) } catch { /* 端末に保存できない・読めないときは諦める */ }
    }
    if (status && message && typeof message === 'string' && !/^HTTP \d+$/.test(message)) return message
    return '送れませんでした。通信を確かめてください'
  }
}
