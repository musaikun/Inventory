// 振り分け画面（AxisAssignFocus）の分類先そのものの操作: 1枚だけ足す・消す、まとめて編集（⚙）、名前の変更、並べ替え。
// REF-001 で画面から分けた。
import { ref, nextTick } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import { useListDragReorder } from './useListDragReorder.js'
import type { useConfig } from './useConfig.js'

type ConfigApi = ReturnType<typeof useConfig>

export interface GroupEditDeps extends Pick<ConfigApi,
  'config' | 'addAxisGroup' | 'removeAxisGroup' | 'restoreAxisGroup' | 'renameAxisGroup' | 'setAxisGroupOrder'> {
  activeAxis: Ref<number>
  groups: ComputedRef<string[]>
  defined: ComputedRef<string[]>
  target: ComputedRef<string>
  itemGroups: (item: string) => string[]
  /** 画面の言葉（分類先／場所） */
  G: ComputedRef<string>
  pos: Ref<number>
  clampIndex: (i: number) => number
  stopWheelAtNearest: () => void
  stopGlide: () => void
  setWheelState: (next: 'band' | 'open') => void
  armGhostSwallow: () => void
  disarmGhostSwallow: () => void
  showFlash: (msg: string, item: string) => void
  offerUndo: (msg: string, sub: string, undo: () => void) => void
}

/** 分類先を1枚足す（ホイール隣のレール） */
function _useAddOne(d: GroupEditDeps) {
  const { activeAxis, groups, pos } = d
  // ── 分類先の1枚だけの操作（ホイール隣のレール）────────────────────
  // ⚙ の一括編集は「まとめて直す」場所。振り分けの途中で気づいた1枚は、ここで足す・消す。
  const addOpen = ref(false)
  const newName = ref('')
  const addError = ref('')
  // fromPointer: ホイールの「＋」を指で押したとき（pointerup で開く）。その指の click が
  // 開いたばかりの背景に落ちて即閉じるので、件数と同じく1回だけ食べる（User報告 2026-09-27）。
  function openAdd({ fromPointer = false } = {}): void {
    if (fromPointer === true) d.armGhostSwallow(); else d.disarmGhostSwallow()
    d.stopWheelAtNearest()
    newName.value = ''
    addError.value = ''
    addOpen.value = true   // 開いたら打つ欄へ焦点を移すのは AxisAssignDialog（autofocus）
  }
  function closeAdd(): void { d.disarmGhostSwallow(); addOpen.value = false; newName.value = ''; addError.value = '' }
  function submitNew(): void {
    const n = newName.value.trim()
    if (!n) return
    // addAxisGroup は同名を黙って捨てるため、ここで気づけるようにする
    if (groups.value.includes(n)) { addError.value = 'その名前は既に使われています'; return }
    d.addAxisGroup(activeAxis.value, n)
    closeAdd()
    nextTick(() => {                       // 足した1枚を中央へ持ってくる
      const at = groups.value.indexOf(n)
      if (at >= 0) pos.value = at
      d.setWheelState('open')
    })
    d.showFlash(`${d.G.value}「${n}」を追加しました`, '')
  }
  return { addOpen, newName, addError, openAdd, closeAdd, submitNew }
}

/** 分類先を1枚消す（消す前に戻すのに要るものを控える） */
function _useDeleteOne(d: GroupEditDeps) {
  const { activeAxis, groups, defined, pos } = d
  const delTarget = ref('')
  function askDelete(g: string): void {
    d.stopWheelAtNearest()
    if (g) delTarget.value = g
  }
  function cancelDelete(): void { delTarget.value = '' }
  function confirmDelete(): void {
    const g = delTarget.value
    delTarget.value = ''
    if (!g) return
    // 消す前に「戻すのに要るもの」を控える。振り分け済みの品目も、一覧での位置も
    // 削除で失われるため、ここで取らないと元に戻せない。
    const snapshot = {
      axis: activeAxis.value,
      name: g,
      index: defined.value.indexOf(g),
      wheelIndex: groups.value.indexOf(g),
      items: d.config.order.filter(i => d.itemGroups(i).includes(g)),
    }
    const previousTarget = d.target.value
    d.stopGlide()
    d.removeAxisGroup(activeAxis.value, g)
    // 件数が1つ減るので、位置は必ず範囲へ入れ直す。見ていた分類先が
    // 残っていれば維持し、中央を消した場合は同じ位置に詰まった次の分類先を選ぶ。
    const kept = groups.value.indexOf(previousTarget)
    pos.value = kept >= 0 ? kept : d.clampIndex(snapshot.wheelIndex)
    d.setWheelState('open')
    const n = snapshot.items.length
    d.offerUndo(`「${g}」を削除しました`, n ? `品目 ${n} 件の分け先も外しました` : '', () => {
      d.restoreAxisGroup(snapshot.axis, snapshot.name, snapshot.index, snapshot.items)
      d.showFlash(n ? `「${snapshot.name}」を戻しました（品目 ${n} 件の分け先も戻しました）`
                   : `「${snapshot.name}」を戻しました`, '')
    })
  }
  return { delTarget, askDelete, cancelDelete, confirmDelete }
}

/** 分類先の一括編集（⚙）と、その中の並べ替え */
function _useBulkEdit(d: GroupEditDeps) {
  const { activeAxis, groups, defined, pos } = d
  // ── 分類先の一括編集（⚙）──────────────────────────────────────
  // 20件近い順番の入れ替えは、回しながらより一覧のほうが確実。追加・名前変更・削除・
  // 並べ替えをここ1枚にまとめ、ホイールは「回して選ぶ」だけにする。
  const editOpen = ref(false)
  const editEl = ref<HTMLElement | null>(null)
  const editDoneEl = ref<HTMLElement | null>(null)
  const editTriggerEl = ref<HTMLElement | null>(null)
  const editReturn = ref('')      // 開いた時に中央だった分類先。閉じるときそこへ戻す
  function openEdit(): void {
    d.stopWheelAtNearest()
    // 割り当てだけで現れているグループ（定義リストに無い分）を先に取り込む。
    // setAxisGroupOrder は定義済みの並べ替えしか受け付けないため、
    // これをやらないと一部のカードだけ動かせない一覧になる。
    for (const g of groups.value) if (!defined.value.includes(g)) d.addAxisGroup(activeAxis.value, g)
    editReturn.value = d.target.value
    editOpen.value = true
    nextTick(() => editDoneEl.value?.focus())
  }
  function closeEdit(): void {
    groupDrag.cleanup()
    editOpen.value = false
    const i = groups.value.indexOf(editReturn.value)      // 順番が変わっていても見ていた1枚へ戻す
    pos.value = i >= 0 ? i : 0
    nextTick(() => editTriggerEl.value?.focus())
  }
  function trapEditFocus(e: KeyboardEvent): void {
    if (!editOpen.value || e.key !== 'Tab') return
    const focusable = [...(editEl.value?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])'
    ) ?? [])].filter(el => !el.closest('[inert]'))
    const first = focusable[0], last = focusable[focusable.length - 1]
    if (!first || !last) return
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault(); last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus()
    }
  }

  // 分類先の並べ替え（カードを長押し → 上下へ運ぶ）。操作そのものは useListDragReorder が持つ。
  // 分類先の中の品目を並べ替えるシートでも同じ操作を使うため、片方だけ手を入れて
  // 操作感がずれないように1つにまとめてある。
  const editListEl = ref<HTMLElement | null>(null)
  const groupDrag = useListDragReorder({
    listEl: editListEl,
    rowSelector: '.af-erow',
    // カードの上のボタン（件数・名前の変更・削除）は、押し続けても掴みにはしない
    ignoreSelector: '.af-ebtn, .af-ecount',
    keyAttr: 'group',
    currentOrder: () => groups.value,
    commitOrder: (order: string[]) => d.setAxisGroupOrder(activeAxis.value, order),
    focusAfterKeyboard: (row: HTMLElement) => nextTick(() => row.querySelector<HTMLElement>('.af-ehandle')?.focus()),
  })
  return { editOpen, editEl, editDoneEl, editTriggerEl, editReturn, openEdit, closeEdit, trapEditFocus, editListEl, groupDrag }
}

/** 分類先の名前の変更（一括編集で見ていた1枚の名前も追う） */
function _useRename(d: GroupEditDeps, editReturn: Ref<string>) {
  const { activeAxis } = d
  const renameTarget = ref('')
  const renameText = ref('')
  const renameError = ref('')
  function openRename(g: string): void {
    renameTarget.value = g
    renameText.value = g
    renameError.value = ''   // 焦点は AxisAssignDialog（autofocus）
  }
  function closeRename(): void { renameTarget.value = ''; renameText.value = ''; renameError.value = '' }
  function submitRename(): void {
    const n = renameText.value.trim()
    const old = renameTarget.value
    if (!n || n === old) { closeRename(); return }
    if (!d.renameAxisGroup(activeAxis.value, old, n)) { renameError.value = 'その名前は既に使われています'; return }
    if (editReturn.value === old) editReturn.value = n
    closeRename()
  }
  return { renameTarget, renameText, renameError, openRename, closeRename, submitRename }
}

export function useAxisGroupEdit(d: GroupEditDeps) {
  const { editReturn, ...edit } = _useBulkEdit(d)
  return { ..._useAddOne(d), ..._useDeleteOne(d), ...edit, ..._useRename(d, editReturn) }
}
