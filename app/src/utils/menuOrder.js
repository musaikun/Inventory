import { STORAGE_KEYS } from './storageKeys.js'

/**
 * メニューのアイコンの並び（端末ごと・User 2026-12-07）。key の配列で覚える。
 * 覚えた並びに無いもの（あとで増えたメニュー・権限で出るようになったもの）は、決まりの並びのまま後ろに続ける
 */
export function readMenuOrder() {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEYS.menuOrder) || '[]')
    return Array.isArray(v) ? v.filter(k => typeof k === 'string') : []
  } catch (_) { return [] }
}
export function writeMenuOrder(keys) {
  try {
    if (keys?.length) localStorage.setItem(STORAGE_KEYS.menuOrder, JSON.stringify(keys))
    else localStorage.removeItem(STORAGE_KEYS.menuOrder)
  } catch (_) { /* 覚えられなくても今は並ぶ */ }
}
/** @template {{ key: string }} T @param {T[]} list @param {string[]} order @returns {T[]} */
export function applyMenuOrder(list, order) {
  if (!order?.length) return list
  const at = new Map(order.map((k, i) => [k, i]))
  const known = list.filter(s => at.has(s.key)).sort((a, b) => at.get(a.key) - at.get(b.key))
  return [...known, ...list.filter(s => !at.has(s.key))]
}
/** keys の中で from を to の位置へ動かした新しい配列 */
export function moveKey(keys, from, to) {
  const i = keys.indexOf(from), j = keys.indexOf(to)
  if (i < 0 || j < 0 || i === j) return keys
  const out = [...keys]
  out.splice(i, 1)
  out.splice(j, 0, from)
  return out
}
