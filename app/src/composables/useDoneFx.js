import { ref } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

/**
 * やることを済みにしたときの「済んだ感」（音・ふるえ・User 2026-12-06）。
 * 音は端末ごとに切り替える（既定はオン・設定の「この端末」→「済んだときの音」）。
 * 音は端末で作る短い和音（ファイルを持たない）。鳴らせない端末・環境では何もしない
 */
function _read() { try { return localStorage.getItem(STORAGE_KEYS.doneSound) !== '0' } catch (_) { return true } }
export const doneSoundOn = ref(_read())
export function setDoneSound(on) {
  doneSoundOn.value = !!on
  try { localStorage.setItem(STORAGE_KEYS.doneSound, on ? '1' : '0') } catch (_) { /* 覚えられなくても今は切り替わる */ }
  if (on) playDone()   // 切り替えたときに一度聞かせる
}

let _ctx = null
function _audio() {
  if (_ctx) return _ctx
  const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null
  if (!AC) return null
  try { _ctx = new AC() } catch (_) { _ctx = null }
  return _ctx
}

/** 済んだときに鳴らす（ド・ミ・ソを短く重ねる）。全部済んだときは高いドを足す */
export function playDone({ all = false } = {}) {
  try { navigator.vibrate?.(all ? [18, 60, 28] : 16) } catch (_) { /* ふるえない端末 */ }
  if (!doneSoundOn.value) return
  const ctx = _audio()
  if (!ctx) return
  try {
    if (ctx.state === 'suspended') ctx.resume?.()
    const t0 = ctx.currentTime + 0.01
    const notes = all ? [1046.5, 1318.5, 1568, 2093] : [1046.5, 1318.5, 1568]
    notes.forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain()
      o.type = 'sine'; o.frequency.value = f
      const t = t0 + i * 0.07
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.015)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38)
      o.connect(g); g.connect(ctx.destination)
      o.start(t); o.stop(t + 0.4)
    })
  } catch (_) { /* 鳴らせなくても済みにはなっている */ }
}
