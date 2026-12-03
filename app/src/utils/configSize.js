// 品目の設定の大きさ（CAP-001 段1・段2）。
// サーバーの上限（worker/src/constants.js）と同じ値。片方を変えたらもう片方も。
//   CONFIG_LIMIT_BYTES       … 塊（店に1つの JSON）。D1 の1行は 2MB まで。変更履歴の分と余裕を残す
//   CONFIG_TOTAL_LIMIT_BYTES … 組み立てた設定全体。端末が丸ごと持つ（localStorage は約5MB・他の保存と合計）
// 品目ごとの表を行へ分けた店（サーバーの GET が _split: true）では、塊に残るのは表を除いた分だけ。
export const CONFIG_LIMIT_BYTES = 1_500_000
export const CONFIG_TOTAL_LIMIT_BYTES = 3_000_000
/** これを超えたら知らせる（上限の7割） */
export const CONFIG_WARN_RATIO = 0.7
/** 行へ分ける表（worker/src/configStore.js の NAME_MAPS・ID_MAPS と同じ） */
export const SPLIT_KEYS = [
  'units', 'prices', 'categories', 'codes', 'prevMonths', 'lotSizes', 'packs', 'images',
  'reorderPoints', 'replenishTargets', 'itemAdded', 'hiddenAt',
  'tagsA', 'tagsB', 'tagsR', 'tagsArchiveA', 'tagsArchiveB', 'tagsArchiveR', 'itemIds', 'items',
]

const _enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null
const _bytes = s => (_enc ? _enc.encode(s).length : s.length * 3)

/** JSON にしたときの UTF-8 のバイト数 */
export function configByteLength(cfg) {
  return _bytes(JSON.stringify(cfg ?? {}))
}

/** 行へ分けた店で、塊に残る分のバイト数 */
export function configBlobByteLength(cfg) {
  const rest = { ...(cfg ?? {}) }
  for (const k of SPLIT_KEYS) if (rest[k] && typeof rest[k] === 'object' && !Array.isArray(rest[k])) rest[k] = {}
  return configByteLength(rest)
}

/** 塊と全体のうち、上限に近い方の割合 */
export function configRatio(blobBytes, totalBytes) {
  return Math.max(blobBytes / CONFIG_LIMIT_BYTES, totalBytes / CONFIG_TOTAL_LIMIT_BYTES)
}

/** { bytes, ratio, warn, over } */
export function configUsage(cfg, { split = false } = {}) {
  const bytes = configByteLength(cfg)
  const blob = split ? configBlobByteLength(cfg) : bytes
  const ratio = configRatio(blob, bytes)
  return { bytes, ratio, warn: ratio >= CONFIG_WARN_RATIO, over: ratio > 1 }
}
