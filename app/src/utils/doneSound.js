/**
 * 済んだときの音（端末で作る・ファイルを持たない）。User 2026-12-06:「しゅぽっ」「カチッ」のような短く乾いた音。
 * 余韻を残さず 0.1 秒ほどで消える。kind は聴き比べ用に残す（既定は click・User 2026-12-06）
 *  - pop  : 息の抜ける短いノイズ ＋ 高い音から一気に下がる「ぽっ」
 *  - click: 高いところだけのノイズを一瞬（「カチッ」）
 *  - tick : click を少し低く柔らかく（「コツッ」）
 */
function _noise(ctx, dur) {
  const n = Math.max(1, Math.floor(ctx.sampleRate * dur))
  const buf = ctx.createBuffer(1, n, ctx.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1
  const s = ctx.createBufferSource(); s.buffer = buf
  return s
}

function _env(ctx, t, peak, decay) {
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(peak, t + 0.002)
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay)
  return g
}

function _click(ctx, t, { freq = 3800, q = 1.2, peak = 0.9, decay = 0.022 } = {}) {
  const s = _noise(ctx, decay + 0.01)
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q
  const g = _env(ctx, t, peak, decay)
  s.connect(f); f.connect(g); g.connect(ctx.destination)
  s.start(t); s.stop(t + decay + 0.01)
}

function _pop(ctx, t, { from = 1500, to = 260, peak = 0.55 } = {}) {
  // 「しゅ」: 高めのノイズをごく短く
  const s = _noise(ctx, 0.04)
  const hf = ctx.createBiquadFilter(); hf.type = 'highpass'; hf.frequency.value = 2400
  const sg = _env(ctx, t, 0.12, 0.035)
  s.connect(hf); hf.connect(sg); sg.connect(ctx.destination)
  s.start(t); s.stop(t + 0.04)
  // 「ぽっ」: 音の高さを一気に落とす
  const tp = t + 0.022
  const o = ctx.createOscillator(); o.type = 'sine'
  o.frequency.setValueAtTime(from, tp)
  o.frequency.exponentialRampToValueAtTime(to, tp + 0.045)
  const og = _env(ctx, tp, peak, 0.07)
  o.connect(og); og.connect(ctx.destination)
  o.start(tp); o.stop(tp + 0.08)
}

export function scheduleDoneSound(ctx, t0, { all = false, kind = 'click' } = {}) {
  const one = (t, hi) => {
    if (kind === 'click') _click(ctx, t, { freq: hi ? 5200 : 3800 })
    else if (kind === 'tick') _click(ctx, t, { freq: hi ? 2600 : 1900, q: 2.5, decay: 0.03, peak: 1.8 })
    else _pop(ctx, t, hi ? { from: 2100, to: 420 } : {})
  }
  one(t0, false)
  if (all) one(t0 + 0.11, true)   // 全部済んだら、少し高くもう一度
}
