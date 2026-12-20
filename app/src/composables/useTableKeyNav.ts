// 表の行をキーで移る・次／前の品目（InventoryTable から移した → REF-001）。
// 入力の確認から次の品目へ進むのにも使う。閉じたグループの品目は飛ばす。
// 2つのグループに出る品目（多ロケーション）は品目名で1回だけ数える。
import type { Ref } from 'vue'
import type { ItemRow, TableRow } from './useInventoryRows.js'

export interface TableKeyNavSource {
  rows: Ref<TableRow[]>
  isRowVisible: (row: ItemRow) => boolean
  /** Enter・空白で、その行を押したのと同じにする */
  activate: (item: string) => void
}

export function useTableKeyNav(src: TableKeyNavSource) {
  function getVisibleItems(): string[] {
    const seen = new Set<string>()
    const out: string[] = []
    for (const r of src.rows.value) {
      if (r.type !== 'item' || !src.isRowVisible(r)) continue
      if (seen.has(r.item)) continue
      seen.add(r.item)
      out.push(r.item)
    }
    return out
  }

  function getNextVisibleItem(currentItem: unknown): string | null {
    const list = getVisibleItems()
    const idx = typeof currentItem === 'string' ? list.indexOf(currentItem) : -1
    return (idx >= 0 && idx < list.length - 1) ? (list[idx + 1] ?? null) : null
  }

  function getPrevVisibleItem(currentItem: unknown): string | null {
    const list = getVisibleItems()
    const idx = typeof currentItem === 'string' ? list.indexOf(currentItem) : -1
    return (idx > 0) ? (list[idx - 1] ?? null) : null
  }

  function _focusRow(item: string): void {
    const els = document.querySelectorAll<HTMLElement>('.item-row[tabindex="0"]')
    for (const el of els) {
      if (el.dataset.item === item) {
        el.focus()
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        return
      }
    }
  }

  // 読み取り専用でも行はタップできる（履歴の品目一覧から変更履歴を開く）。
  // 移動と tap しか行わないので readOnly でも塞がない。
  function onRowKeydown(e: KeyboardEvent, item: string): void {
    switch (e.key) {
      case 'Enter':
      case ' ':
        e.preventDefault()
        src.activate(item)
        break
      case 'ArrowDown':
        e.preventDefault()
        { const next = getNextVisibleItem(item); if (next) _focusRow(next) }
        break
      case 'ArrowUp':
        e.preventDefault()
        { const prev = getPrevVisibleItem(item); if (prev) _focusRow(prev) }
        break
      case 'Tab':
        e.preventDefault()
        if (e.shiftKey) {
          const prev = getPrevVisibleItem(item); if (prev) _focusRow(prev)
        } else {
          const next = getNextVisibleItem(item); if (next) _focusRow(next)
        }
        break
    }
  }

  return { getVisibleItems, getNextVisibleItem, getPrevVisibleItem, onRowKeydown }
}
