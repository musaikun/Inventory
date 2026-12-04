// 店に1本の常時接続（SYNC-2・D-053）。誰かが業務・チェック表・在庫の数・発注・申し送りを変えたら、開いている画面へすぐ出す。
//
// - サーバーから来るのは「変わった」という知らせだけ（{ type:'changed', kinds:['tasks'] }）。
//   受けたら、今ある読み込み（pullTasks・pullChecklists）で最新を取る。重ね方は SYNC-1 のまま。
// - つなぐ前に、ログインしている端末が切符（1回だけ・60秒）をもらう（トークンを URL に出さない）。
// - 画面が見えている間だけつなぐ。見えなくなったら切り、戻ったら最新を読み直してからつなぎ直す。
// - 切れたら少しずつ間を空けてつなぎ直す。つながらなくても困らない（開いたとき・戻ったときに読む今の形が残る）。
// - 50秒ごとに "ping"。サーバーは DO を起こさずに "pong" を返す（休止のまま・費用が積み上がらない）。
import { watch, ref } from 'vue'
import { apiFetch, WS_BASE } from '../utils/api.js'
import { isAuthenticated } from './useAuth.js'
import { shopCode } from './useStore.js'
import { pullTasks } from './useTasks.js'
import { pullChecklists } from './useChecklists.js'
import { pullHandoffs } from './useHandoffs.js'
import { deviceName, actorId } from './useDeviceId.js'

const PING_MS = 50_000
const PULL_WAIT_MS = 800
const RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000]

let _ws = null
let _started = false
let _ping = null
let _retry = null
let _tries = 0
let _wanted = false
let _gen = 0
const _pending = new Set()
let _pullTimer = null
let _unwatch = null

/** つながっている（hello を受けた）。在席もこの接続で記録されているか（段2） */
export const feedLive = ref(false)
export const feedPresence = ref(false)
const _listeners = new Map()   // 種類 → Set<fn>（ルームの一覧など、画面が開いている間だけ聞くもの）
/** 「変わった」を聞く。戻り値で聞くのをやめる */
export function onFeed(kind, fn) {
  if (!_listeners.has(kind)) _listeners.set(kind, new Set())
  _listeners.get(kind).add(fn)
  return () => _listeners.get(kind)?.delete(fn)
}

const _visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden'

// 在庫の数・発注の記録・ルームの一覧は、読み直す処理を持つ画面（App.vue・一覧）が onFeed で聞く
const PULL = { tasks: () => pullTasks(), checklists: () => pullChecklists(), handoffs: () => pullHandoffs() }

/** 知らせを少しまとめて（続けて来ても1回）読み直す */
function _queue(kinds) {
  for (const k of kinds) if (PULL[k] || _listeners.get(k)?.size) _pending.add(k)
  if (_pullTimer) return
  _pullTimer = setTimeout(() => {
    _pullTimer = null
    const ks = [..._pending]
    _pending.clear()
    for (const k of ks) {
      if (PULL[k]) Promise.resolve().then(PULL[k]).catch(() => {})
      for (const fn of _listeners.get(k) ?? []) Promise.resolve().then(fn).catch(() => {})
    }
  }, PULL_WAIT_MS)
}

function _close() {
  feedLive.value = false; feedPresence.value = false
  clearInterval(_ping); _ping = null
  clearTimeout(_retry); _retry = null
  if (_ws) {
    const ws = _ws
    _ws = null
    ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null
    try { ws.close(1000, 'bye') } catch (_) {}
  }
}

function _scheduleRetry() {
  if (!_wanted || _retry) return
  const ms = RETRY_MS[Math.min(_tries, RETRY_MS.length - 1)]
  _tries++
  _retry = setTimeout(() => { _retry = null; _connect() }, ms)
}

async function _connect() {
  _close()
  if (!_wanted || !WS_BASE || typeof WebSocket === 'undefined') return
  const code = shopCode.value
  const gen = ++_gen
  let ticket = null, gone = false
  try {
    const body = JSON.stringify({ by: deviceName.value || '', byId: actorId() })   // 在席の名前（オーナーは端末名）
    ticket = (await apiFetch(`/store/${code}/feed/ticket`, { method: 'POST', body }))?.ticket
  } catch (e) { gone = e?.status === 404 || e?.status === 401 }
  if (gen !== _gen || !_wanted) return
  // 404 ＝ この接続をまだ持たない Worker、401 ＝ ログインが切れた: つなぎ直さない（次に画面へ戻ったときにもう一度）
  if (!ticket) { if (!gone) _scheduleRetry(); return }
  let ws
  try { ws = new WebSocket(`${WS_BASE}/store/${code}/feed?t=${encodeURIComponent(ticket)}`) } catch (_) { _scheduleRetry(); return }
  _ws = ws
  ws.onmessage = ev => {
    let m
    try { m = JSON.parse(ev.data) } catch (_) { return }   // "pong" など
    if (m?.type === 'hello') {
      // つながった（つなぎ直した）: 切れていた間の変更を取りこぼさないよう読み直す
      _tries = 0
      feedLive.value = true
      feedPresence.value = m.presence === true
      _queue([...Object.keys(PULL), ..._listeners.keys()])
    } else if (m?.type === 'changed' && Array.isArray(m.kinds)) {
      _queue(m.kinds)
    }
  }
  ws.onopen = () => {
    clearInterval(_ping)
    _ping = setInterval(() => { try { ws.send('ping') } catch (_) {} }, PING_MS)
  }
  ws.onclose = () => {
    if (_ws !== ws) return
    _ws = null
    feedLive.value = false; feedPresence.value = false
    clearInterval(_ping); _ping = null
    _scheduleRetry()
  }
  ws.onerror = () => {}
}

function _update() {
  const want = !!(isAuthenticated.value && shopCode.value && _visible())
  if (want === _wanted && (want ? (_ws || _retry) : true)) return
  _wanted = want
  _tries = 0
  if (want) _connect()
  else { _gen++; _close() }
}

export function startStoreFeed() {
  if (_started || typeof document === 'undefined') return
  _started = true
  document.addEventListener('visibilitychange', _update)
  _unwatch = watch([isAuthenticated, shopCode], () => { _wanted = false; _gen++; _close(); _update() })
  _update()
}

// テスト用
export function _stopStoreFeed() {
  _wanted = false; _gen++; _close()
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', _update)
  _unwatch?.(); _unwatch = null
  clearTimeout(_pullTimer); _pullTimer = null; _pending.clear()
  _started = false; _tries = 0
}
export const _feedState = () => ({ ws: _ws, wanted: _wanted, tries: _tries })
