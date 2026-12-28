// エラーの報告（OBS-001・User決定 2026-12-03「エラーも集めたい」・D-057）。
// 画面で起きたエラーを、外部のサービスではなく自前の Worker（POST /errors）へ送る。
// 送るのは 種類・文面・呼び出しの跡・画面の場所（? 以降なし）・アプリの版 だけ。入力の中身・品目・数は送らない。
// 同じエラーはこの画面を開いている間1回だけ、1回の起動で20件まで。少しためてまとめて送る。届かなくても何もしない。
import { HTTP_BASE, setApiErrorReporter } from './api.js'
import { STORAGE_KEYS } from './storageKeys.js'
import type { App } from 'vue'
import { isRecord } from '../composables/configShape.js'

interface ErrorEntry { kind: string; message: string; stack: string; path: string; version: string }

const MAX_PER_LOAD = 20
const FLUSH_MS = 2000
const IGNORE = [/ResizeObserver loop/i, /^Script error\.?$/i]   // ブラウザの無害な知らせ・中身の読めない他所のスクリプト
let _sent = 0
const _seen = new Set()
let _queue: ErrorEntry[] = []
let _timer: ReturnType<typeof setTimeout> | undefined

const _version = () => {
  const v = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : ''
  const sha = typeof __BUILD_SHA__ !== 'undefined' ? __BUILD_SHA__ : ''
  return sha ? `${v} (${sha})` : v
}
// 送る前にも伏せる（サーバーでも伏せる）: トークン・メール・長い数字・問い合わせ
export function scrubText(s: unknown): string {
  return String(s ?? '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '<token>')
    .replace(/\b\d{6,}\b/g, '<num>')
    .replace(/\?[^\s)'"]*/g, '')
}

/** 送る文と stack（個人の情報は消す・長さを切る） */
function _describe(err: unknown, extra: unknown): { message: string, stack: string } {
  const e = isRecord(err) || err instanceof Error ? err : null
  const name = e && 'name' in e ? e.name : undefined
  const text = e && 'message' in e ? e.message : undefined
  const message = scrubText(`${name && name !== 'Error' ? `${name}: ` : ''}${text ?? err ?? ''}${extra ? ` [${extra}]` : ''}`).slice(0, 500).trim()
  const stack = scrubText((e && 'stack' in e ? e.stack : undefined) ?? '').slice(0, 2000)
  return { message, stack }
}

/** 画面の場所（? 以降は送らない） */
const _path = (): string => (typeof location !== 'undefined' ? location.pathname + location.hash.split('?')[0] : '').slice(0, 200)

/** エラーを1件ためる。kind: error | rejection | vue | api */
export function reportError(kind: string, err: unknown, extra: unknown = ''): void {
  try {
    if (!HTTP_BASE || _sent >= MAX_PER_LOAD) return
    const { message, stack } = _describe(err, extra)
    if (!message || IGNORE.some(r => r.test(message))) return
    const key = `${kind}|${message}|${stack.split('\n')[1] ?? ''}`
    if (_seen.has(key)) return
    _seen.add(key)
    _sent++
    _queue.push({ kind, message, stack, path: _path(), version: _version() })
    if (!_timer) _timer = setTimeout(flushErrors, FLUSH_MS)
  } catch { /* 報告で壊さない */ }
}

/** ためたエラーを送る（画面を閉じるときも呼ぶ） */
export function flushErrors(): void {
  clearTimeout(_timer); _timer = undefined
  if (!_queue.length) return
  const errors = _queue.splice(0, 10)
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    let token: string | null = null
    try { token = localStorage.getItem(STORAGE_KEYS.authToken) } catch { /* 端末に保存できない・読めないときは諦める */ }
    if (token) headers.Authorization = `Bearer ${token}`   // どの店で起きたか（店の削除で消せるように）
    fetch(`${HTTP_BASE}/errors`, { method: 'POST', headers, body: JSON.stringify({ errors }), keepalive: true }).catch(() => {})
  } catch { /* 送れなくても何もしない */ }
  if (_queue.length) _timer = setTimeout(flushErrors, FLUSH_MS)
}

/** 画面全体のエラーを拾う（main.ts で1回） */
export function installErrorReporting(app?: App | null): void {
  if (typeof window === 'undefined') return
  setApiErrorReporter(reportError)
  window.addEventListener('error', e => {
    // 画像・スクリプトの読み込み失敗（target が要素）は message が無い
    if (e?.error || e?.message) reportError('error', e.error ?? { message: e.message, stack: e.filename ? `at ${e.filename}:${e.lineno}:${e.colno}` : '' })
  })
  window.addEventListener('unhandledrejection', e => reportError('rejection', e?.reason))
  window.addEventListener('pagehide', flushErrors)
  if (app?.config) {
    const prev = app.config.errorHandler
    app.config.errorHandler = (err, instance, info) => {
      reportError('vue', err, info)
      if (prev) prev(err, instance, info)
      else console.error(err)
    }
  }
}

/** テスト用 */
export function _resetErrorReport(): void { _sent = 0; _seen.clear(); _queue = []; clearTimeout(_timer); _timer = undefined }
