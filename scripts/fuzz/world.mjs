// でたらめ操作テストの世界: 仮想の時計・端末（localStorage）・回線（切れる・届く順）・ルーム（本物の RoomDO）。
// 製品のコードは esbuild で束ね、使う外の物（時計・通信・保存）を引数で渡して動かす。タブごとに別の実体になる。
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const esbuild = createRequire(ROOT + 'app/package.json')('esbuild')
const GLOBALS = ['localStorage', 'sessionStorage', 'WebSocket', 'document', 'window', 'fetch', 'Date', 'Math', 'crypto',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'navigator', 'history', 'location']

async function bundle(entry) {
  const r = await esbuild.build({
    entryPoints: [ROOT + entry], bundle: true, write: false, format: 'iife', globalName: '__out', platform: 'neutral', target: 'es2022',
    alias: { vue: ROOT + 'app/node_modules/vue/dist/vue.runtime.esm-bundler.js' }, logLevel: 'error', external: ['cloudflare:*'],
    mainFields: ['module', 'main'], conditions: ['import', 'browser'], loader: { '.css': 'empty' },
    define: {
      'import.meta.env': '{"VITE_SYNC_WORKER_URL":"wss://fuzz.test","MODE":"test","DEV":false,"PROD":true}',
      'process.env.NODE_ENV': '"production"', __APP_VERSION__: '"fuzz"', __BUILD_SHA__: '"fuzz"',
      __VUE_OPTIONS_API__: 'false', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
  })
  return new Function(...GLOBALS, `${r.outputFiles[0].text}\nreturn __out`)
}
let _code
export const loadCode = () => (_code ??= Promise.all([bundle('scripts/fuzz/client.mjs'), bundle('worker/src/RoomDO.ts')]))

/** 種から決まる乱数（mulberry32） */
export function rng(seed) {
  let a = seed >>> 0
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

const START = Date.UTC(2026, 0, 5, 3, 0, 0)   // 日本時間の昼。日付をまたがない
const CODE = 'FUZZAB', TOKEN = 'tok'
export const SID = 'session-1'
const microtasks = () => new Promise((r) => setImmediate(r))

export class World {
  constructor([client, worker], seed) {
    this.clientCode = client; this.now = START; this.timers = []; this.tid = 0; this.tabs = []; this.devices = []; this.socks = []
    this.random = rng(seed ^ 0x5eed)
    this.store = new Map(Object.entries({ hostToken: TOKEN, shopCode: CODE }))
    this.roomEnv = this._env(null)
    this.RoomDO = worker(...GLOBALS.map((g) => this.roomEnv[g])).RoomDO
    this.wake()
  }

  // ── ルーム ──
  /** ルームが休止から戻る（メモリの中身は無くなり、保存と接続だけが残る） */
  wake() {
    const s = this.store
    const pick = (p) => [...s.keys()].filter((k) => k.startsWith(p)).sort()
    const storage = {
      get: async (k) => structuredClone(Array.isArray(k) ? new Map(k.filter((x) => s.has(x)).map((x) => [x, s.get(x)])) : s.get(k)),
      put: async (k, v) => { if (typeof k === 'object') for (const [x, y] of Object.entries(k)) s.set(x, structuredClone(y)); else s.set(k, structuredClone(v)) },
      delete: async (k) => { let n = 0; for (const x of [].concat(k)) if (s.delete(x)) n++; return n },
      list: async ({ prefix = '', reverse = false, limit = Infinity } = {}) => {
        const ks = pick(prefix); if (reverse) ks.reverse()
        return new Map(ks.slice(0, Number.isFinite(limit) ? limit : ks.length).map((k) => [k, structuredClone(s.get(k))]))
      },
      setAlarm: async () => {}, getAlarm: async () => null, deleteAlarm: async () => {}, deleteAll: async () => s.clear(),
    }
    this.room = new this.RoomDO({ storage, getWebSockets: () => this.socks.filter((c) => c.accepted && !c.serverClosed).map((c) => c.server) }, {})
  }
  roomInventory() { return Object.fromEntries(Object.entries(this.store.get('inventory') ?? {}).map(([k, v]) => [k, v.qty])) }

  // ── 外の物 ──
  _env(tab) {
    const w = this
    const nowMs = () => w.now
    class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(nowMs()) } static now() { return nowMs() } }
    const FakeMath = Object.create(Math, { random: { value: w.random } })
    const uuid = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(w.random() * 16).toString(16))
    const timer = (every) => (fn, ms = 0) => { const id = ++w.tid; w.timers.push({ id, at: w.now + Math.max(0, ms), fn, tab, every: every ? Math.max(1, ms) : 0 }); return id }
    const clear = (id) => { w.timers = w.timers.filter((t) => t.id !== id) }
    const listeners = {}
    const target = { addEventListener: (k, f) => { (listeners[k] ??= []).push(f) }, removeEventListener: () => {}, dispatchEvent: () => true }
    const store = (m, onSet) => ({
      getItem: (k) => m.get(k) ?? null, removeItem: (k) => { m.delete(k) },
      setItem: (k, v) => { m.set(k, String(v)); onSet?.(k, String(v)) }, get length() { return m.size }, key: (i) => [...m.keys()][i] ?? null,
    })
    const location = { href: 'https://fuzz.test/', search: '', pathname: '/', hash: '', origin: 'https://fuzz.test' }
    return {
      listeners, localStorage: store(tab?.device.data ?? new Map(), (k, v) => w._stored(tab, k, v)), sessionStorage: store(new Map()),
      WebSocket: tab ? w._socketClass(tab) : { OPEN: 1 }, document: { ...target, visibilityState: 'visible' }, window: { ...target, location },
      fetch: () => Promise.reject(new Error('この世界に D1 は無い')), Date: FakeDate, Math: FakeMath,
      crypto: { randomUUID: uuid, subtle: crypto.subtle, getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(w.random() * 256); return a } },
      setTimeout: timer(false), clearTimeout: clear, setInterval: timer(true), clearInterval: clear, navigator: { onLine: true, userAgent: 'fuzz' },
      history: { state: null, replaceState: () => {}, pushState: () => {} }, location,
    }
  }
  _stored(tab, key, value) {
    if (key !== tab.device.inventoryKey) return
    for (const t of this.tabs) if (t !== tab && t.device === tab.device) t.storage.push(value)
  }

  // ── 端末とタブ ──
  device(role, name) {
    const d = { role, name, data: new Map(), id: `dev-${name}` }
    this.devices.push(d)
    return d
  }
  async openTab(device, { first = false, online = true } = {}) {
    const tab = { device, online, stalled: false, storage: [], sock: null, seen: {} }
    const env = this._env(tab)
    if (!device.inventoryKey) {
      const k = this.keys ??= this._keys()
      device.inventoryKey = k.inventory
      device.data.set(k.deviceId, device.id); device.data.set(k.deviceName, device.name)
      if (device.role === 'host') { device.data.set(k.shopCode, CODE); device.data.set(k.hostTokenPrefix + CODE, TOKEN) }
    }
    tab.env = env
    tab.app = this.clientCode(...GLOBALS.map((g) => env[g]))
    this.tabs.push(tab)
    tab.app.open({ role: device.role, sid: SID, code: CODE, first })
    await microtasks()
    return tab
  }
  _keys() {
    const env = this._env({ device: { data: new Map() } })
    const k = this.clientCode(...GLOBALS.map((g) => env[g])).keys
    this.timers = []
    return k
  }
  closeTab(tab) {
    this.tabs = this.tabs.filter((t) => t !== tab)
    this.timers = this.timers.filter((t) => t.tab !== tab)
    if (tab.sock) this._drop(tab.sock, 1)   // 正常に閉じるので、送った分は届く
  }

  // ── 回線 ──
  _socketClass(tab) {
    const w = this
    return class {
      static CONNECTING = 0
      static OPEN = 1
      static CLOSING = 2
      static CLOSED = 3
      constructor() {
        this.readyState = 0
        const c = this.c = { tab, client: this, up: [], down: [], accepted: false, serverClosed: false, dead: !tab.online || tab.stalled, attachment: null }
        c.server = {
          serializeAttachment: (v) => { c.attachment = structuredClone(v) }, deserializeAttachment: () => structuredClone(c.attachment),
          send: (d) => { if (c.serverClosed) throw new Error('closed'); if (!c.dead) c.down.push({ data: d }) },
          close: () => { if (c.serverClosed) return; c.serverClosed = true; if (!c.dead) c.down.push({ close: true }) },
        }
        tab.sock = c
        w.socks.push(c)
        c.down.push(c.dead ? { fail: true } : { open: true })
      }
      send(d) { if (this.readyState === 1 && !this.c.dead) this.c.up.push({ data: d }) }
      close() { if (this.readyState >= 2) return; this.readyState = 2; const c = this.c; c.down = [{ close: true }]; if (!c.dead) c.up.push({ close: true }) }
    }
  }
  /** 回線が落ちる。送りかけは先頭から keep（0〜1）の割合だけ届く */
  _drop(c, keep) {
    c.up = c.up.slice(0, Math.floor(c.up.length * keep + 1e-9)); c.up.push({ close: true })
    c.down = []; c.dead = true
  }
  async cut(tab, keep) {
    if (!tab.online) return false
    tab.online = false; tab.stalled = false
    await this._hangUp(tab, keep)
    return true
  }
  /** 電波だけが死ぬ。端末はつながっているつもりで送り続ける（気づくのは restore・cut のとき） */
  stall(tab, keep) {
    if (!tab.online || tab.stalled || tab.sock?.client.readyState !== 1) return false
    tab.stalled = true
    this._drop(tab.sock, keep)
    return true
  }
  async restore(tab) {
    if (tab.online && !tab.stalled) return false
    const was = tab.stalled
    tab.online = true; tab.stalled = false
    if (was) await this._hangUp(tab, 1)
    return true
  }
  async _hangUp(tab, keep) {
    const c = tab.sock
    if (!c || c.client.readyState === 3) return
    if (!c.dead) this._drop(c, keep)
    c.down = [{ close: true }]
    await this._down(c)
  }
  async _down(c) {
    const m = c.down.shift(), ws = c.client
    if (!this.tabs.includes(c.tab)) { c.down = []; return }
    if (m.open) { if (ws.readyState === 0) { ws.readyState = 1; c.accepted = true; ws.onopen?.({}) } }
    else if (m.fail) { ws.readyState = 3; ws.onerror?.({}); ws.onclose?.({ code: 1006 }) }
    else if (m.close) { if (ws.readyState !== 3) { ws.readyState = 3; c.up.push({ close: true }); ws.onclose?.({ code: 1000 }) } }
    else if (ws.readyState === 1) ws.onmessage?.({ data: m.data })
    await microtasks()
  }
  async _up(c) {
    const m = c.up.shift()
    if (c.serverClosed || !c.accepted) return
    if (m.close) { c.serverClosed = true; await this.room.webSocketClose(c.server, 1000, '') }
    else await this.room.webSocketMessage(c.server, m.data)   // DO は保存を待つ間に次を受けないので、1件ずつ終える
    await microtasks()
  }

  // ── 進める ──
  /** 届くのを待っている物（接続ごとに順番どおり。どの接続から届くかは自由） */
  waiting() {
    const out = []
    for (const c of this.socks) {
      if (c.up.length) out.push(() => this._up(c))
      if (c.down.length) out.push(() => this._down(c))
    }
    for (const t of this.tabs) if (t.storage.length) out.push(async () => { t.app.onStorage(t.storage.shift()); await microtasks() })
    return out
  }
  async advance(ms) {
    const until = this.now + ms
    for (;;) {
      const t = this.timers.filter((x) => x.at <= until).sort((a, b) => a.at - b.at || a.id - b.id)[0]
      if (!t) break
      this.now = Math.max(this.now, t.at)
      if (t.every) t.at += t.every; else this.timers = this.timers.filter((x) => x !== t)
      t.fn()
      await microtasks()
    }
    this.now = until
  }
  /** 時間が経つ。送った物は遅くとも2秒で届く（それより長い途絶は stall で起こす） */
  async pass(ms, x) {
    const LAG = 2000
    if (ms > LAG) {
      const r = rng(Math.floor(x * 2 ** 32))
      await this.advance(Math.floor(r() * LAG))
      for (let q; (q = this.waiting()).length;) { await q[Math.floor(r() * q.length)](); this.now++ }
      ms -= LAG
    }
    await this.advance(ms)
  }
  async deliverAll() {
    for (let n = 0; n < 5000; n++) { const q = this.waiting(); if (!q.length) return; await q[0](); this.now++ }
    throw new Error('届くメッセージが尽きない（無限にやり取りしている）')
  }
  /** 画面に戻る（切れていればすぐつなぎ直す） */
  async visible(tab) { for (const f of tab.env.listeners.visibilitychange ?? []) f(); await microtasks() }
}
