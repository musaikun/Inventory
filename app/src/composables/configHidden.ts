// 品目を隠す・戻す（手で隠す・前回まで入力が無くて自動で隠す・まとめて）と、非表示の候補（D-067）。
// 状態は useConfig の品目リスト（config）。保存は useConfig から受け取る（REF-001 で useConfig から移した）。
// 数（computed）は useConfig を呼ぶたびに作る（移す前と同じ）。
import { computed } from 'vue'
import { serverIso } from '../utils/clock.js'
import type { ItemConfig } from './configTypes.js'

export interface HiddenDeps {
  config: ItemConfig
  save: () => void
}

export function createHiddenOps({ config, save: _save }: HiddenDeps) {
  // ── 手動非表示 ────────────────────────────────────────────────────────────────
  const hiddenSet = computed(() => new Set(config.hiddenItems))
  // 非表示を除いた実効品目数（ホーム進捗の分母用）
  const activeItemCount = computed(() => config.order.reduce((n, i) => n + (hiddenSet.value.has(i) ? 0 : 1), 0))

  function hideItem(name: string, auto = false): void {
    if (!name) return
    if (!config.hiddenItems.includes(name)) config.hiddenItems.push(name)
    if (auto) { if (!config.hiddenAuto.includes(name)) config.hiddenAuto.push(name) }
    else      { const j = config.hiddenAuto.indexOf(name); if (j >= 0) config.hiddenAuto.splice(j, 1) }
    // いつ隠したか。非表示は引き切った左スワイプで確認なしに決まるので、誤操作に
    // 気づいた人が一覧で「直前に隠したもの」から辿れるように時刻を残す。
    // 隠し直したときは新しい時刻で上書きする（一覧の先頭へ来る）。
    config.hiddenAt[name] = serverIso()
    delete config.hideCandidates[name]
    _save()
  }
  // まとめて隠す・戻す（保存は1回）
  function hideItems(names: string[] | null | undefined): number {
    const now = serverIso()
    const hidden = new Set(config.hiddenItems)
    let n = 0
    for (const name of names ?? []) {
      if (!name) continue
      if (!hidden.has(name)) { config.hiddenItems.push(name); hidden.add(name) }
      const j = config.hiddenAuto.indexOf(name); if (j >= 0) config.hiddenAuto.splice(j, 1)
      config.hiddenAt[name] = now; delete config.hideCandidates[name]; n++
    }
    if (n) _save()
    return n
  }
  function unhideItems(names: string[] | null | undefined): number {
    const drop = new Set(names ?? [])
    if (!drop.size) return 0
    const before = config.hiddenItems.length + config.hiddenAuto.length
    config.hiddenItems = config.hiddenItems.filter(n => !drop.has(n))
    config.hiddenAuto = config.hiddenAuto.filter(n => !drop.has(n))
    for (const n of drop) delete config.hiddenAt[n]
    const changed = before - config.hiddenItems.length - config.hiddenAuto.length
    if (changed) _save()
    return changed
  }
  // ── 非表示の候補（D-067）──
  const hideCandidateCount = computed(() => config.order.reduce((n, i) => n + (config.hideCandidates[i] && !hiddenSet.value.has(i) ? 1 : 0), 0))
  function markHideCandidate(name: string, by = ''): boolean {
    if (!config.order.includes(name) || config.hideCandidates[name]) return false
    config.hideCandidates[name] = { by, at: serverIso() }
    _save()
    return true
  }
  function unmarkHideCandidates(names: string[] | null | undefined): number {
    let n = 0
    for (const name of names ?? []) if (config.hideCandidates[name]) { delete config.hideCandidates[name]; n++ }
    if (n) _save()
    return n
  }
  function unhideItem(name: string): void {
    const i = config.hiddenItems.indexOf(name)
    const j = config.hiddenAuto.indexOf(name)
    if (i < 0 && j < 0) return
    if (i >= 0) config.hiddenItems.splice(i, 1)
    if (j >= 0) config.hiddenAuto.splice(j, 1)
    delete config.hiddenAt[name]
    _save()
  }

  return {
    hiddenSet, activeItemCount, hideCandidateCount,
    hideItem, hideItems, unhideItems, unhideItem, markHideCandidate, unmarkHideCandidates,
  }
}
