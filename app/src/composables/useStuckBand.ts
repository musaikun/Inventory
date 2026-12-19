// 開いているグループの帯を上に固定する（User決定 2026-10-17・InventoryTable から移した → REF-001）。
// 見出しの下へ隠れた「開いている」グループの帯を、表の見出しのすぐ下に重ねて出す。
// 次のグループの帯が下から来たら、その分だけ押し上げる（連絡先アプリの「あ・か・さ」と同じ）。
import { nextTick, onUnmounted, ref, watch, type Ref } from 'vue'
import type { GroupRow, TableRow } from './useInventoryRows.js'

export interface StuckBand { row: GroupRow, push: number }

export interface StuckBandSource {
  /** 帯を固定するか（高さの決まった表で、グループにする並びのときだけ） */
  active: () => boolean
  rows: Ref<TableRow[]>
  isGroupExpanded: (row: GroupRow) => boolean
  toggleGroup: (row: GroupRow) => void
}

const STUCK_H = 38        // 帯の高さ（押し上げの目安）

export function useStuckBand(src: StuckBandSource) {
  const scrollRef = ref<HTMLElement | null>(null)
  const theadH = ref(0)
  const stuck = ref<StuckBand | null>(null)
  let _stickRaf = 0

  function _computeStuck(): void {
    _stickRaf = 0
    const el = scrollRef.value
    if (!el || !src.active()) { stuck.value = null; return }
    const top = el.getBoundingClientRect().top
    theadH.value = el.querySelector('thead')?.getBoundingClientRect().height ?? 0
    const line = top + theadH.value
    const heads = [...el.querySelectorAll<HTMLElement>('tr.group-header-row')]
    let cur = -1
    for (const [i, head] of heads.entries()) {
      if (head.getBoundingClientRect().top < line - 1) cur = i
      else break
    }
    const label = heads[cur]?.dataset.glabel
    const row = label != null ? src.rows.value.find((r): r is GroupRow => r.type === 'group-header' && r.label === label) : undefined
    if (!row || !src.isGroupExpanded(row)) { stuck.value = null; return }
    const next = heads[cur + 1]
    const gap = next ? next.getBoundingClientRect().top - line : Infinity
    stuck.value = { row, push: Math.min(0, gap - STUCK_H) }
  }
  function onScrollStick(): void { if (!_stickRaf) _stickRaf = requestAnimationFrame(_computeStuck) }

  // 帯を押すとそのグループを閉じ、閉じた帯が見出しのすぐ下に来るまで戻す
  async function closeStuck(): Promise<void> {
    const row = stuck.value?.row
    if (!row) return
    src.toggleGroup(row)
    await nextTick()
    const el = scrollRef.value
    const head = el?.querySelector(`tr.group-header-row[data-glabel="${CSS.escape(row.label)}"]`)
    if (el && head) el.scrollTop += head.getBoundingClientRect().top - el.getBoundingClientRect().top - theadH.value
    _computeStuck()
  }

  // 開閉・並べ方・中身が変わったら、固定する帯を選び直す
  watch([src.rows, src.active], () => nextTick(_computeStuck), { deep: false })
  onUnmounted(() => { if (_stickRaf) cancelAnimationFrame(_stickRaf) })

  return { scrollRef, theadH, stuck, onScrollStick, closeStuck }
}
