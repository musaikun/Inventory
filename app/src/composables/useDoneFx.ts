import { ref } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { scheduleDoneSound } from '../utils/doneSound.js'

/**
 * やることを済みにしたときの「済んだ感」（音・ふるえ・User 2026-12-06）。
 * 音は端末ごとに切り替える（既定はオン・設定の「この端末」→「済んだときの音」）。
 * 音は端末で作る短く乾いた音（`utils/doneSound.js`・ファイルを持たない）。鳴らせない端末・環境では何もしない
 */
function _read(): boolean { try { return localStorage.getItem(STORAGE_KEYS.doneSound) !== '0' } catch (_) { return true } }
export const doneSoundOn = ref(_read())
export function setDoneSound(on: unknown): void {
  doneSoundOn.value = !!on
  try { localStorage.setItem(STORAGE_KEYS.doneSound, on ? '1' : '0') } catch (_) { /* 覚えられなくても今は切り替わる */ }
  if (on) playDone()   // 切り替えたときに一度聞かせる
}

declare global {
  interface Window { webkitAudioContext?: typeof AudioContext }
}

let _ctx: AudioContext | null = null
function _audio(): AudioContext | null {
  if (_ctx) return _ctx
  const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null
  if (!AC) return null
  try { _ctx = new AC() } catch (_) { _ctx = null }
  return _ctx
}

/** 済んだときに鳴らす（短く乾いた「カチッ」） */
export function playDone(): void {
  try { navigator.vibrate?.(12) } catch (_) { /* ふるえない端末 */ }
  if (!doneSoundOn.value) return
  const ctx = _audio()
  if (!ctx) return
  try {
    if (ctx.state === 'suspended') ctx.resume?.()
    scheduleDoneSound(ctx, ctx.currentTime + 0.005)
  } catch (_) { /* 鳴らせなくても済みにはなっている */ }
}
