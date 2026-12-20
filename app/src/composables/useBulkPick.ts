// 長押しでまとめて（棚卸だけ・User 2026-12-05・InventoryTable から移した → REF-001）。
// 長押し → 何をまとめてするか選ぶ → 品目を押して選ぶ → 下の帯で決める。長押しした品目は最初から選んである。
// 指が少しでも動いたら長押しにしない（縦のスクロール・左右に払うと取り違えない）
import { computed, onUnmounted, ref, watch } from 'vue'
import { useLayerWhile } from './useEscapeKey.js'

export type BulkAction = 'zero' | 'qty' | 'later' | 'candidate'
export interface BulkPicking { action: BulkAction, picked: Set<string> }

export const BULK: ReadonlyArray<{ k: BulkAction, label: string, verb: string }> = [
  { k: 'zero', label: '0 にする', verb: 'を 0 にする' },
  { k: 'qty', label: '数を入れる', verb: 'に数を入れる' },
  { k: 'later', label: 'あとで数える', verb: 'をあとで数える' },
  { k: 'candidate', label: '非表示の候補にする', verb: 'を非表示の候補にする' },
]

export interface BulkPickSource {
  /** 長押しで選べるか（棚卸の払う操作が使えるとき） */
  enabled: () => boolean
  /** 長押しになったら、払いかけた行を戻す */
  resetSwipe: () => void
  /** 帯で決めた */
  run: (payload: { action: BulkAction, items: string[] }) => void
}

const LONG_MS = 500

export function useBulkPick(src: BulkPickSource) {
  const bulkMenu = ref<string | null>(null)   // 長押しした品目（操作を選ぶシートを出している）
  const bulk = ref<BulkPicking | null>(null)
  const bulkVerb = computed(() => BULK.find(b => b.k === bulk.value?.action)?.verb ?? '')
  let _lpT: ReturnType<typeof setTimeout> | undefined
  let _lpX = 0, _lpY = 0, _lpFired = false

  function lpStart(e: TouchEvent, item: string): void {
    if (!src.enabled() || bulk.value || bulkMenu.value) return
    const t = e.changedTouches?.[0]
    if (!t) return
    _lpX = t.clientX; _lpY = t.clientY; _lpFired = false
    clearTimeout(_lpT)
    _lpT = setTimeout(() => { _lpT = undefined; _lpFired = true; src.resetSwipe(); navigator.vibrate?.(12); bulkMenu.value = item }, LONG_MS)
  }
  function lpMove(e: TouchEvent): void {
    if (!_lpT) return
    const t = e.changedTouches?.[0]
    if (t && (Math.abs(t.clientX - _lpX) > 8 || Math.abs(t.clientY - _lpY) > 8)) { clearTimeout(_lpT); _lpT = undefined }
  }
  function lpEnd(): void { clearTimeout(_lpT); _lpT = undefined; if (_lpFired) setTimeout(() => { _lpFired = false }, 350) }   // 離した直後の click だけ捨てる
  /** 長押しの指を離したときの click なら true（その click は捨てる） */
  function consumeLongPressClick(): boolean {
    if (!_lpFired) return false
    _lpFired = false
    return true
  }
  // PC の右クリック・Android の長押しで来る contextmenu（タッチの長押しで開いていれば重ねない）
  function onRowContext(e: MouseEvent, item: string): void {
    if (!src.enabled() || bulk.value) return
    e.preventDefault()
    if (!bulkMenu.value) bulkMenu.value = item
  }
  function pickBulk(k: BulkAction): void { const it = bulkMenu.value; bulkMenu.value = null; if (it) bulk.value = { action: k, picked: new Set([it]) } }
  function toggleBulk(item: string): void {
    if (!bulk.value) return
    const s = new Set(bulk.value.picked)
    if (s.has(item)) s.delete(item)
    else s.add(item)
    bulk.value = { ...bulk.value, picked: s }
  }
  function runBulk(): void {
    const b = bulk.value
    if (!b?.picked.size) return
    bulk.value = null
    src.run({ action: b.action, items: [...b.picked] })
  }
  useLayerWhile(() => bulkMenu.value, () => { bulkMenu.value = null })
  useLayerWhile(() => bulk.value, () => { bulk.value = null })
  watch(src.enabled, on => { if (!on) { bulk.value = null; bulkMenu.value = null } })
  onUnmounted(() => clearTimeout(_lpT))

  return { bulkMenu, bulk, bulkVerb, lpStart, lpMove, lpEnd, consumeLongPressClick, onRowContext, pickBulk, toggleBulk, runBulk }
}
