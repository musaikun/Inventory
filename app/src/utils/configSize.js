// 品目の設定（店に1つの塊）の大きさ（CAP-001 段1）。
// サーバーの上限 MAX_CONFIG_BYTES（worker/src/constants.js）と同じ値。片方を変えたらもう片方も。
// D1 の1行は 2MB まで。変更履歴の分と余裕を残して 1.5MB で止める。
export const CONFIG_LIMIT_BYTES = 1_500_000
/** これを超えたら知らせる（上限の7割） */
export const CONFIG_WARN_RATIO = 0.7

const _enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null

/** JSON にしたときの UTF-8 のバイト数 */
export function configByteLength(cfg) {
  const s = JSON.stringify(cfg ?? {})
  return _enc ? _enc.encode(s).length : s.length * 3
}

/** { bytes, ratio, warn, over } */
export function configUsage(cfg) {
  const bytes = configByteLength(cfg)
  const ratio = bytes / CONFIG_LIMIT_BYTES
  return { bytes, ratio, warn: ratio >= CONFIG_WARN_RATIO, over: bytes > CONFIG_LIMIT_BYTES }
}
